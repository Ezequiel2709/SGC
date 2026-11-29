import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import '../styles/correspondencia-modal.css';

type Props = {
  titulo: string;
  descripcion?: string;
  onCerrar: () => void;
  children: ReactNode;
  ancho?: 'normal' | 'amplio';
};

export default function ModalCorrespondencia({
  titulo, descripcion, onCerrar, children, ancho = 'normal',
}: Props) {
  const modalRef = useRef<HTMLDivElement>(null);
  const cerrarRef = useRef(onCerrar);
  cerrarRef.current = onCerrar;

  useEffect(() => {
    const focoAnterior = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflowAnterior = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    modalRef.current?.focus();

    function manejarTecla(evento: KeyboardEvent) {
      if (evento.key === 'Escape') {
        evento.preventDefault();
        cerrarRef.current();
      }
      if (evento.key === 'Tab') {
        const controles = modalRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
        );
        if (!controles?.length) {
          evento.preventDefault();
          modalRef.current?.focus();
          return;
        }
        const primero = controles[0];
        const ultimo = controles[controles.length - 1];
        if (evento.shiftKey && (document.activeElement === primero || document.activeElement === modalRef.current)) {
          evento.preventDefault();
          ultimo.focus();
        } else if (!evento.shiftKey && document.activeElement === ultimo) {
          evento.preventDefault();
          primero.focus();
        }
      }
    }

    document.addEventListener('keydown', manejarTecla);
    return () => {
      document.removeEventListener('keydown', manejarTecla);
      document.body.style.overflow = overflowAnterior;
      focoAnterior?.focus();
    };
  }, []);

  return createPortal(
    <div className="sgc-cor-modal-fondo" onMouseDown={(evento) => {
      // Cerrar solo al hacer clic fuera del contenido; los clics dentro no cierran.
      if (evento.target === evento.currentTarget) onCerrar();
    }}>
      <div
        ref={modalRef}
        className={'sgc-cor-modal sgc-cor-modal--' + ancho}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sgc-cor-modal-titulo"
        tabIndex={-1}
      >
        <header className="sgc-cor-modal-cabecera">
          <div>
            <span className="sgc-cor-modal-etiqueta">SGC · Correspondencia</span>
            <h2 id="sgc-cor-modal-titulo">{titulo}</h2>
            {descripcion && <p>{descripcion}</p>}
          </div>
          <button type="button" className="sgc-cor-modal-cerrar" onClick={onCerrar} aria-label="Cerrar ventana" title="Cerrar">
            <X size={22} aria-hidden="true" />
          </button>
        </header>
        <div className="sgc-cor-modal-cuerpo">{children}</div>
      </div>
    </div>,
    document.body
  );
}
