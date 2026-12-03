import { pool } from './db.js';
import { pushHabilitado, webPush } from './web-push.js';

type Candidato = {
  suscripcion_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  horario_id: string;
  fecha_clase: string;
  tipo: 'previo' | 'cierre';
  materia: string;
};

let procesando = false;
let migracionPendiente = false;

// Calculamos siempre la fecha/hora en Bolivia desde PostgreSQL, nunca
// desde el reloj del teléfono ni del navegador del docente.
// Se considera ayer, hoy y mañana para respetar clases cerca de medianoche.
const candidatosSQL = `
  WITH reloj AS (
    SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'America/La_Paz') AS ahora
  ), fechas AS (
    SELECT (r.ahora::date + n)::date AS fecha_clase, r.ahora
    FROM reloj r CROSS JOIN generate_series(-1, 1) n
  )
  SELECT s.id::text AS suscripcion_id, s.endpoint, s.p256dh, s.auth,
         h.id::text AS horario_id, TO_CHAR(f.fecha_clase, 'YYYY-MM-DD') AS fecha_clase,
         m.nombre AS materia,
         CASE
           WHEN f.ahora >= (f.fecha_clase + h.hora_inicio - INTERVAL '10 minutes')
            AND f.ahora < (f.fecha_clase + h.hora_inicio - INTERVAL '8 minutes 30 seconds')
             THEN 'previo'
           ELSE 'cierre'
         END AS tipo
  FROM fechas f
  JOIN public.horarios_clase h ON h.dia_semana = EXTRACT(ISODOW FROM f.fecha_clase)
  JOIN public.asignaciones_docentes a ON a.id = h.asignacion_id
  JOIN public.docentes d ON d.id = a.docente_id
  JOIN public.perfiles p ON p.id = d.perfil_id
  JOIN public.materias m ON m.id = a.materia_id
  JOIN public.docente_push_suscripciones s ON s.perfil_id = p.id
  WHERE p.activo = TRUE AND p.rol = 'docente' AND d.activo = TRUE
    AND a.activo = TRUE AND h.activo = TRUE AND m.activo = TRUE
    AND a.gestion = EXTRACT(YEAR FROM f.fecha_clase)
    AND h.vigencia_desde <= f.fecha_clase
    AND (h.vigencia_hasta IS NULL OR h.vigencia_hasta >= f.fecha_clase)
    AND NOT EXISTS (
      SELECT 1 FROM public.asistencias r
      WHERE r.horario_id = h.id AND r.fecha = f.fecha_clase
    )
    AND (
      (f.ahora >= f.fecha_clase + h.hora_inicio - INTERVAL '10 minutes'
       AND f.ahora < f.fecha_clase + h.hora_inicio - INTERVAL '8 minutes 30 seconds')
      OR
      (f.ahora >= f.fecha_clase + h.hora_inicio + INTERVAL '10 minutes'
       AND f.ahora < f.fecha_clase + h.hora_inicio + INTERVAL '11 minutes 30 seconds')
    )
  ORDER BY f.fecha_clase, h.hora_inicio, s.id
  LIMIT 300
`;

async function procesar(): Promise<void> {
  if (procesando || migracionPendiente) return;
  procesando = true;
  try {
    const resultado = await pool.query<Candidato>(candidatosSQL);
    for (const fila of resultado.rows) {
      // Se reserva una única entrega incluso con dos servidores SGC simultáneos.
      const reserva = await pool.query<{ id: string }>(`
        INSERT INTO public.docente_push_envios
          (suscripcion_id, horario_id, fecha_clase, tipo)
        SELECT $1, $2, $3::date, $4
        WHERE EXISTS (
          SELECT 1 FROM public.docente_push_suscripciones WHERE id = $1
        ) AND NOT EXISTS (
          SELECT 1 FROM public.asistencias
          WHERE horario_id = $2 AND fecha = $3::date
        )
        ON CONFLICT DO NOTHING RETURNING id::text
      `, [fila.suscripcion_id, fila.horario_id, fila.fecha_clase, fila.tipo]);
      const envioId = reserva.rows[0]?.id;
      if (!envioId) continue;

      const esCierre = fila.tipo === 'cierre';
      const body = esCierre
        ? 'Quedan 5 minutos para registrar tu entrada con fotografía en ' + fila.materia + '.'
        : 'Tu clase de ' + fila.materia + ' empieza en 10 minutos. Ya puedes marcar tu entrada.';
      const mensaje = JSON.stringify({
        title: esCierre ? 'SGC · Último aviso de asistencia' : 'SGC · Próxima clase',
        body, url: '/', tag: 'sgc-' + fila.horario_id + '-' + fila.fecha_clase + '-' + fila.tipo,
      });

      try {
        await webPush.sendNotification({
          endpoint: fila.endpoint,
          keys: {p256dh: fila.p256dh, auth: fila.auth},
        }, mensaje, { TTL: 180, timeout: 10000 });
      } catch (error) {
        const status = (error as {statusCode?: number})?.statusCode;
        if (status === 404 || status === 410) {
          // El navegador revocó la suscripción.
          await pool.query('DELETE FROM public.docente_push_suscripciones WHERE id = $1',
            [fila.suscripcion_id]);
        } else {
          // Si falla la red se puede reintentar dentro de la ventana de 90 s.
          await pool.query('DELETE FROM public.docente_push_envios WHERE id = $1', [envioId]);
          console.error('Error enviando recordatorio push:', status ?? 'sin estado HTTP');
        }
      }
    }
  } catch (error) {
    if ((error as {code?: string})?.code === '42P01') {
      migracionPendiente = true;
      console.error('Falta ejecutar backend/sql/04_push_docentes.sql para usar avisos push.');
    } else {
      console.error('No se pudieron procesar los recordatorios de asistencia:', error);
    }
  } finally { procesando = false; }
}

export function iniciarRecordatoriosPush(): void {
  if (!pushHabilitado) {
    console.info('Notificaciones push desactivadas: configurar VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY y VAPID_SUBJECT.');
    return;
  }
  setTimeout(() => { void procesar(); }, 3000).unref();
  setInterval(() => { void procesar(); }, 30000).unref();
}
