interface SwitchProps {
  label: string;
  checked: boolean;
  onChange: () => void;
}

/** Interruptor: píldora con un círculo que se desliza. */
export function Switch({ label, checked, onChange }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className="switch"
      onClick={onChange}
    >
      <span className="switch-label">{label}</span>
      <span className="switch-track" aria-hidden="true">
        <span className="switch-thumb" />
      </span>
    </button>
  );
}
