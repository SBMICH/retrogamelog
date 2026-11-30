const DEFAULT_API_URL = "http://127.0.0.1:8000";

/**
 * Quita las barras finales de una dirección. Un bucle en vez de una expresión regular:
 * `/\/+$/` tarda un tiempo cuadrático con una cadena larga de barras seguida de otro carácter.
 */
export function quitarBarrasFinales(url: string): string {
  let fin = url.length;
  while (fin > 0 && url.endsWith("/", fin)) fin -= 1;
  return url.slice(0, fin);
}

export const API_URL: string = quitarBarrasFinales(
  import.meta.env.VITE_API_URL || DEFAULT_API_URL,
);

export interface HealthResponse {
  status: string;
}

/** Consulta GET /health. Lanza un Error si la API no responde o responde con error. */
export async function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const response = await fetch(`${API_URL}/health`, { signal });
  if (!response.ok) {
    throw new Error(`La API respondió con el código ${response.status}`);
  }
  return (await response.json()) as HealthResponse;
}
