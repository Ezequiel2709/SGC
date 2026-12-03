import { Router } from 'express';
import { pool } from '../db.js';
import { credencialValida, endpointPermitido, pushHabilitado, vapidPublicKey } from '../web-push.js';

const router = Router();

// Se monta detrás de autenticar + permitirRoles('docente').
router.get('/push/config', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ habilitado: pushHabilitado, publicKey: vapidPublicKey });
});

router.post('/push/suscripcion', async (req, res) => {
  if (!pushHabilitado) {
    res.status(503).json({ mensaje: 'Las notificaciones aún no están configuradas.' }); return;
  }
  const endpoint = req.body?.endpoint;
  const keys = req.body?.keys;
  const usuarioId = res.locals.usuario?.id as string | undefined;
  if (!usuarioId || !endpointPermitido(endpoint) ||
      !credencialValida(keys?.p256dh, 50) || !credencialValida(keys?.auth, 15)) {
    res.status(400).json({ mensaje: 'Suscripción push inválida.' }); return;
  }
  try {
    await pool.query(`
      INSERT INTO public.docente_push_suscripciones(perfil_id, endpoint, p256dh, auth)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (endpoint) DO UPDATE
        SET perfil_id = EXCLUDED.perfil_id,
            p256dh = EXCLUDED.p256dh,
            auth = EXCLUDED.auth,
            fecha_actualizacion = (now() AT TIME ZONE 'America/La_Paz')
    `, [usuarioId, endpoint, keys.p256dh, keys.auth]);
    res.status(201).json({ mensaje: 'Avisos activados para este dispositivo.' });
  } catch (error) {
    console.error('Error al guardar suscripción push:', error);
    res.status(500).json({ mensaje: 'No se pudieron activar los avisos.' });
  }
});

router.delete('/push/suscripcion', async (req, res) => {
  const endpoint = req.body?.endpoint;
  const usuarioId = res.locals.usuario?.id as string | undefined;
  if (typeof endpoint !== 'string' || !endpointPermitido(endpoint)) {
    res.status(400).json({ mensaje: 'Suscripción inválida.' }); return;
  }
  try {
    await pool.query(
      'DELETE FROM public.docente_push_suscripciones WHERE endpoint = $1 AND perfil_id = $2',
      [endpoint, usuarioId]
    );
    res.status(204).send();
  } catch (error) {
    console.error('Error al borrar suscripción push:', error);
    res.status(500).json({ mensaje: 'No se pudo desactivar el aviso.' });
  }
});

export default router;
