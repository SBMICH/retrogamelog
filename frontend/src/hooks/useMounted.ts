import { useEffect, useRef, type RefObject } from "react";

/** `ref.current` es false cuando el componente ya se desmontó: sirve para ignorar respuestas tardías. */
export function useMounted(): RefObject<boolean> {
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}
