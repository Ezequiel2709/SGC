import { API_URL } from './api';

export type RecordatorioDocente = {
  id: string;
  tipo: 'proxima_clase' | 'ultimo_aviso';
  titulo: string;
  mensaje: string;
  horario_id: string;
  fecha_clase: string;
  fecha: string;
  leido: boolean;
};

export type ConfigPush = { disponible: boolean; publicKey: string | null };

async function validar(res: Response): Promise<void> {
  if (res.ok) return;
  const contenido = await res.json().catch(() => ({})) as { mensaje?: string };
  throw new Error(contenido.mensaje || 'No se pudo contactar al servidor de notificaciones.');
}

export async function obtenerRecordatorios(token: string): Promise<RecordatorioDocente[]> {
  const res = await fetch(`${API_URL}/api/docente/recordatorios`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  await validar(res);
  const datos = await res.json() as { recordatorios: RecordatorioDocente[] };
  return datos.recordatorios;
}

export async function marcarRecordatoriosLeidos(token: string, ids: string[]): Promise<void> {
  if (!ids.length) return;
  const res = await fetch(`${API_URL}/api/docente/recordatorios/leidos`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: ids.slice(0, 100) }),
  });
  await validar(res);
}

export async function obtenerConfigPush(token: string): Promise<ConfigPush> {
  const res = await fetch(`${API_URL}/api/docente/recordatorios/config`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  await validar(res);
  return res.json() as Promise<ConfigPush>;
}

export function dispositivoAdmitePush(): boolean {
  return typeof window !== 'undefined' &&
    window.isSecureContext &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;
}

function decodificarClavePublica(base64: string): Uint8Array<ArrayBuffer> {
  const relleno = '='.repeat((4 - base64.length % 4) % 4);
  const caracteres = atob((base64 + relleno).replace(/-/g, '+').replace(/_/g, '/'));
  const resultado = new Uint8Array(caracteres.length);
  for (let i = 0; i < caracteres.length; i++) resultado[i] = caracteres.charCodeAt(i);
  return resultado;
}

export async function pushSuscritoEnEsteDispositivo(): Promise<boolean> {
  if (!dispositivoAdmitePush()) return false;
  const registro = await navigator.serviceWorker.getRegistration('/');
  if (!registro) return false;
  return Boolean(await registro.pushManager.getSubscription());
}

// Llamar desde el clic del docente para obtener permiso sin bloquearlo.
export async function activarPush(token: string, clavePublica: string): Promise<void> {
  if (!dispositivoAdmitePush()) {
    throw new Error('Se necesita HTTPS o localhost y un navegador compatible. En iPhone agrega primero el SGC a la pantalla de inicio.');
  }
  const permiso = await Notification.requestPermission();
  if (permiso !== 'granted') {
    throw new Error('No se concedió permiso para mostrar notificaciones en este dispositivo.');
  }

  const registro = await navigator.serviceWorker.register('/sgc-push-sw.js', { scope: '/' });
  const existente = await registro.pushManager.getSubscription();
  const suscripcion = existente ?? await registro.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: decodificarClavePublica(clavePublica),
  });
  const datos = suscripcion.toJSON();
  if (!datos.endpoint || !datos.keys?.p256dh || !datos.keys.auth) {
    if (!existente) await suscripcion.unsubscribe();
    throw new Error('El navegador no devolvió las claves necesarias para Web Push.');
  }
  const res = await fetch(`${API_URL}/api/docente/push/suscribir`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint: datos.endpoint, keys: datos.keys }),
  });
  if (!res.ok && !existente) await suscripcion.unsubscribe();
  await validar(res);
}

export async function desactivarPush(token: string): Promise<void> {
  if (!dispositivoAdmitePush()) return;
  const registro = await navigator.serviceWorker.getRegistration('/');
  const suscripcion = await registro?.pushManager.getSubscription();
  if (!suscripcion) return;

  const res = await fetch(`${API_URL}/api/docente/push/desuscribir`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint: suscripcion.endpoint }),
  });
  await validar(res);
  await suscripcion.unsubscribe();
}
