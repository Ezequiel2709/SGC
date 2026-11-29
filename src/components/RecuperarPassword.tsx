import { useState, type FormEvent } from 'react';
import { ArrowLeft, KeyRound, Mail, ShieldCheck, X } from 'lucide-react';
import { API_URL } from '../lib/api';
import '../styles/recuperacion-password.css';

type Props = {
  tokenInicial?: string;
  onCerrar: () => void;
};

async function enviar(ruta: string, datos: Record<string, string>): Promise<string> {
  const respuesta = await fetch(API_URL + '/api/auth/' + ruta, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(datos),
  });
  const json: { mensaje?: string } = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) throw new Error(json.mensaje || 'No se pudo completar la solicitud.');
  return json.mensaje || 'Solicitud recibida.';
}

export default function RecuperarPassword({ tokenInicial = '', onCerrar }: Props) {
  const desdeEnlace = Boolean(tokenInicial);
  const [correo, setCorreo] = useState('');
  const [password, setPassword] = useState('');
  const [confirmacion, setConfirmacion] = useState('');
  const [cargando, setCargando] = useState(false);
  const [mensaje, setMensaje] = useState('');
  const [error, setError] = useState('');

  async function enviarFormulario(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (cargando) return;
    setError('');
    setMensaje('');
    if (desdeEnlace && password !== confirmacion) {
      setError('Las contraseñas no coinciden.');
      return;
    }
    if (desdeEnlace && (password.length < 10 || new TextEncoder().encode(password).length > 72)) {
      setError('La nueva contraseña debe tener al menos 10 caracteres y no superar 72 bytes.');
      return;
    }
    setCargando(true);
    try {
      const texto = desdeEnlace
        ? await enviar('restablecer-password', { token: tokenInicial, password })
        : await enviar('solicitar-recuperacion', { correo: correo.trim() });
      setMensaje(texto);
      setPassword('');
      setConfirmacion('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo completar la operación.');
    } finally {
      setCargando(false);
    }
  }

  return (
    <div className="sgc-reset-fondo">
      <section className="sgc-reset-tarjeta" role="dialog" aria-modal="true" aria-labelledby="sgc-reset-titulo">
        <button type="button" onClick={onCerrar} className="sgc-reset-cerrar" aria-label="Cerrar recuperación">
          <X size={23} />
        </button>
        <div className="sgc-reset-icono"><KeyRound size={27} /></div>
        <h2 id="sgc-reset-titulo">{desdeEnlace ? 'Crear nueva contraseña' : 'Recuperar contraseña'}</h2>
        <p className="sgc-reset-descripcion">
          {desdeEnlace
            ? 'Escribe una contraseña nueva para tu cuenta SGC.'
            : 'Ingresa el correo asociado a tu cuenta. Si está registrada y activa, recibirás un enlace temporal.'}
        </p>

        {mensaje ? (
          <div className="sgc-reset-confirmacion" role="status">
            <ShieldCheck size={23} />
            <p>{mensaje}</p>
            <button type="button" onClick={onCerrar} className="sgc-reset-principal">Volver al inicio de sesión</button>
          </div>
        ) : (
          <form onSubmit={enviarFormulario} className="sgc-reset-formulario">
            {!desdeEnlace ? (
              <label>
                Correo electrónico
                <span className="sgc-reset-input">
                  <Mail size={19} />
                  <input type="email" required autoComplete="email" maxLength={150}
                    value={correo} onChange={e => setCorreo(e.target.value)}
                    placeholder="tu.correo@ejemplo.com" disabled={cargando} />
                </span>
              </label>
            ) : (
              <>
                <label>Nueva contraseña
                  <input type="password" required minLength={10} autoComplete="new-password"
                    value={password} onChange={e => setPassword(e.target.value)}
                    placeholder="Mínimo 10 caracteres" disabled={cargando} />
                </label>
                <label>Confirmar contraseña
                  <input type="password" required minLength={10} autoComplete="new-password"
                    value={confirmacion} onChange={e => setConfirmacion(e.target.value)}
                    placeholder="Repite la contraseña" disabled={cargando} />
                </label>
              </>
            )}
            {error && <p className="sgc-reset-error" role="alert">{error}</p>}
            <button className="sgc-reset-principal" type="submit" disabled={cargando}>
              {cargando ? 'Procesando...' : desdeEnlace ? 'Guardar nueva contraseña' : 'Enviar enlace de recuperación'}
            </button>
          </form>
        )}
        <button type="button" className="sgc-reset-volver" onClick={onCerrar}>
          <ArrowLeft size={17} /> Regresar al SGC
        </button>
      </section>
    </div>
  );
}
