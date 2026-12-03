import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell, BellRing, Check, CheckCheck, ClipboardList, RefreshCw,
  Volume2, VolumeX, X, Smartphone, BellOff,
} from 'lucide-react';
import {
  obtenerRecordatorios, marcarRecordatoriosLeidos,
  obtenerConfigPush, dispositivoAdmitePush, pushSuscritoEnEsteDispositivo,
  activarPush, desactivarPush, type ConfigPush,
} from '../lib/recordatorios';
import { listarSolicitudesControl } from '../lib/controlAsistencia';
import { obtenerMisSolicitudes } from '../lib/asistencia';
import '../styles/campana-notificaciones.css';

type Rol = 'directora' | 'secretaria' | 'docente';
type Aviso = {
  id: string;
  titulo: string;
  detalle: string;
  fecha: string;
  tipo: 'solicitud' | 'respuesta' | 'recordatorio';
  recordatorioId?: string;
  leido?: boolean;
};

type Props = {
  token: string;
  usuarioId: number;
  rol: Rol;
  onAbrirSolicitudes: () => void;
  onAbrirAsistencia?: () => void;
};

const INTERVALO_MS = 20_000;
const MAXIMO_LEIDOS = 500;

function leerLeidos(clave: string): string[] {
  try {
    const valor: unknown = JSON.parse(localStorage.getItem(clave) ?? '[]');
    return Array.isArray(valor)
      ? valor.filter((id): id is string => typeof id === 'string').slice(-MAXIMO_LEIDOS)
      : [];
  } catch { return []; }
}

function leerSonido(clave: string): boolean {
  try { return localStorage.getItem(clave) === 'true'; }
  catch { return false; }
}

function fechaVisible(valor: string): string {
  // Las fechas de solicitudes se guardan con hora local de Bolivia.
  const fecha = new Date(valor.replace(' ', 'T') + '-04:00');
  if (Number.isNaN(fecha.getTime())) return valor;
  return new Intl.DateTimeFormat('es-BO', {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
    timeZone: 'America/La_Paz',
  }).format(fecha);
}

