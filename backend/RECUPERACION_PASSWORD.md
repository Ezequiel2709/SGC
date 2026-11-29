# SGC — Recuperación de contraseña por correo

Estado: código incorporado en la rama de trabajo; requiere migración SQL y proveedor de correo antes de usarse.
No ejecutar en la rama main sin pruebas.

## 1. Preparar PostgreSQL

Hacer una copia de seguridad de la base de datos del SGC.
En pgAdmin, seleccionar la base correcta y ejecutar una vez (es reejecutable):

`backend/sql/06_recuperacion_password.sql`

Crea `public.sgc_password_resets` y no modifica usuarios ni contraseñas existentes.
La migración presupone que `public.perfiles.id` es BIGINT y
que `perfiles.version_sesion` ya existe (migración 04).

## 2. Configurar el servidor de correos

En `backend/.env`, agregar estas variables, con valores reales:

```dotenv
RESEND_API_KEY=tu_clave_privada_de_resend
SGC_RESET_FROM=SGC <noreply@tu-dominio-verificado.com>
SGC_FRONTEND_URL=http://localhost:5173
```

- El servicio de correo elegido es Resend mediante su API REST HTTPS.
- Debes crear/verificar el dominio remitente en Resend y obtener una API key.
- En desarrollo, si abres el correo desde el celular, configurar `SGC_FRONTEND_URL`
  con la URL de tu PC accesible en la red local, por ejemplo `http://192.168.1.10:5173`.
- En producción, `SGC_FRONTEND_URL` debe usar HTTPS y un dominio válido.
- Nunca subir `.env` ni compartir la clave API.
- El equipo de desarrollo necesita internet para enviar los correos.
- Si falta configuración de correo, la API devuelve 503 y no simula envío.

## 3. Iniciar

Desde `backend`: `npx tsx watch src/server.ts`.
Desde la raíz: `npm run dev`.

## 4. Flujo

1. Pulsar «¿Olvidaste tu contraseña?» desde el login.
2. Escribir el correo vinculado a una cuenta activa.
3. El backend crea un token criptográfico aleatorio de 32 bytes.
4. Guarda únicamente su resumen SHA-256 con vencimiento a los 20 minutos.
5. Envía un enlace de un solo uso al correo mediante Resend.
6. Abrir el enlace y registrar una contraseña nueva (10+ caracteres; hasta 72 bytes).
7. El backend verifica el token, cifra la contraseña con bcrypt, elimina el token
   e incrementa `perfiles.version_sesion` para revocar JWT anteriores.

## 5. Rutas HTTP

- `POST /api/auth/solicitar-recuperacion`: JSON `{"correo":"correo@ejemplo.com"}`
- `POST /api/auth/restablecer-password`: JSON `{"token":"...","password":"contraseña nueva"}`

Las respuestas de solicitud no permiten saber si el correo existe.
Existe un limitador básico de peticiones por IP en memoria (10/15 minutos)
y una espera de 2 minutos entre solicitudes por cuenta.
Para despliegue distribuido, reemplazar el limitador en memoria por uno compartido.

## 6. Pruebas antes de integrar

- Probar `npm run build` en la raíz y `npx tsc --noEmit` en `backend`.
- Verificar que una cuenta activa recibe un correo.
- Verificar que un correo inexistente no revela información.
- Verificar que enlace vencido o ya usado no funciona.
- Verificar que una nueva contraseña permite iniciar sesión.
- Verificar que el JWT obtenido antes del cambio deja de funcionar.
- Verificar que el login y los cuatro módulos siguen funcionando.
- Revisar errores de proveedor y que no se registren tokens en consola.
- Asegurarse de no exponer la clave API ni tokens en capturas o logs.

Correspondencia: la rama queda disponible para futuros cambios; este commit
no modifica el comportamiento del módulo de Correspondencia.
