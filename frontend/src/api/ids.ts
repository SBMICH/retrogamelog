/** Mayor ID que guarda la base (columnas INTEGER de PostgreSQL). */
export const MAX_ID = 2_147_483_647;

/** true si el valor es un ID válido de la API: un entero entre 1 y MAX_ID. */
export function isValidId(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MAX_ID;
}

/**
 * Devuelve el ID listo para ponerlo en una dirección de la API. Lanza un error si no es un
 * entero válido, para que un valor como "1/../../me" o NaN nunca llegue a `fetch`.
 */
export function idSegment(value: unknown): string {
  if (!isValidId(value)) {
    throw new Error("Identificador no válido.");
  }
  return encodeURIComponent(String(value));
}
