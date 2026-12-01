
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { FilePlus2, X } from 'lucide-react';

import {
  registrarCorrespondencia,
  type NuevoDocumento,
} from '../lib/backend';

type Props = {
  token: string;
  alGuardar: () => void;
  alCancelar: () => void;
};

export default function FormularioCorrespondencia({
  token,
  alGuardar,
  alCancelar,
}: Props) {
  const [tipo, setTipo] =
    useState<'recibida' | 'expedida'>('recibida');

  const [remitente, setRemitente] = useState('');
  const [destinatario, setDestinatario] = useState('');
  const [referencia, setReferencia] = useState('');
  const [descripcion, setDescripcion] = useState('');

  const [fechaDocumento, setFechaDocumento] = useState('');
  const [fechaRecepcion, setFechaRecepcion] = useState('');
  const [fechaLimite, setFechaLimite] = useState('');

  const [gestion, setGestion] =
    useState(new Date().getFullYear());

  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  const tituloId = useId();
  const descripcionId = useId();
  const dialogoRef = useRef<HTMLElement>(null);
  const cerrarRef = useRef(alCancelar);
  const guardandoRef = useRef(guardando);

  useEffect(() => {
    cerrarRef.current = alCancelar;
    guardandoRef.current = guardando;
  }, [alCancelar, guardando]);

  useEffect(() => {
    const focoAnterior = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const overflowAnterior = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const selector = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])';
    dialogoRef.current?.querySelector<HTMLElement>('select, input, textarea')?.focus();

    function controlarTeclado(evento: KeyboardEvent) {
      if (evento.key === 'Escape') {
        evento.preventDefault();
        if (!guardandoRef.current) cerrarRef.current();
        return;
      }

      if (evento.key !== 'Tab') return;

      const elementos = Array.from(dialogoRef.current?.querySelectorAll<HTMLElement>(selector) ?? [])
        .filter((elemento) => elemento.getClientRects().length > 0);
      if (elementos.length === 0) {
        evento.preventDefault();
        dialogoRef.current?.focus();
        return;
      }

      const primero = elementos[0];
      const ultimo = elementos[elementos.length - 1];
      if (evento.shiftKey && (document.activeElement === primero || !dialogoRef.current?.contains(document.activeElement))) {
        evento.preventDefault();
        ultimo.focus();
      } else if (!evento.shiftKey && (document.activeElement === ultimo || !dialogoRef.current?.contains(document.activeElement))) {
        evento.preventDefault();
        primero.focus();
      }
    }

    document.addEventListener('keydown', controlarTeclado);
    return () => {
      document.removeEventListener('keydown', controlarTeclado);
      document.body.style.overflow = overflowAnterior;
      focoAnterior?.focus();
    };
  }, []);

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();

    if (guardando) return;

    setError('');

    if (
      !Number.isInteger(gestion) ||
      gestion < 2000 ||
      gestion > 2100
    ) {
      setError('Debes ingresar una gestión válida.');
      return;
    }

    setGuardando(true);

    const documento: NuevoDocumento = {
      tipo,
      remitente: remitente.trim(),
      destinatario: destinatario.trim(),
      referencia: referencia.trim(),
      gestion,
    };

    if (descripcion.trim()) {
      documento.descripcion = descripcion.trim();
    }

    if (fechaDocumento) {
      documento.fecha_documento = fechaDocumento;
    }

    if (tipo === 'recibida' && fechaRecepcion) {
      documento.fecha_recepcion = fechaRecepcion;
    }

    if (fechaLimite) {
      documento.fecha_limite = fechaLimite;
    }

    try {
      await registrarCorrespondencia(token, documento);
      alGuardar();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo guardar el documento.'
      );
    } finally {
      setGuardando(false);
    }
  }

  return createPortal(
    <div
      className="sgc-cor-modal-overlay"
      onMouseDown={(evento) => {
        if (evento.target === evento.currentTarget && !guardando) alCancelar();
      }}
    >
      <section
        ref={dialogoRef}
        className="sgc-cor-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        aria-describedby={descripcionId}
        tabIndex={-1}
      >
        <header className="sgc-cor-modal-cabecera">
          <div className="sgc-cor-modal-encabezado">
            <span className="sgc-cor-modal-etiqueta">
              <FilePlus2 size={17} aria-hidden="true" />
              CORRESPONDENCIA · NUEVO REGISTRO
            </span>
            <h2 id={tituloId}>Registrar nuevo documento</h2>
            <p id={descripcionId}>
              Completa los datos del documento recibido o expedido.
              Los campos marcados con * son obligatorios.
            </p>
          </div>
          <button
            type="button"
            className="sgc-cor-modal-cerrar"
            aria-label="Cerrar formulario"
            title="Cerrar"
            disabled={guardando}
            onClick={alCancelar}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        <form className="sgc-cor-modal-formulario" onSubmit={guardar}>
          <div className="sgc-cor-modal-campos">
            <label className="sgc-cor-modal-campo" htmlFor="tipo-documento">
              <span>Tipo de documento *</span>
              <select
                id="tipo-documento"
                value={tipo}
                onChange={(e) => setTipo(e.target.value as 'recibida' | 'expedida')}
                required
              >
                <option value="recibida">Recibida</option>
                <option value="expedida">Expedida</option>
              </select>
            </label>

            <label className="sgc-cor-modal-campo" htmlFor="gestion">
              <span>Gestión (año) *</span>
              <input
                id="gestion"
                type="number"
                min={2000}
                max={2100}
                step={1}
                value={gestion}
                onChange={(e) => setGestion(Number(e.target.value))}
                required
              />
            </label>

            {tipo === 'expedida' && (
              <p className="sgc-cor-modal-nota sgc-cor-modal-ancho">
                El número correlativo de los documentos expedidos se genera
                automáticamente por el sistema al guardar.
              </p>
            )}

            <label className="sgc-cor-modal-campo" htmlFor="remitente">
              <span>Remitente *</span>
              <input
                id="remitente"
                value={remitente}
                onChange={(e) => setRemitente(e.target.value)}
                required
                maxLength={200}
                placeholder="Quién envía el documento"
              />
            </label>

            <label className="sgc-cor-modal-campo" htmlFor="destinatario">
              <span>Destinatario *</span>
              <input
                id="destinatario"
                value={destinatario}
                onChange={(e) => setDestinatario(e.target.value)}
                required
                maxLength={200}
                placeholder="A quién está dirigido"
              />
            </label>

            <label className="sgc-cor-modal-campo sgc-cor-modal-ancho" htmlFor="referencia">
              <span>Referencia / Asunto *</span>
              <input
                id="referencia"
                value={referencia}
                onChange={(e) => setReferencia(e.target.value)}
                required
                placeholder="Asunto del documento"
              />
            </label>

            <label className="sgc-cor-modal-campo sgc-cor-modal-ancho" htmlFor="descripcion">
              <span>Descripción</span>
              <textarea
                id="descripcion"
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
                rows={3}
                placeholder="Detalles adicionales (opcional)"
              />
            </label>

            <label className="sgc-cor-modal-campo" htmlFor="fecha-documento">
              <span>Fecha del documento</span>
              <input
                id="fecha-documento"
                type="date"
                value={fechaDocumento}
                onChange={(e) => setFechaDocumento(e.target.value)}
              />
            </label>

            {tipo === 'recibida' && (
              <label className="sgc-cor-modal-campo" htmlFor="fecha-recepcion">
                <span>Fecha de recepción</span>
                <input
                  id="fecha-recepcion"
                  type="date"
                  value={fechaRecepcion}
                  onChange={(e) => setFechaRecepcion(e.target.value)}
                />
              </label>
            )}

            <label className="sgc-cor-modal-campo" htmlFor="fecha-limite">
              <span>Fecha límite</span>
              <input
                id="fecha-limite"
                type="date"
                value={fechaLimite}
                onChange={(e) => setFechaLimite(e.target.value)}
              />
            </label>
          </div>

          {error && (
            <div className="sgc-cor-modal-error" role="alert">
              {error}
            </div>
          )}

          <footer className="sgc-cor-modal-acciones">
            <button
              type="button"
              className="sgc-cor-modal-cancelar"
              onClick={alCancelar}
              disabled={guardando}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="sgc-cor-modal-guardar"
              disabled={guardando}
            >
              {guardando ? 'Guardando...' : 'Guardar documento'}
            </button>
          </footer>
        </form>
      </section>
    </div>,
    document.body
  );
}
