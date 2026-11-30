import { generalMessage } from "../lib/errors";

interface ErrorBoxProps {
  error: unknown;
  /** Campos del cuerpo que ya se muestran junto a su control (no se repiten aquí). */
  shown?: string[];
}

/** Aviso general de un error de la API (red, 4xx, 5xx o un 422 sin campo). */
export function ErrorBox({ error, shown = [] }: ErrorBoxProps) {
  if (!error) return null;
  const message = generalMessage(error, ...shown);
  if (!message) return null;
  return (
    <div role="alert" className="form-alert">
      <p>{message}</p>
    </div>
  );
}
