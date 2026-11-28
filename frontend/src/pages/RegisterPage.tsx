import { useState, type FormEvent } from "react";
import { ApiError, register, type FieldIssue } from "../api/auth";
import { useAuth } from "../auth/AuthContext";
import { TextField } from "../components/TextField";
import { Window } from "../components/Window";
import { useMounted } from "../hooks/useMounted";

const FIELDS = ["email", "username", "password"] as const;
type FieldName = (typeof FIELDS)[number];

function isField(name: string | null): name is FieldName {
  return FIELDS.includes(name as FieldName);
}

/** El 409 trae un texto sin campo: se asigna al campo del que habla. */
function assignConflict(message: string): FieldIssue {
  if (/usuario/i.test(message)) return { field: "username", message };
  if (/email|correo/i.test(message)) return { field: "email", message };
  return { field: null, message };
}

interface Props {
  navigate: (to: string) => void;
}

export function RegisterPage({ navigate }: Props) {
  const { setNotice } = useAuth();
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [issues, setIssues] = useState<FieldIssue[]>([]);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mounted = useMounted();

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setIssues([]);
    setGeneralError(null);
    setBusy(true);
    try {
      await register({ email, username, password });
      // Respuesta tardía con la pantalla ya cerrada: no navega.
      if (!mounted.current) return;
      setNotice("Cuenta creada. Ya puedes iniciar sesión.");
      navigate("/entrar");
    } catch (error) {
      if (!mounted.current) return;
      if (error instanceof ApiError && error.status === 409) {
        setIssues(error.issues.map((issue) => assignConflict(issue.message)));
      } else if (error instanceof ApiError && error.status === 422) {
        setIssues(error.issues);
      } else if (error instanceof ApiError && error.status === 0) {
        setGeneralError(error.message);
      } else {
        setGeneralError("No se pudo crear la cuenta. Inténtalo de nuevo.");
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  const forField = (name: FieldName) =>
    issues.filter((issue) => issue.field === name).map((i) => i.message);
  const loose = issues.filter((issue) => !isField(issue.field));
  const summary = [
    ...(generalError ? [generalError] : []),
    ...loose.map((issue) => issue.message),
  ];

  return (
    <Window title="Crear cuenta" titleId="register-title" level={1}>
      <form method="post" onSubmit={onSubmit} noValidate className="form">
        {(issues.length > 0 || generalError) && (
          <div role="alert" className="form-alert">
            {issues.length > loose.length && <p>Revisa los campos marcados.</p>}
            {summary.map((text, index) => (
              <p key={`${index}-${text}`}>{text}</p>
            ))}
          </div>
        )}
        <TextField
          id="email"
          label="Email"
          type="email"
          inputMode="email"
          autoComplete="email"
          value={email}
          onChange={setEmail}
          errors={forField("email")}
        />
        <TextField
          id="username"
          label="Nombre de usuario"
          autoComplete="username"
          value={username}
          onChange={setUsername}
          hint="De 3 a 30 caracteres: letras, números, guion y guion bajo."
          errors={forField("username")}
        />
        <TextField
          id="password"
          label="Contraseña"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={setPassword}
          hint="De 8 a 128 caracteres, con letra y número. No puede ser común ni contener tu usuario o tu correo."
          errors={forField("password")}
        />
        <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy}>
          {busy ? "Creando..." : "Crear cuenta"}
        </button>
        <p className="form-switch">
          ¿Ya tienes cuenta? <a href="#/entrar">Inicia sesión</a>
        </p>
      </form>
    </Window>
  );
}
