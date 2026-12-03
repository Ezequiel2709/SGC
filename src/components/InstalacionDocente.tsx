import { useEffect, useState } from 'react';
import { eventoInstalacion, solicitarInstalacion } from '../lib/pwa';
import { borrarSuscripcion, configurarPush, decodificarClaveVapid, guardarSuscripcion } from '../lib/pushDocente';
import '../styles/instalacion-docente.css';

type Props = { token: string };
const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
const enModoApp = () => window.matchMedia('(display-mode: standalone)').matches ||
  Boolean((navigator as Navigator & {standalone?: boolean}).standalone);

export default function InstalacionDocente({ token }: Props) {
  const [instalable, setInstalable] = useState(eventoInstalacion());
  const [instalado, setInstalado] = useState(enModoApp());
  const [config, setConfig] = useState<{habilitado: boolean; publicKey: string} | null>(null);
  const [registro, setRegistro] = useState<ServiceWorkerRegistration | null>(null);
  const [suscrito, setSuscrito] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [mensaje, setMensaje] = useState('');

  const compatible = window.isSecureContext && 'serviceWorker' in navigator &&
    'PushManager' in window && 'Notification' in window;

  useEffect(() => {
    const actualizar = () => { setInstalable(eventoInstalacion()); setInstalado(enModoApp()); };
    window.addEventListener('sgc-pwa-cambio', actualizar);
    return () => window.removeEventListener('sgc-pwa-cambio', actualizar);
  }, []);

  useEffect(() => {
    if (!compatible) return;
    let vigente = true;
    void (async () => {
      try {
        const [respuesta, sw] = await Promise.all([
          configurarPush(token), navigator.serviceWorker.ready,
        ]);
        if (!vigente) return;
        setConfig(respuesta);
        setRegistro(sw);
        const anterior = await sw.pushManager.getSubscription();
        if (anterior && respuesta.habilitado) {
          // Reasociar al docente autenticado, útil en un celular compartido.
          await guardarSuscripcion(token, anterior);
        }
        if (vigente) setSuscrito(Boolean(anterior && respuesta.habilitado));
      } catch (error) {
        if (vigente) setMensaje(error instanceof Error ? error.message : 'No se pudo consultar el servicio push.');
      }
    })();
    return () => { vigente = false; };
  }, [token, compatible]);

  async function instalar() {
    try {
      const aceptado = await solicitarInstalacion();
      setMensaje(aceptado ? 'Instalación aceptada. Busca el ícono SGC en tu dispositivo.' : 'Puedes instalar SGC después desde el navegador.');
    } catch {
      setMensaje('No se pudo iniciar la instalación en este navegador.');
    }
  }

  async function activar() {
    if (!registro || !config?.habilitado || !config.publicKey) return;
    setCargando(true); setMensaje('');
    try {
      // La suscripción nace directamente del botón del usuario, sin pedir permisos
      // automáticamente al abrir el sistema.
      const suscripcion = await registro.pushManager.subscribe({
        userVisibleOnly: true, applicationServerKey: decodificarClaveVapid(config.publicKey),
      });
      try {
        await guardarSuscripcion(token, suscripcion);
      } catch (error) {
        await suscripcion.unsubscribe().catch(() => undefined);
        throw error;
      }
      setSuscrito(true);
      setMensaje('Notificaciones activadas. Recibirás avisos aunque SGC no esté abierto.');
    } catch (error) {
      setMensaje(error instanceof Error ? error.message : 'El navegador rechazó la activación.');
    } finally { setCargando(false); }
  }

  async function desactivar() {
    if (!registro) return;
    setCargando(true); setMensaje('');
    try {
      const anterior = await registro.pushManager.getSubscription();
      if (anterior) {
        await borrarSuscripcion(token, anterior);
        await anterior.unsubscribe();
      }
      setSuscrito(false);
      setMensaje('Notificaciones desactivadas en este dispositivo.');
    } catch (error) {
      setMensaje(error instanceof Error ? error.message : 'No se pudieron desactivar las notificaciones.');
    } finally { setCargando(false); }
  }

  return <section className="sgc-app-docente" aria-label="Instalación y notificaciones">
    <div>
      <h3>SGC en tu celular</h3>
      <p>Instala el acceso directo como aplicación y recibe recordatorios para marcar tu asistencia.</p>
    </div>
    <div className="sgc-app-acciones">
      {!instalado && instalable && <button type="button" onClick={() => void instalar()}>Instalar SGC</button>}
      {instalado && <span className="sgc-app-estado">Aplicación instalada</span>}
      {!instalado && !instalable && <p className="sgc-app-ayuda">
        {ios
          ? 'En iPhone/iPad: abre SGC en Safari, toca Compartir y elige «Agregar a pantalla de inicio».'
          : 'Para instalar: abre el menú de Chrome o Edge y elige «Instalar aplicación» si está disponible.'}
      </p>}
      {compatible && config?.habilitado && registro && (suscrito
        ? <button type="button" className="sgc-app-secundario" disabled={cargando} onClick={() => void desactivar()}>Desactivar notificaciones</button>
        : <button type="button" disabled={cargando || Notification.permission === 'denied'} onClick={() => void activar()}>{cargando ? 'Activando…' : 'Activar notificaciones'}</button>)}
    </div>
    {!compatible && <p className="sgc-app-ayuda">Para las notificaciones se requiere HTTPS y un navegador compatible. En iPhone/iPad instala primero SGC en la pantalla de inicio.</p>}
    {compatible && config && !config.habilitado && <p className="sgc-app-ayuda">El administrador debe configurar el servicio push del servidor.</p>}
    {compatible && Notification.permission === 'denied' && <p className="sgc-app-ayuda">Los avisos están bloqueados por el dispositivo. Habilítalos desde los ajustes del navegador o de SGC.</p>}
    <p className="sgc-app-ayuda">Avisos: 10 minutos antes de clase y 5 minutos antes del cierre (15 minutos después del inicio). No se envían si tu asistencia ya está registrada. Requieren conexión, permiso y un servidor SGC activo. El sonido depende del teléfono.</p>
    {mensaje && <p role="status" className="sgc-app-mensaje">{mensaje}</p>}
  </section>;
}
