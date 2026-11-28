import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { clearToken, loadToken, saveToken } from "./tokenStorage";

interface AuthState {
  token: string | null;
  /** Aviso para la pantalla de inicio de sesión (cuenta creada, sesión caducada). */
  notice: string | null;
  signIn: (token: string) => void;
  signOut: () => void;
  expireSession: () => void;
  setNotice: (notice: string | null) => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => loadToken());
  const [notice, setNotice] = useState<string | null>(null);

  const signIn = useCallback((value: string) => {
    saveToken(value);
    setToken(value);
    setNotice(null);
  }, []);

  const signOut = useCallback(() => {
    clearToken();
    setToken(null);
  }, []);

  const expireSession = useCallback(() => {
    clearToken();
    setToken(null);
    setNotice("Tu sesión caducó o ya no es válida. Inicia sesión de nuevo.");
  }, []);

  const value = useMemo(
    () => ({ token, notice, signIn, signOut, expireSession, setNotice }),
    [token, notice, signIn, signOut, expireSession],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth debe usarse dentro de AuthProvider");
  return context;
}
