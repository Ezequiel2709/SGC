// Tipado mínimo de la API de web-push 4.x (ESM).
// Sus exports son funciones nombradas; la librería no expone default export.
declare module 'web-push' {
  export type SuscripcionPush = {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  };

  export type OpcionesEnvioPush = {
    TTL?: number;
    urgency?: 'very-low' | 'low' | 'normal' | 'high';
    timeout?: number;
  };

  export function setVapidDetails(
    subject: string, publicKey: string, privateKey: string
  ): void;

  export function sendNotification(
    subscription: SuscripcionPush,
    payload?: string | Buffer,
    options?: OpcionesEnvioPush
  ): Promise<unknown>;
}
