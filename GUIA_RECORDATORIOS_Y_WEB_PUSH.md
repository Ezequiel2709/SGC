# SGC — Recordatorios de asistencia y notificaciones fuera de la aplicación

## Qué hace

- **10 minutos antes** de cada clase vigente: aviso «Tu clase comenzará en 10 minutos».
- **10 minutos después** de comenzar, si todavía no existe registro de asistencia: aviso «Últimos 5 minutos para marcar tu entrada».
- Se respetan el horario histórico y la vigencia, la materia, la cuenta docente, los cambios de horario y la hora de **Bolivia (America/La_Paz)**.
- **No se generan avisos duplicados** para la misma clase/fecha/tipo.
- Si la clase ya tiene asistencia, no se generan ni envían más recordatorios de ese registro.
- Con el SGC abierto, el docente ve los recordatorios en la **campanita** y puede activar el sonido.
- Con el SGC cerrado, el dispositivo puede recibir una **notificación Web Push**, después de activar el permiso y completar la configuración del servidor.
- La suscripción es **voluntaria** y puede desactivarse desde la campanita.

Las funciones de corrección, justificación y marcación normal no se modifican. La ventana para marcar la entrada sigue siendo **15 minutos antes y 15 minutos después** del inicio de cada clase.

## 1. Descargar todos los cambios en una sola vez

En PowerShell, dentro de la carpeta del proyecto:

```powershell
cd D:\SGC\sgc
git status
git pull origin feat/titulaciones
npm install
npm run build
```

**Importante:** si el estado de Git muestra archivos controlados modificados, respáldalos antes de fusionar. Nunca uses `git reset --hard` ni `git clean -fd` para conseguir estos cambios.

## 2. Actualizar las dependencias del backend

```powershell
cd D:\SGC\sgc\backend
npm install
```

Se instala la nueva dependencia `web-push`, necesaria para entregar avisos a Chrome, Firefox, Edge y aplicaciones web compatibles. El primer `npm install` también sincronizará `backend/package-lock.json`, dado que la nueva dependencia se añadió a `backend/package.json`.

## 3. Crear las tablas en PostgreSQL

En pgAdmin, abre la base que figura como `DB_NAME` en `backend/.env`, selecciona Query Tool, carga y ejecuta:

```text
D:\SGC\sgc\backend\sql\03_recordatorios_push_sgc.sql
```

Alternativamente, si `psql` está disponible en la terminal, reemplaza el nombre de la base y usuario según `backend/.env`:

```powershell
psql -U postgres -d Proyectosistema -f "D:\SGC\sgc\backend\sql\03_recordatorios_push_sgc.sql"
```

El script crea solamente:
- `sgc_recordatorios_clase`: recordatorios por clase, con historial de lectura.
- `sgc_suscripciones_push`: suscripciones por docente y dispositivo.
- `sgc_envios_push`: seguimiento de intentos de entrega.

No elimina ni reemplaza otras tablas.

## 4. Configurar claves VAPID (solo una vez)

Desde la carpeta `backend`:

```powershell
npx web-push generate-vapid-keys
```

El comando muestra una **clave pública** y una **clave privada**. Cópialas en `backend/.env`, junto con un correo de contacto real del administrador:

```dotenv
SGC_VAPID_PUBLIC_KEY=COLOCAR_CLAVE_PUBLICA_GENERADA
SGC_VAPID_PRIVATE_KEY=COLOCAR_CLAVE_PRIVADA_GENERADA
SGC_VAPID_SUBJECT=mailto:CORREO_REAL_DEL_ADMINISTRADOR
```

Reemplaza los valores de ejemplo. La clave privada **no debe subirse a GitHub, mostrarse al frontend ni compartirse**. No cambies las claves una vez que los usuarios hayan activado avisos, porque tendrían que volver a suscribirse.

Sin VAPID, los recordatorios dentro de la campanita seguirán funcionando si ejecutaste el SQL, pero los avisos a dispositivos **no** se enviarán.

## 5. Reiniciar el SGC

En una terminal:

```powershell
cd D:\SGC\sgc\backend
npx tsx src/server.ts
```

En otra terminal:

```powershell
cd D:\SGC\sgc
npm run dev
```

**Para entregar avisos con la aplicación cerrada, el backend, PostgreSQL y la conexión a Internet del servidor deben seguir funcionando.** Si ejecutas el backend solo en tu PC, las notificaciones dejarán de enviarse cuando apagues la PC o cierres el servidor.

## 6. Activar los avisos en el dispositivo docente

1. Entra al **portal docente** y abre la **campanita**.
2. En «Avisos con la aplicación cerrada» pulsa **Activar avisos**.
3. Acepta el permiso del navegador. Si aparece «Sin sonido», puedes activar el sonido de los avisos internos por separado.
4. Puedes pulsar **Desactivar** cuando lo necesites.

**Computadora:** Web Push funciona en navegadores compatibles desde un origen HTTPS o `localhost`. En el entorno local, `http://localhost:5173` solo funciona en esa misma PC.

**Teléfono Android:** abre el SGC mediante una dirección **HTTPS real**, de preferencia instálalo y acepta el permiso.

**iPhone/iPad:** requiere iOS/iPadOS **16.4 o posterior**; primero agrega el sitio HTTPS a la **pantalla de inicio**, ábrelo como aplicación web y activa los avisos desde la campanita. Una pestaña normal de Safari no proporciona la misma funcionalidad Web Push.

Acceder por `http://192.168.x.x:5173` desde otro equipo **no equivale a HTTPS**. Esa dirección puede servir para probar pantallas, pero no para activar notificaciones push en navegadores modernos.

## 7. Prueba funcional sugerida

Configura una clase del docente para dentro de aproximadamente 10–12 minutos, usando los horarios oficiales y la fecha de vigencia correspondiente.

- Al faltar 10 minutos, debe aparecer un aviso en la campanita del docente.
- Con Web Push configurado y activado, debería aparecer una notificación del sistema aunque esté cerrada la pestaña o la app (según permisos, red y decisiones del dispositivo).
- Si el docente registra su entrada dentro de la ventana, ya **no debería llegar el segundo aviso**.
- Si no registra, 10 minutos después del inicio debe llegar «Últimos 5 minutos».
- Comprueba que los recordatorios no se multipliquen después de actualizar el navegador o reiniciar el backend.

## Notas y límites reales

- Los recordatorios se procesan cada **30 segundos**, sin garantía de entrega exactamente al segundo. La entrega Web Push depende también del navegador, el sistema operativo, el proveedor de push y la conectividad.
- No sustituyen las reglas de la universidad ni marcan asistencia automáticamente.
- Web Push **no es un servicio alojado por sí solo**: el backend debe estar accesible y funcionando.
- Si un docente instala la app en otro celular, debe activar avisos también allí.
- Los mensajes de solicitudes y respuestas que ya estaban en la campanita siguen funcionando como antes dentro del SGC; esta primera ampliación de Web Push cubre específicamente los **recordatorios de clase**.
