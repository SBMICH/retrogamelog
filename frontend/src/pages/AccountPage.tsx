import { useEffect, useState } from "react";
import { ApiError, getMe, type User } from "../api/auth";
import { useAuth } from "../auth/AuthContext";
import { Window } from "../components/Window";

interface Props {
  navigate: (to: string) => void;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("es", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/** Pantalla protegida: sin token manda a iniciar sesión; un 401 borra el token. */
export function AccountPage({ navigate }: Props) {
  const { token, expireSession } = useAuth();
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!token) {
      navigate("/entrar");
      return;
    }
    const controller = new AbortController();
    setError(null);
    getMe(token, controller.signal)
      .then((loaded) => {
        // Respuesta tardía (se cerró la sesión o se salió de la pantalla): se ignora.
        if (!controller.signal.aborted) setUser(loaded);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        if (caught instanceof ApiError && caught.status === 401) {
          expireSession();
          navigate("/entrar");
        } else {
          setError(
            caught instanceof ApiError && caught.status === 0
              ? caught.message
              : "No se pudo cargar tu cuenta. Inténtalo de nuevo.",
          );
        }
      });
    return () => controller.abort();
  }, [token, attempt, expireSession, navigate]);

  if (!token) return null;

  return (
    <Window title="Mi cuenta" titleId="account-title" level={1}>
      {error && (
        <div role="alert" className="form-alert">
          <p>{error}</p>
          <button
            type="button"
            className="btn"
            onClick={() => setAttempt((n) => n + 1)}
          >
            Reintentar
          </button>
        </div>
      )}
      {!user && !error && <p role="status">Cargando tu cuenta...</p>}
      {user && (
        <dl className="account-data">
          <dt>Nombre de usuario</dt>
          <dd>{user.username}</dd>
          <dt>Email</dt>
          <dd>{user.email}</dd>
          <dt>Perfil</dt>
          <dd>{user.is_public ? "Público" : "Privado"}</dd>
          <dt>Cuenta creada</dt>
          <dd className="mono">{formatDate(user.created_at)}</dd>
        </dl>
      )}
    </Window>
  );
}
