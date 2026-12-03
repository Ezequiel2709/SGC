# SGC · Instalación PWA y notificaciones de asistencia

## Qué se implementó

- El portal web SGC puede instalarse como una aplicación desde navegadores compatibles.
- El docente habilita o deshabilita **voluntariamente** los avisos desde su portal.
- Se programan **dos recordatorios por clase**: 10 minutos antes del inicio y 5 minutos antes del cierre de la ventana de marcado (es decir, 10 minutos después del inicio).
- Los avisos se envían mediante **Web Push** y un **service worker**, incluso cuando el SGC no está abierto, siempre que el dispositivo y el servicio push permitan la entrega.
- Se consulta la asistencia y el horario **en PostgreSQL** antes de enviar; si ya registró su entrada no se envían los próximos avisos.
- No modifica el registro de entrada (fotografía obligatoria y ventana de ±15 minutos), y **no permite registrar asistencia sin conexión**.
- Al cerrar sesión se intenta desvincular el dispositivo para evitar notificaciones a una sesión cerrada.

## Activación en el servidor

Desde la raíz del repositorio, con PostgreSQL respaldado:

```powershell
psql -U postgres -d sgc_db -f backend/sql/04_push_docentes.sql
cd backend
npm install
npx web-push generate-vapid-keys
```

El comando `npm install` instala la nueva dependencia `web-push`, actualiza automáticamente `backend/package-lock.json`, y permite realizar después instalaciones reproducibles con `npm ci`. **Sube también ese archivo de bloqueo actualizado antes de desplegar a producción.**

Añadir al archivo privado `backend/.env`:

```dotenv
VAPID_PUBLIC_KEY=<clave_publica_generada>
VAPID_PRIVATE_KEY=<clave_privada_generada>
VAPID_SUBJECT=mailto:<correo_real_del_administrador>
```

El servicio requiere además las variables existentes del sistema (base de datos, JWT, etc.). No subir las claves privadas a GitHub. El backend arranca el programador de avisos automáticamente al disponer de las tres variables VAPID; si no están presentes el SGC sigue funcionando, pero los avisos están deshabilitados.

Para arrancar el backend:

```powershell
npm run dev
```

En otra terminal, desde la raíz del repositorio:

```powershell
npm install
npm run dev
```

## Uso desde el celular

1. Abrir el SGC mediante su dominio **HTTPS** (o `localhost` en desarrollo).
2. Iniciar sesión como docente.
3. Android: pulsar **Instalar SGC** si el navegador lo ofrece; también se puede usar el menú de Chrome. iPhone/iPad: abrir en Safari, **Compartir → Agregar a pantalla de inicio**, y después abrir el ícono SGC instalado.
4. Pulsar **Activar notificaciones** y aceptar el permiso solicitado por el navegador. La suscripción es independiente por dispositivo.
5. Para dejar de recibir avisos, pulsar **Desactivar notificaciones**; cerrar sesión también intenta cancelar la suscripción.

### Condiciones y pruebas

- No funciona con una URL de IP local HTTP abierta desde otro celular (por ejemplo, `http://192.168.1.10:5173`), porque el service worker y la API Push requieren un **contexto seguro**. Para pruebas móviles usar un dominio HTTPS válido.
- El teléfono debe permitir notificaciones, tener conectividad y no bloquearlas por ahorro de energía o ajustes de sistema. El sonido/vibración los controla el sistema operativo, no el frontend.
- En iPhone/iPad la recepción push requiere una **web app agregada a la pantalla de inicio** (iOS/iPadOS 16.4+).
- Las notificaciones push no reemplazan el registro presencial de asistencia: al tocar el aviso, el docente abre el SGC y debe marcar con fotografía dentro de la ventana permitida.
- Si el backend está apagado o hay una falla de conectividad, el aviso puede no salir; no se garantiza entrega exacta al segundo. Se evita duplicar avisos por clase/tipo/dispositivo.
- Si una clase inicia a las 09:00, se intenta avisar a las **08:50** y a las **09:10**; el marcado cierra a las **09:15**. Si se registra la entrada a las 08:55, se omite el aviso de las 09:10.
- La hora se obtiene de la base de datos con zona `America/La_Paz`. El programador revisa candidatos cada 30 segundos y cada recordatorio tiene una ventana de despacho de 90 segundos.
- Para comprobar la compilación del frontend ejecutar `npm run build`; para tipado del backend ejecutar `cd backend && npm run check`.

## Despliegue

Si el frontend y backend utilizan distintos dominios, configurar `VITE_API_URL` para Vite y `SGC_ALLOWED_ORIGINS` para Express, con direcciones HTTPS reales. Servir `manifest.webmanifest`, `sw.js` e íconos desde el mismo origen del frontend, sin proteger el service worker con JWT. Almacenar las suscripciones en PostgreSQL y mantener el proceso Node.js del backend encendido para ejecutar el programador.

**Nota:** los íconos suministrados son SVG escalables. Algunos dispositivos pueden requerir también versiones PNG 192 × 192 y 512 × 512 para mostrar correctamente el ícono instalado.
