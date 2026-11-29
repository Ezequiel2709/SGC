import { Router, type Request } from 'express';
import { randomBytes, createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { pool } from '../db.js';

const router = Router();
const MENSAJE = 'Si el correo corresponde a una cuenta activa, recibirás instrucciones para restablecer la contraseña.';
const VIGENCIA_MINUTOS = 20;
const limiteIp = new Map<string, { cantidad: number; hasta: number }>();

function permitido(req: Request): boolean {
  const clave = req.ip || 'desconocida';
  const actual = Date.now();
  // Límite básico por IP. Para varios servidores, sustituir por Redis o limitador compartido.
  if (limiteIp.size > 5000) {
    for (const [ip, dato] of limiteIp) {
      if (dato.hasta <= actual) limiteIp.delete(ip);
    }
  }
  const registro = limiteIp.get(clave);
  if (!registro || registro.hasta <= actual) {
    limiteIp.set(clave, { cantidad: 1, hasta: actual + 15 * 60_000 });
    return true;
  }
  if (registro.cantidad >= 10) return false;
  registro.cantidad += 1;
  return true;
}

function configuracionCorreo(): { apiKey: string; from: string; url: URL } | null {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.SGC_RESET_FROM?.trim();
  const baseUrl = process.env.SGC_FRONTEND_URL?.trim();
  if (!apiKey || !from || !baseUrl) return null;
  try {
    const url = new URL(baseUrl);
    const permitirHttpEnDesarrollo = process.env.NODE_ENV !== 'production' && url.protocol === 'http:';
    if ((url.protocol !== 'https:' && !permitirHttpEnDesarrollo)
      || url.username || url.password || url.search || url.hash) return null;
    return { apiKey, from, url };
  } catch {
    return null;
  }
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

router.post('/solicitar-recuperacion', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const correo = req.body?.correo;
  if (typeof correo !== 'string' || correo.length > 150
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo.trim())) {
    res.status(400).json({ mensaje: 'Ingresa un correo electrónico válido.' });
    return;
  }

  const correoConfig = configuracionCorreo();
  if (!correoConfig) {
    res.status(503).json({ mensaje: 'La recuperación todavía no está configurada. Contacta a Dirección de Carrera.' });
    return;
  }
  if (!permitido(req)) {
    res.status(429).json({ mensaje: 'Demasiadas solicitudes. Intenta nuevamente más tarde.' });
    return;
  }

  try {
    const resultado = await pool.query(
      'SELECT id, correo, activo FROM public.perfiles WHERE LOWER(correo) = LOWER($1) LIMIT 1',
      [correo.trim()]
    );
    const perfil = resultado.rows[0];
    if (!perfil || !perfil.activo) {
      res.json({ mensaje: MENSAJE });
      return;
    }

    const reciente = await pool.query(
      "SELECT 1 FROM public.sgc_password_resets WHERE perfil_id = $1 AND created_at > NOW() - INTERVAL '2 minutes'",
      [perfil.id]
    );
    if (reciente.rowCount) {
      res.json({ mensaje: MENSAJE });
      return;
    }

    const token = randomBytes(32).toString('hex');
    const tokenHash = hashToken(token);

    await pool.query(
      `INSERT INTO public.sgc_password_resets (perfil_id, token_hash, expires_at, created_at)
       VALUES ($1, $2, NOW() + INTERVAL '20 minutes', NOW())
       ON CONFLICT (perfil_id) DO UPDATE
       SET token_hash = EXCLUDED.token_hash,
           expires_at = EXCLUDED.expires_at,
           created_at = NOW()`,
      [perfil.id, tokenHash]
    );

    const enlace = new URL(correoConfig.url.href);
    enlace.hash = 'recuperar=' + encodeURIComponent(token);

    try {
      const respuesta = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + correoConfig.apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: correoConfig.from,
          to: [perfil.correo],
          subject: 'SGC: restablecer contraseña',
          text: 'Se solicitó restablecer la contraseña de tu cuenta SGC.\n\n'
            + 'Abre este enlace para elegir una nueva contraseña (válido por '
            + VIGENCIA_MINUTOS + ' minutos):\n' + enlace.toString()
            + '\n\nSi no realizaste esta solicitud, ignora este mensaje.\n',
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (!respuesta.ok) throw new Error('El servicio de correo rechazó el envío.');
    } catch (error) {
      // Un enlace que no se entregó no debe conservarse.
      await pool.query(
        'DELETE FROM public.sgc_password_resets WHERE perfil_id = $1 AND token_hash = $2',
        [perfil.id, tokenHash]
      );
      console.error('No se pudo enviar un correo de recuperación.');
    }

    // La respuesta no revela si la cuenta existe ni si el proveedor entregó el mensaje.
    res.json({ mensaje: MENSAJE });
  } catch (error) {
    console.error('Error al solicitar recuperación:', error);
    res.status(500).json({ mensaje: 'No se pudo procesar la solicitud en este momento.' });
  }
});

router.post('/restablecer-password', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!permitido(req)) {
    res.status(429).json({ mensaje: 'Demasiados intentos. Intenta nuevamente más tarde.' });
    return;
  }
  const token = req.body?.token;
  const password = req.body?.password;
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) {
    res.status(400).json({ mensaje: 'El enlace de recuperación es inválido o ha vencido.' });
    return;
  }
  if (typeof password !== 'string' || password.length < 10
    || Buffer.byteLength(password, 'utf8') > 72) {
    res.status(400).json({ mensaje: 'La contraseña debe tener al menos 10 caracteres y no superar 72 bytes.' });
    return;
  }

  const cliente = await pool.connect().catch(() => null);
  if (!cliente) {
    res.status(503).json({ mensaje: 'No se puede conectar con la base de datos.' });
    return;
  }
  try {
    const passwordHash = await bcrypt.hash(password, 12);
    await cliente.query('BEGIN');
    const resultado = await cliente.query(
      `SELECT r.perfil_id FROM public.sgc_password_resets r
       JOIN public.perfiles p ON p.id = r.perfil_id
       WHERE r.token_hash = $1 AND r.expires_at > NOW() AND p.activo IS TRUE
       FOR UPDATE OF r`,
      [hashToken(token)]
    );
    if (!resultado.rows[0]) {
      await cliente.query('ROLLBACK');
      res.status(400).json({ mensaje: 'El enlace de recuperación es inválido o ha vencido.' });
      return;
    }

    await cliente.query(
      'UPDATE public.perfiles SET password_hash = $1, version_sesion = version_sesion + 1 WHERE id = $2',
      [passwordHash, resultado.rows[0].perfil_id]
    );
    await cliente.query('DELETE FROM public.sgc_password_resets WHERE perfil_id = $1',
      [resultado.rows[0].perfil_id]);
    await cliente.query('COMMIT');
    res.json({ mensaje: 'Contraseña actualizada. Inicia sesión con tu nueva contraseña.' });
  } catch (error) {
    await cliente.query('ROLLBACK').catch(() => undefined);
    console.error('Error al restablecer contraseña:', error);
    res.status(500).json({ mensaje: 'No se pudo restablecer la contraseña.' });
  } finally {
    cliente.release();
  }
});

export default router;
