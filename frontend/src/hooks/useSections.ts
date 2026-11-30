import { useState } from "react";
import { useMounted } from "./useMounted";

/**
 * Acciones por sección de una pantalla: cada una cuenta cuántas peticiones lleva en vuelo
 * (`busy`) y guarda su último error. Un 401 lo trata `unauthorized` (que devuelve true).
 */
export function useSections(unauthorized: (error: unknown) => boolean) {
  const mounted = useMounted();
  const [saving, setSaving] = useState<Record<string, number>>({});
  const [errors, setErrors] = useState<Record<string, unknown>>({});

  const busy = (section: string) => (saving[section] ?? 0) > 0;

  /** Ejecuta la acción; devuelve su resultado, o undefined si falló (el error queda en `errors`). */
  async function run<T>(section: string, action: () => Promise<T>): Promise<T | undefined> {
    setSaving((current) => ({ ...current, [section]: (current[section] ?? 0) + 1 }));
    setErrors((current) => ({ ...current, [section]: null }));
    try {
      const result = await action();
      return mounted.current ? result : undefined;
    } catch (caught) {
      if (!mounted.current || unauthorized(caught)) return undefined;
      setErrors((current) => ({ ...current, [section]: caught }));
      return undefined;
    } finally {
      if (mounted.current) {
        setSaving((current) => ({ ...current, [section]: (current[section] ?? 1) - 1 }));
      }
    }
  }

  /** Quita el error de una sección (por ejemplo al cancelar su edición). */
  function clear(section: string) {
    setErrors((current) => ({ ...current, [section]: null }));
  }

  return { mounted, busy, errors, run, clear };
}
