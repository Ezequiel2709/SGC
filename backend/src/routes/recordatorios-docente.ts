import { Router } from 'express';
import webPush from 'web-push';
import { pool } from '../db.js';

export const recordatoriosDocenteRouter = Router();
const INTERVALO = 30_000;
const MAX_INTENTOS = 3;
const PUBLICA = (process.env.SGC_VAPID_PUBLIC_KEY ?? '').trim();
const PRIVADA = (process.env.SGC_VAPID_PRIVATE_KEY ?? '').trim();
const ASUNTO = (process.env.SGC_VAPID_SUBJECT ?? '').trim();
let pushHabilitado = false;

if (PUBLICA && PRIVADA && /^(mailto:[^@\s]+@[^@\s]+\.[^@\s]+|https:\/\/\S+)$/i.test(ASUNTO)) {
  try {
    webPush.setVapidDetails(ASUNTO, PUBLICA, PRIVADA);
    pushHabilitado = true;
  } catch (error) { console.error('[SGC Push] VAPID inválido:', error); }
}

type FalloPush = { statusCode?: number; message?: string };
function errorDeDB(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error && error.code === '42P01') {
    return 'Debes ejecutar backend/sql/03_recordatorios_push_sgc.sql en PostgreSQL.';
  }
  return 'No se pudo completar la operación de recordatorios.';
}
function endpointValido(valor: unknown): valor is string {
  if (typeof valor !== 'string' || valor.length < 30 || valor.length > 2048) return false;
  try {
    const u = new URL(valor);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
    const h = u.hostname.toLowerCase();
    return h === 'fcm.googleapis.com' || h === 'updates.push.services.mozilla.com' ||
      h === 'web.push.apple.com' || h.endsWith('.notify.windows.com') ||
      h.endsWith('.push.apple.com') || h.endsWith('.push.services.mozilla.com');
  } catch { return false; }
}
function claveValida(v: unknown): v is string {
  return typeof v === 'string' && v.length >= 12 && v.length <= 256 &&
    /^[A-Za-z0-9_-]+={0,2}$/.test(v);
}

recordatoriosDocenteRouter.get('/recordatorios/config', (_req, res) => {
  res.json({ disponible: pushHabilitado, publicKey: pushHabilitado ? PUBLICA : null });
});

recordatoriosDocenteRouter.get('/recordatorios', async (_req, res) => {
  try {
    const r = await pool.query(`
      SELECT id::text, tipo, titulo, mensaje, horario_id::text,
        TO_CHAR(fecha_clase, 'YYYY-MM-DD') AS fecha_clase,
        TO_CHAR(creado_en AT TIME ZONE 'America/La_Paz', 'YYYY-MM-DD HH24:MI') AS fecha,
        (leido_en IS NOT NULL) AS leido
      FROM public.sgc_recordatorios_clase
      WHERE perfil_docente_id = $1
        AND creado_en >= now() - INTERVAL '14 days'
      ORDER BY creado_en DESC, id DESC LIMIT 60
    `, [res.locals.usuario.id]);
    res.json({ recordatorios: r.rows });
  } catch (error) {
    console.error('[SGC] Consultar recordatorios:', error);
    res.status(503).json({ mensaje: errorDeDB(error) });
  }
});

recordatoriosDocenteRouter.patch('/recordatorios/leidos', async (req, res) => {
  const ids = req.body?.ids;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 100 ||
      ids.some(id => typeof id !== 'string' || !/^[1-9]\d{0,18}$/.test(id))) {
    res.status(400).json({ mensaje: 'Selecciona entre 1 y 100 avisos válidos.' }); return;
  }
  try {
    await pool.query(`
      UPDATE public.sgc_recordatorios_clase SET leido_en = COALESCE(leido_en, now())
      WHERE perfil_docente_id = $1 AND id::text = ANY($2::text[])
    `, [res.locals.usuario.id, ids]);
    res.json({ mensaje: 'Avisos marcados como leídos.' });
  } catch (error) { res.status(503).json({ mensaje: errorDeDB(error) }); }
});

recordatoriosDocenteRouter.post('/push/suscribir', async (req, res) => {
  if (!pushHabilitado) {
    res.status(503).json({ mensaje: 'Configura las claves VAPID en el servidor.' }); return;
  }
  const { endpoint, keys } = req.body ?? {};
  if (!endpointValido(endpoint) || !keys || !claveValida(keys.p256dh) || !claveValida(keys.auth)) {
    res.status(400).json({ mensaje: 'Suscripción push inválida.' }); return;
  }
  try {
    await pool.query(`
      INSERT INTO public.sgc_suscripciones_push
        (perfil_docente_id, endpoint, p256dh, auth)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (endpoint) DO UPDATE
      SET perfil_docente_id = EXCLUDED.perfil_docente_id,
          p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth,
          actualizado_en = now()
    `, [res.locals.usuario.id, endpoint, keys.p256dh, keys.auth]);
    res.status(201).json({ mensaje: 'Avisos del dispositivo activados.' });
  } catch (error) {
    console.error('[SGC Push] Registrar suscripción:', error);
    res.status(503).json({ mensaje: errorDeDB(error) });
  }
});

