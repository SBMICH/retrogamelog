import { useState, type FormEvent } from "react";
import { ApiError, login } from "../api/auth";
import { useAuth } from "../auth/AuthContext";
import { TextField } from "../components/TextField";
import { Window } from "../components/Window";
import { useMounted } from "../hooks/useMounted";

/**
 * Texto claro para el bloqueo. La API manda los segundos que faltan en Retry-After y la expone por
 * CORS, así que el navegador puede leerla. Si la cabecera falta o no es válida llega como null: en
 * ese caso solo se sabe el máximo del bloqueo, 15 minutos, y por eso se dice "hasta 15 minutos".
 */
export function lockoutMessage(retryAfter: number | null): string {
  const intro = "Demasiados intentos fallidos con este correo.";
  const outro = "Vuelve a intentarlo pasado ese tiempo.";
  if (retryAfter === null || retryAfter <= 0) {
    return `${intro} Por seguridad quedó bloqueado hasta 15 minutos. ${outro}`;
  }
  const minutes = Math.ceil(retryAfter / 60);
  const unit = minutes === 1 ? "minuto" : "minutos";
  return `${intro} Por seguridad quedó bloqueado durante ${minutes} ${unit}. ${outro}`;
}

interface Props {
  navigate: (to: string) => void;
}

export function LoginPage({ navigate }: Props) {
  const { signIn, notice, setNotice } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mounted = useMounted();

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    if (email.trim() === "" || password === "") {
      setError("Escribe tu email y tu contraseña.");
      return;
    }
    setBusy(true);
    try {
      const result = await login(email.trim(), password);
      // Si la persona ya salió de esta pantalla, la respuesta tardía no inicia sesión ni navega.
      if (!mounted.current) return;
      signIn(result.access_token);
      setNotice(null);
      navigate("/cuenta");
    } catch (caught) {
      if (!mounted.current) return;
      if (caught instanceof ApiError && caught.status === 401) {
        setError("Email o contraseña incorrectos.");
      } else if (caught instanceof ApiError && caught.status === 429) {
        setError(lockoutMessage(caught.retryAfter));
      } else if (caught instanceof ApiError && caught.status === 0) {
        setError(caught.message);
      } else {
        setError("No se pudo iniciar sesión. Inténtalo de nuevo.");
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <Window title="Iniciar sesión" titleId="login-title" level={1}>
      <form method="post" onSubmit={onSubmit} noValidate className="form">
        {notice && (
          <p role="status" className="form-notice">
            {notice}
          </p>
        )}
        {error && (
          <p role="alert" className="form-alert">
            {error}
          </p>
        )}
        <TextField
          id="email"
          label="Email"
          type="email"
          inputMode="email"
          autoComplete="email"
          value={email}
          onChange={setEmail}
        />
        <TextField
          id="password"
          label="Contraseña"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
        />
        <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy}>
          {busy ? "Entrando..." : "Iniciar sesión"}
        </button>
        <p className="form-switch">
          ¿No tienes cuenta? <a href="#/registro">Crea una</a>
        </p>
      </form>
    </Window>
  );
}
