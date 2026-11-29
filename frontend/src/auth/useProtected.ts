import { useCallback, useEffect } from "react";
import { ApiError } from "../api/auth";
import { useAuth } from "./AuthContext";

/**
 * Para pantallas que exigen sesión: sin token lleva a iniciar sesión, y `unauthorized`
 * trata un 401 (borra el token, avisa y lleva a iniciar sesión). Devuelve true si lo era.
 */
export function useProtected(navigate: (to: string) => void) {
  const { token, expireSession } = useAuth();

  useEffect(() => {
    if (!token) navigate("/entrar");
  }, [token, navigate]);

  const unauthorized = useCallback(
    (error: unknown): boolean => {
      if (error instanceof ApiError && error.status === 401) {
        expireSession();
        navigate("/entrar");
        return true;
      }
      return false;
    },
    [expireSession, navigate],
  );

  return { token, unauthorized };
}
