// Capturamos el evento antes del inicio de sesión: el navegador puede
// ofrecer instalación antes de que el docente abra su panel.
export type EventoInstalacion = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{outcome: 'accepted' | 'dismissed'}>;
};
let pendiente: EventoInstalacion | null = null;

export function iniciarPwa(): void {
  window.addEventListener('beforeinstallprompt', (evento: Event) => {
    evento.preventDefault();
    pendiente = evento as EventoInstalacion;
    window.dispatchEvent(new Event('sgc-pwa-cambio'));
  });
  window.addEventListener('appinstalled', () => {
    pendiente = null;
    window.dispatchEvent(new Event('sgc-pwa-cambio'));
  });
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch((error: unknown) => {
      console.warn('No se pudo registrar el receptor de notificaciones:', error);
    });
  }
}

export function eventoInstalacion(): boolean {
  return pendiente !== null;
}

export async function solicitarInstalacion(): Promise<boolean> {
  const evento = pendiente;
  if (!evento) return false;
  pendiente = null;
  window.dispatchEvent(new Event('sgc-pwa-cambio'));
  await evento.prompt();
  return (await evento.userChoice).outcome === 'accepted';
}