recordatoriosDocenteRouter.delete('/push/desuscribir', async (req, res) => {
  const endpoint = req.body?.endpoint;
  if (!endpointValido(endpoint)) {
    res.status(400).json({ mensaje: 'Suscripción inválida.' }); return;
  }
  try {
    await pool.query(`
      DELETE FROM public.sgc_suscripciones_push
      WHERE perfil_docente_id = $1 AND endpoint = $2
    `, [res.locals.usuario.id, endpoint]);
    res.json({ mensaje: 'Avisos de este dispositivo desactivados.' });
  } catch (error) { res.status(503).json({ mensaje: errorDeDB(error) }); }
});

// Cron basado en la hora institucional de Bolivia.
// A) diez minutos antes del inicio; B) diez minutos después del inicio,
// cuando aún quedan cinco minutos dentro de la ventana de marcado.
// La combinación usuario/horario/fecha/tipo es única en PostgreSQL.
async function crearRecordatorios(): Promise<void> {
  await pool.query(`
    WITH reloj AS (
      SELECT now() AT TIME ZONE 'America/La_Paz' AS momento
    ),
    fechas AS (
      SELECT r.momento::date + d.dias AS fecha, r.momento
      FROM reloj r CROSS JOIN (VALUES (0), (1)) d(dias)
    ),
    eventos AS (
      SELECT p.id AS perfil_docente_id, h.id AS horario_id,
        f.fecha, t.tipo, m.nombre AS materia,
        TO_CHAR(h.hora_inicio, 'HH24:MI') AS hora_inicio,
        h.aula, f.momento,
        f.fecha + h.hora_inicio + make_interval(mins => t.minutos) AS objetivo
      FROM fechas f
      JOIN public.horarios_clase h
        ON h.dia_semana = EXTRACT(ISODOW FROM f.fecha)::integer
       AND h.vigencia_desde <= f.fecha
       AND (h.vigencia_hasta IS NULL OR h.vigencia_hasta >= f.fecha)
      JOIN public.asignaciones_docentes a ON a.id = h.asignacion_id
      JOIN public.docentes d ON d.id = a.docente_id
      JOIN public.perfiles p ON p.id = d.perfil_id
      JOIN public.materias m ON m.id = a.materia_id
      CROSS JOIN (VALUES ('proxima_clase'::varchar, -10), ('ultimo_aviso'::varchar, 10))
        t(tipo, minutos)
      WHERE p.rol = 'docente' AND p.activo AND d.activo AND a.activo
        AND h.activo AND m.activo
        AND a.gestion = EXTRACT(YEAR FROM f.fecha)::integer
        AND NOT EXISTS (
          SELECT 1 FROM public.asistencias asistencia
          WHERE asistencia.horario_id = h.id
            AND asistencia.fecha = f.fecha
            AND asistencia.estado <> 'falta'
        )
    )
    INSERT INTO public.sgc_recordatorios_clase
      (perfil_docente_id, horario_id, fecha_clase, tipo, titulo, mensaje)
    SELECT e.perfil_docente_id, e.horario_id, e.fecha, e.tipo,
      CASE WHEN e.tipo = 'proxima_clase' THEN 'Tu clase comenzará en 10 minutos'
           ELSE 'Últimos 5 minutos para marcar tu entrada' END,
      CASE WHEN e.tipo = 'proxima_clase'
           THEN e.materia || ' empieza a las ' || e.hora_inicio ||
                COALESCE(' · ' || NULLIF(e.aula, ''), '') || '. Recuerda registrar tu entrada.'
           ELSE 'Aún no registraste tu entrada de ' || e.materia ||
                '. La ventana cierra 15 minutos después del inicio.' END
    FROM eventos e
    WHERE e.momento >= e.objetivo
      AND e.momento < e.objetivo + INTERVAL '90 seconds'
    ON CONFLICT (perfil_docente_id, horario_id, fecha_clase, tipo) DO NOTHING
  `);
}

async function prepararEnvios(): Promise<void> {
  await pool.query(`
    INSERT INTO public.sgc_envios_push (recordatorio_id, suscripcion_id)
    SELECT n.id, s.id
    FROM public.sgc_recordatorios_clase n
    JOIN public.sgc_suscripciones_push s ON s.perfil_docente_id = n.perfil_docente_id
    JOIN public.horarios_clase h ON h.id = n.horario_id
    WHERE n.creado_en >= now() - INTERVAL '15 minutes'
      AND (now() AT TIME ZONE 'America/La_Paz') <
        (n.fecha_clase + h.hora_inicio +
          CASE WHEN n.tipo = 'proxima_clase' THEN INTERVAL '0 minutes'
               ELSE INTERVAL '15 minutes' END)
      AND NOT EXISTS (
        SELECT 1 FROM public.asistencias a
        WHERE a.horario_id = n.horario_id AND a.fecha = n.fecha_clase
          AND a.estado <> 'falta'
      )
    ON CONFLICT DO NOTHING
  `);
}

