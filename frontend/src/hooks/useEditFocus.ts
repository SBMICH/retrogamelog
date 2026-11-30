import { useEffect, useRef } from "react";

/**
 * Foco de una fila editable: al abrir la edición va al primer campo; al cerrarla (guardar o
 * cancelar) vuelve al botón que la abrió. Devuelve la ref de ese botón.
 */
export function useEditFocus(editing: boolean, firstFieldId: string) {
  const button = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (editing) {
      document.getElementById(firstFieldId)?.focus();
    } else if (wasEditing.current) {
      button.current?.focus();
    }
    wasEditing.current = editing;
  }, [editing, firstFieldId]);
  return button;
}
