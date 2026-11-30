import { useEffect, useRef, useState } from "react";

interface ConfirmActionProps {
  label: string;
  /** Nombre accesible del botón si hay varios iguales en la pantalla (el texto visible es `label`). */
  ariaLabel?: string;
  question: string;
  confirmLabel: string;
  busy?: boolean;
  onConfirm: () => void;
}

/** Acción destructiva que pide confirmación en la misma pantalla antes de ejecutarse. */
export function ConfirmAction({
  label,
  ariaLabel,
  question,
  confirmLabel,
  busy = false,
  onConfirm,
}: ConfirmActionProps) {
  const [asking, setAsking] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const confirm = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  // El foco sigue al control: al preguntar va a "confirmar"; al cancelar vuelve al botón original.
  useEffect(() => {
    if (asking) {
      confirm.current?.focus();
    } else if (returnFocus.current) {
      returnFocus.current = false;
      trigger.current?.focus();
    }
  }, [asking]);

  if (!asking) {
    return (
      <button
        ref={trigger}
        type="button"
        className="btn"
        aria-label={ariaLabel}
        onClick={() => setAsking(true)}
      >
        {label}
      </button>
    );
  }
  return (
    <div className="form-alert confirm" role="group" aria-label={question}>
      <p>{question}</p>
      <div className="actions">
        <button
          ref={confirm}
          type="button"
          className="btn btn-primary"
          aria-disabled={busy || undefined}
          onClick={() => {
            if (busy) return;
            setAsking(false);
            onConfirm();
          }}
        >
          {confirmLabel}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            returnFocus.current = true;
            setAsking(false);
          }}
        >
          Cancelar
        </button>
      </div>
    </div>
  );
}
