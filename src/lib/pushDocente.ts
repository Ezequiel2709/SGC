import { API_URL } from './api';

export type ConfigPush = { habilitado: boolean; publicKey: string };

async function consulta(token: string, ruta: string, opciones: RequestInit = {}): Promise<Response> {
  const res = await fetch(API_URL + '/api/docente/push/' + ruta, {
    ...opciones,
    headers: {
      Authorization: 'Bearer ' + token,
      ...(opciones.body ? {'Content-Type': 'application/json'} : {}),
      ...opciones.headers,
    },
  });
  if (!res.ok) {
    const datos = await res.json().catch(() => null) as {mensaje?: string} | null;
    throw new Error(datos?.mensaje || 'No se pudo configurar la notificación.');
  }
  return res;
}

export async function configurarPush(token: string): Promise<ConfigPush> {
  return (await consulta(token, 'config')).json() as Promise<ConfigPush>;
}

export async function guardarSuscripcion(token: string, suscripcion: PushSubscription): Promise<void> {
  await consulta(token, 'suscripcion', {
    method: 'POST', body: JSON.stringify(suscripcion.toJSON()),
  });
}

export async function borrarSuscripcion(token: string, suscripcion: PushSubscription): Promise<void> {
  await consulta(token, 'suscripcion', {
    method: 'DELETE', body: JSON.stringify({endpoint: suscripcion.endpoint}),
  });
}

export function decodificarClaveVapid(clave: string): ArrayBuffer {
  const normalizada = (clave + '='.repeat((4 - clave.length % 4) % 4))
    .replace(/-/g, '+').replace(/_/g, '/');
  const bytes = atob(normalizada);
  const salida = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) salida[i] = bytes.charCodeAt(i);
  return salida.buffer;
}

/** Al cerrar sesión se desconecta el navegador de la cuenta anterior. */
export async function desactivarPushAlSalir(token: string): Promise<void> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
  try {
    const sw = await navigator.serviceWorker.ready;
    const suscripcion = await sw.pushManager.getSubscription();
    if (!suscripcion) return;
    try { await borrarSuscripcion(token, suscripcion); }
    finally { await suscripcion.unsubscribe(); }
  } catch (error) {
    console.warn('No fue posible desactivar los avisos al cerrar sesión:', error);
  }
}