export default function CampanaNotificaciones({
  token, usuarioId, rol, onAbrirSolicitudes, onAbrirAsistencia,
}: Props) {
  const claveLeidos = 'sgc-avisos-leidos-v1-' + usuarioId;
  const claveSonido = 'sgc-avisos-sonido-v1-' + usuarioId;

  const [abierto, setAbierto] = useState(false);
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const [leidos, setLeidos] = useState<string[]>(() => leerLeidos(claveLeidos));
  const [sonido, setSonido] = useState(() => leerSonido(claveSonido));
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [audioError, setAudioError] = useState('');
  const [pushConfig, setPushConfig] = useState<ConfigPush | null>(null);
  const [pushActivo, setPushActivo] = useState(false);
  const [cargandoPush, setCargandoPush] = useState(false);
  const [errorPush, setErrorPush] = useState('');
  const contenedorRef = useRef<HTMLDivElement>(null);
  const botonRef = useRef<HTMLButtonElement>(null);
  const audioRef = useRef<AudioContext | null>(null);
  const sonidoRef = useRef(sonido);
  const leidosRef = useRef(leidos);
  const conocidosRef = useRef<Set<string> | null>(null);
  const consultandoRef = useRef(false);

  useEffect(() => { sonidoRef.current = sonido; }, [sonido]);
  useEffect(() => { leidosRef.current = leidos; }, [leidos]);

  useEffect(() => {
    if (rol !== 'docente') return;
    let valido = true;
    void Promise.all([obtenerConfigPush(token), pushSuscritoEnEsteDispositivo()])
      .then(([configuracion, activo]) => {
        if (valido) { setPushConfig(configuracion); setPushActivo(activo); }
      })
      .catch((e: unknown) => {
        if (valido) setErrorPush(e instanceof Error ? e.message : 'No se pudo consultar la configuración push.');
      });
    return () => { valido = false; };
  }, [token, rol]);

  const reproducir = useCallback(async () => {
    try {
      const ContextoAudio = window.AudioContext;
      if (!ContextoAudio) {
        setAudioError('Tu navegador no admite avisos de sonido.');
        return;
      }
      const ctx = audioRef.current ?? new ContextoAudio();
      audioRef.current = ctx;
      if (ctx.state === 'suspended') await ctx.resume();
      if (ctx.state !== 'running') return;

      const inicio = ctx.currentTime + 0.015;
      for (const [indice, frecuencia] of [740, 988].entries()) {
        const oscilador = ctx.createOscillator();
        const ganancia = ctx.createGain();
        const desde = inicio + indice * 0.14;
        oscilador.type = 'sine';
        oscilador.frequency.value = frecuencia;
        ganancia.gain.setValueAtTime(0.0001, desde);
        ganancia.gain.exponentialRampToValueAtTime(0.075, desde + 0.025);
        ganancia.gain.exponentialRampToValueAtTime(0.0001, desde + 0.19);
        oscilador.connect(ganancia);
        ganancia.connect(ctx.destination);
        oscilador.start(desde);
        oscilador.stop(desde + 0.2);
      }
      setAudioError('');
    } catch {
      setAudioError('El navegador bloqueó el sonido. Pulsa «Probar sonido» para habilitarlo.');
    }
  }, []);

  useEffect(() => () => { void audioRef.current?.close(); audioRef.current = null; }, []);

  const actualizar = useCallback(async () => {
    if (consultandoRef.current) return;
    consultandoRef.current = true;
    try {
      let siguientes: Aviso[] = [];
      if (rol === 'directora') {
        const solicitudes = await listarSolicitudesControl(token);
        siguientes = solicitudes.map(s => ({
          id: 'solicitud:' + s.id,
          titulo: s.tipo === 'correccion' ? 'Nueva solicitud de corrección' : 'Nueva solicitud de justificación',
          detalle: s.docente_nombre + ' · ' + s.materia + ' · clase ' + s.fecha_clase,
          fecha: s.fecha_solicitud,
          tipo: 'solicitud' as const,
        }));
      } else if (rol === 'docente') {
        const [solicitudes, recordatorios] = await Promise.all([
          obtenerMisSolicitudes(token),
          obtenerRecordatorios(token).catch(() => []),
        ]);
        siguientes = solicitudes
          .filter(s => s.estado !== 'pendiente' && Boolean(s.fecha_revision))
          .map(s => ({
            id: 'respuesta:' + s.id + ':' + s.estado,
            titulo: s.estado === 'aprobada' ? 'Solicitud aprobada por Dirección' : 'Solicitud rechazada por Dirección',
            detalle: (s.tipo === 'correccion' ? 'Corrección' : 'Justificación') + ' · ' + s.materia + ' · clase ' + s.fecha_clase,
            fecha: s.fecha_revision ?? s.fecha_solicitud,
            tipo: 'respuesta' as const,
          }));
        siguientes.push(...recordatorios.map(r => ({
          id: 'recordatorio:' + r.id,
          titulo: r.titulo,
          detalle: r.mensaje,
          fecha: r.fecha,
          tipo: 'recordatorio' as const,
          recordatorioId: r.id,
          leido: r.leido,
        })));
      }
      siguientes.sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id.localeCompare(a.id));

      // La primera consulta muestra avisos anteriores, pero no reproduce sonido.
      const conocidos = conocidosRef.current;
      if (conocidos && sonidoRef.current && document.visibilityState === 'visible') {
        const nuevosSinLeer = siguientes.some(
          aviso => !conocidos.has(aviso.id) && !leidosRef.current.includes(aviso.id) && !aviso.leido
        );
        if (nuevosSinLeer) void reproducir();
      }
      conocidosRef.current = new Set(siguientes.map(a => a.id));
      setAvisos(siguientes);
      setError('');
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : 'No se pudieron consultar los avisos.');
    } finally {
      consultandoRef.current = false;
      setCargando(false);
    }
  }, [rol, token, reproducir]);

  useEffect(() => {
    void actualizar();
    const intervalo = window.setInterval(() => {
      if (document.visibilityState === 'visible') void actualizar();
    }, INTERVALO_MS);
    const alVolver = () => { if (document.visibilityState === 'visible') void actualizar(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => {
      window.clearInterval(intervalo);
      document.removeEventListener('visibilitychange', alVolver);
    };
  }, [actualizar]);

  useEffect(() => {
    if (!abierto) return;
    function alPulsar(evento: MouseEvent) {
      if (evento.target instanceof Node && !contenedorRef.current?.contains(evento.target)) {
        setAbierto(false);
      }
    }
    function alTeclado(evento: KeyboardEvent) {
      if (evento.key === 'Escape') {
        setAbierto(false);
        botonRef.current?.focus();
      }
    }
    document.addEventListener('mousedown', alPulsar);
    document.addEventListener('keydown', alTeclado);
    return () => {
      document.removeEventListener('mousedown', alPulsar);
      document.removeEventListener('keydown', alTeclado);
    };
  }, [abierto]);

  function guardarLeidos(ids: string[]) {
    const recordatoriosLeidos = avisos
      .filter(a => a.recordatorioId && ids.includes(a.id) && !a.leido)
      .map(a => a.recordatorioId as string);
    if (recordatoriosLeidos.length) {
      void marcarRecordatoriosLeidos(token, recordatoriosLeidos.slice(0, 100))
        .catch((e: unknown) => setError(e instanceof Error ? e.message : 'No se pudo marcar el aviso como leído.'));
      setAvisos(actuales => actuales.map(a =>
        a.recordatorioId && recordatoriosLeidos.includes(a.recordatorioId)
          ? { ...a, leido: true } : a
      ));
    }
    const actualizados = Array.from(new Set(ids)).slice(-MAXIMO_LEIDOS);
    leidosRef.current = actualizados;
    setLeidos(actualizados);
    try { localStorage.setItem(claveLeidos, JSON.stringify(actualizados)); }
    catch { /* El navegador puede bloquear el almacenamiento local. */ }
  }

  function marcarLeido(id: string) {
    if (!leidosRef.current.includes(id)) guardarLeidos([...leidosRef.current, id]);
  }

  function cambiarSonido() {
    const nuevo = !sonido;
    sonidoRef.current = nuevo;
    setSonido(nuevo);
    try { localStorage.setItem(claveSonido, String(nuevo)); } catch { /* modo privado */ }
    if (nuevo) void reproducir(); // Un clic del usuario habilita audio en navegadores compatibles.
  }

  async function cambiarPush() {
    if (!pushConfig?.disponible || !pushConfig.publicKey) {
      setErrorPush('El servidor todavía no está configurado para avisos push.');
      return;
    }
    setCargandoPush(true);
    setErrorPush('');
    try {
      if (pushActivo) {
        await desactivarPush(token);
        setPushActivo(false);
      } else {
        await activarPush(token, pushConfig.publicKey);
        setPushActivo(true);
      }
    } catch (e) {
      setErrorPush(e instanceof Error ? e.message : 'No se pudo cambiar el permiso push.');
    } finally { setCargandoPush(false); }
  }

  const noLeidos = avisos.filter(aviso => !leidos.includes(aviso.id) && !aviso.leido);
  const total = noLeidos.length;

  return (
    <div className="sgc-notif" ref={contenedorRef}>
      <button
        ref={botonRef}
        type="button"
        className={'sgc-notif-boton' + (abierto ? ' activo' : '')}
        aria-label={'Notificaciones' + (total ? ': ' + total + ' sin leer' : '')}
        aria-haspopup="dialog"
        aria-expanded={abierto}
        title="Notificaciones"
        onClick={() => {
          setAbierto(!abierto);
          if (!abierto) void actualizar();
        }}
      >
        {total > 0 ? <BellRing size={20} aria-hidden="true" /> : <Bell size={20} aria-hidden="true" />}
        {total > 0 && <span className="sgc-notif-contador">{total > 99 ? '99+' : total}</span>}
      </button>

      {abierto && (
        <section className="sgc-notif-panel" role="dialog" aria-label="Centro de notificaciones">
          <div className="sgc-notif-titulo">
            <div><strong>Notificaciones</strong><span>{total ? total + ' sin leer' : 'Estás al día'}</span></div>
            <button type="button" className="sgc-notif-icono" aria-label="Cerrar notificaciones"
              onClick={() => { setAbierto(false); botonRef.current?.focus(); }}>
              <X size={19} aria-hidden="true" />
            </button>
          </div>

          <div className="sgc-notif-herramientas">
            <button type="button" onClick={cambiarSonido}
              aria-pressed={sonido} title={sonido ? 'Desactivar sonido' : 'Activar sonido'}>
              {sonido ? <Volume2 size={17} aria-hidden="true" /> : <VolumeX size={17} aria-hidden="true" />}
              {sonido ? 'Sonido activo' : 'Sin sonido'}
            </button>
            {sonido && (
              <button type="button" onClick={() => { void reproducir(); }}>Probar sonido</button>
            )}
            <button type="button" aria-label="Actualizar notificaciones" title="Actualizar"
              onClick={() => { void actualizar(); }}><RefreshCw size={17} aria-hidden="true" /></button>
          </div>
          {rol === 'docente' && (
            <div className="sgc-notif-push-config">
              <div>
                <strong><Smartphone size={16} aria-hidden="true" /> Avisos con la aplicación cerrada</strong>
                <small>{!dispositivoAdmitePush()
                  ? 'Necesitas HTTPS y un navegador compatible. En iPhone instala SGC en la pantalla de inicio.'
                  : !pushConfig?.disponible
                    ? 'Falta configurar Web Push en el backend.'
                    : pushActivo ? 'Notificaciones del dispositivo activadas.' : 'Actívalas para recibir recordatorios fuera del SGC.'}</small>
              </div>
              <button
                type="button"
                disabled={cargandoPush || !dispositivoAdmitePush() || !pushConfig?.disponible}
                onClick={() => { void cambiarPush(); }}
                aria-pressed={pushActivo}
              >
                {pushActivo ? <><BellOff size={15} aria-hidden="true" /> Desactivar</> :
                  <><Bell size={15} aria-hidden="true" /> Activar avisos</>}
              </button>
            </div>
          )}
          {errorPush && <p className="sgc-notif-error" role="alert">{errorPush}</p>}

          {audioError && <p className="sgc-notif-error" role="status">{audioError}</p>}
          {error && <p className="sgc-notif-error" role="alert">{error}</p>}
          {cargando && <p className="sgc-notif-vacio">Consultando notificaciones...</p>}
          {!cargando && !avisos.length && !error && (
            <div className="sgc-notif-vacio">
              <ClipboardList size={29} aria-hidden="true" />
              <strong>No hay avisos por ahora</strong>
              <span>{rol === 'directora'
                ? 'Aquí aparecerán las nuevas solicitudes de los docentes.'
                : 'Aquí verás las decisiones de Dirección sobre tus solicitudes.'}</span>
            </div>
          )}

          {!!avisos.length && (
            <div className="sgc-notif-lista">
              {avisos.slice(0, 30).map(aviso => {
                const leido = leidos.includes(aviso.id) || aviso.leido === true;
                return (
                  <article key={aviso.id} className={'sgc-notif-item' + (leido ? '' : ' no-leido')}>
                    <span className="sgc-notif-punto" aria-hidden="true" />
                    <div className="sgc-notif-item-contenido">
                      <strong>{aviso.titulo}</strong>
                      <p>{aviso.detalle}</p>
                      <small>{fechaVisible(aviso.fecha)}</small>
                      <div className="sgc-notif-item-acciones">
                        <button type="button" onClick={() => {
                          marcarLeido(aviso.id);
                          setAbierto(false);
                          if (aviso.tipo === 'recordatorio' && onAbrirAsistencia) {
                            onAbrirAsistencia();
                          } else {
                            onAbrirSolicitudes();
                          }
                        }}>
                          {aviso.tipo === 'recordatorio' ? 'Ver mi asistencia' : 'Ver en asistencia'}
                        </button>
                        {!leido && (
                          <button type="button" onClick={() => marcarLeido(aviso.id)}>
                            <Check size={14} aria-hidden="true" /> Leído
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {!!avisos.length && (
            <div className="sgc-notif-pie">
              <span>Actualización automática cada 20 segundos.</span>
              <button type="button" disabled={!total} onClick={() => guardarLeidos([
                ...leidosRef.current, ...avisos.map(a => a.id),
              ])}>
                <CheckCheck size={16} aria-hidden="true" /> Marcar todas como leídas
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