type Entrega = {
  recordatorio_id: string;
  suscripcion_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  titulo: string;
  mensaje: string;
  tipo: string;
};

async function enviarPendientes(): Promise<void> {
  const pendientes = await pool.query<Entrega>(`
    WITH candidatos AS (
      SELECT e.recordatorio_id, e.suscripcion_id
      FROM public.sgc_envios_push e
      JOIN public.sgc_recordatorios_clase n ON n.id = e.recordatorio_id
      JOIN public.horarios_clase h ON h.id = n.horario_id
      WHERE e.enviado_en IS NULL AND e.intentos < $1
        AND e.proximo_intento <= now()
        AND (now() AT TIME ZONE 'America/La_Paz') <
          (n.fecha_clase + h.hora_inicio +
            CASE WHEN n.tipo = 'proxima_clase' THEN INTERVAL '0 minutes'
                 ELSE INTERVAL '15 minutes' END)
        AND NOT EXISTS (
          SELECT 1 FROM public.asistencias a
          WHERE a.horario_id = n.horario_id AND a.fecha = n.fecha_clase
            AND a.estado <> 'falta'
        )
      ORDER BY e.proximo_intento, e.recordatorio_id
      FOR UPDATE OF e SKIP LOCKED LIMIT 40
    )
    UPDATE public.sgc_envios_push e
    SET intentos = e.intentos + 1,
        proximo_intento = now() + INTERVAL '60 seconds'
    FROM candidatos c, public.sgc_suscripciones_push s,
         public.sgc_recordatorios_clase n
    WHERE e.recordatorio_id = c.recordatorio_id
      AND e.suscripcion_id = c.suscripcion_id
      AND e.suscripcion_id = s.id
      AND e.recordatorio_id = n.id
    RETURNING e.recordatorio_id::text, e.suscripcion_id::text,
      s.endpoint, s.p256dh, s.auth, n.titulo, n.mensaje, n.tipo
  `, [MAX_INTENTOS]);

  for (const envio of pendientes.rows) {
    try {
      await webPush.sendNotification({
        endpoint: envio.endpoint,
        keys: { p256dh: envio.p256dh, auth: envio.auth },
      }, JSON.stringify({
        title: envio.titulo,
        body: envio.mensaje,
        tag: 'sgc-recordatorio-' + envio.recordatorio_id,
        url: '/?abrir=asistencia',
      }), {
        TTL: 600,
        urgency: envio.tipo === 'ultimo_aviso' ? 'high' : 'normal',
      });
      await pool.query(`
        UPDATE public.sgc_envios_push
        SET enviado_en = now(), ultimo_error = NULL
        WHERE recordatorio_id = $1 AND suscripcion_id = $2
      `, [envio.recordatorio_id, envio.suscripcion_id]);
    } catch (err) {
      const e = err as { statusCode?: number; message?: string };
      if (e.statusCode === 404 || e.statusCode === 410) {
        await pool.query('DELETE FROM public.sgc_suscripciones_push WHERE id = $1',
          [envio.suscripcion_id]);
      } else {
        console.warn('[SGC Push] Error al entregar aviso:', e.message ?? err);
        await pool.query(`
          UPDATE public.sgc_envios_push SET ultimo_error = LEFT($3, 400)
          WHERE recordatorio_id = $1 AND suscripcion_id = $2
        `, [envio.recordatorio_id, envio.suscripcion_id, e.message ?? 'Error desconocido'])
          .catch(() => undefined);
      }
    }
  }
}

let ocupado = false;
let sinMigracionAdvertida = false;
async function verificar(): Promise<void> {
  if (ocupado) return;
  ocupado = true;
  try {
    const tablas = await pool.query<{ listo: boolean }>(`
      SELECT to_regclass('public.sgc_recordatorios_clase') IS NOT NULL
        AND to_regclass('public.sgc_suscripciones_push') IS NOT NULL
        AND to_regclass('public.sgc_envios_push') IS NOT NULL AS listo
    `);
    if (!tablas.rows[0]?.listo) {
      if (!sinMigracionAdvertida) {
        console.warn('[SGC] Falta ejecutar backend/sql/03_recordatorios_push_sgc.sql.');
        sinMigracionAdvertida = true;
      }
      return;
    }
    sinMigracionAdvertida = false;
    await crearRecordatorios();
    if (pushHabilitado) {
      await prepararEnvios();
      await enviarPendientes();
    }
  } catch (e) {
    console.error('[SGC] Planificador de recordatorios:', e);
  } finally {
    ocupado = false;
  }
}

export function iniciarPlanificadorRecordatorios(): void {
  if (!pushHabilitado) {
    console.info('[SGC] Web Push desactivado: falta SGC_VAPID_PUBLIC_KEY, SGC_VAPID_PRIVATE_KEY o SGC_VAPID_SUBJECT.');
    console.info('[SGC] Los recordatorios de la campanita seguirán funcionando.');
  }
  void verificar();
  const timer = setInterval(() => { void verificar(); }, INTERVALO);
  timer.unref();
}
