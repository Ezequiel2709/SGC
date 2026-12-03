import webPush from 'web-push';

const clavePublica = process.env.VAPID_PUBLIC_KEY?.trim() ?? '';
const clavePrivada = process.env.VAPID_PRIVATE_KEY?.trim() ?? '';
const asunto = process.env.VAPID_SUBJECT?.trim() ?? '';

// Un despliegue sin claves sigue funcionando, pero no ofrece push.
export const pushHabilitado = Boolean(
  clavePublica && clavePrivada && /^(mailto:|https:\/\/)/.test(asunto)
);
export const vapidPublicKey = pushHabilitado ? clavePublica : '';

if (pushHabilitado) {
  webPush.setVapidDetails(asunto, clavePublica, clavePrivada);
}

// Evita que una suscripción manipulada convierta el servidor en un proxy SSRF.
// Estos dominios corresponden a servicios Web Push habituales en navegadores.
export function endpointPermitido(valor: unknown): valor is string {
  if (typeof valor !== 'string' || valor.length < 20 || valor.length > 2048) return false;
  try {
    const url = new URL(valor);
    if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash) return false;
    const dominio = url.hostname.toLowerCase();
    return dominio === 'fcm.googleapis.com'
      || dominio === 'updates.push.services.mozilla.com'
      || dominio.endsWith('.push.services.mozilla.com')
      || dominio === 'web.push.apple.com'
      || dominio.endsWith('.push.apple.com')
      || dominio.endsWith('.notify.windows.com');
  } catch { return false; }
}

export function credencialValida(valor: unknown, minimo: number): valor is string {
  return typeof valor === 'string' &&
    valor.length >= minimo && valor.length <= 500 && /^[A-Za-z0-9_-]+$/.test(valor);
}

export { webPush };
