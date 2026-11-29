import { API_URL } from "./client";

/** Un problema de validación asociado (si se sabe) a un campo del formulario. */
export interface FieldIssue {
  field: string | null;
  message: string;
}

/** Error de la API (o de red, con status 0). Nunca guarda contraseñas ni tokens. */
export class ApiError extends Error {
  readonly status: number;
  readonly issues: FieldIssue[];
  /** Segundos que indica la cabecera Retry-After (429), o null si no vino. */
  readonly retryAfter: number | null;

  constructor(
    status: number,
    message: string,
    issues: FieldIssue[] = [],
    retryAfter: number | null = null,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.issues = issues;
    this.retryAfter = retryAfter;
  }
}

export interface User {
  id: number;
  email: string;
  username: string;
  is_public: boolean;
  created_at: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
}

// El backend (app/api/errors.py) devuelve en cada error solo `type`, `loc` y `msg`: sin `ctx`
// ni `input`. Los límites se leen del texto de Pydantic ("... at least 3 characters").
interface PydanticIssue {
  type?: string;
  loc?: unknown[];
  msg?: string;
}

function limitFrom(msg: string | undefined, word: "least" | "most"): string | null {
  const match = new RegExp(`at ${word} (\\d+)`).exec(msg ?? "");
  return match ? match[1] : null;
}

/** Traduce un error de validación de FastAPI sin repetir nunca el valor escrito. */
function translateIssue(issue: PydanticIssue): FieldIssue {
  const loc = Array.isArray(issue.loc) ? issue.loc : [];
  const last = loc[loc.length - 1];
  // Un error de todo el cuerpo (loc ["body"]) no es de ningún campo.
  const field =
    loc.length > 1 && loc[0] === "body" && typeof last === "string" ? last : null;
  let message: string;
  switch (issue.type) {
    case "missing":
      message = "Este campo es obligatorio.";
      break;
    case "string_too_short": {
      const min = limitFrom(issue.msg, "least");
      message = min ? `Debe tener al menos ${min} caracteres.` : "Es demasiado corto.";
      break;
    }
    case "string_too_long": {
      const max = limitFrom(issue.msg, "most");
      message = max
        ? `No puede tener más de ${max} caracteres.`
        : "Es demasiado largo.";
      break;
    }
    case "string_pattern_mismatch":
      message =
        field === "username"
          ? "Solo puede llevar letras, números, guion y guion bajo."
          : "El formato no es válido.";
      break;
    case "value_error":
      message = (issue.msg ?? "El valor no es válido.").replace(
        /^Value error, /,
        "",
      );
      break;
    default:
      message = "El valor no es válido.";
  }
  return { field, message };
}

async function toApiError(response: Response): Promise<ApiError> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  const detail =
    body && typeof body === "object" ? (body as { detail?: unknown }).detail : null;
  let message = `La API respondió con el código ${response.status}.`;
  let issues: FieldIssue[] = [];
  if (typeof detail === "string") {
    message = detail;
    issues = [{ field: null, message: detail }];
  } else if (Array.isArray(detail)) {
    issues = detail.map((item) => translateIssue(item as PydanticIssue));
    message = "Hay datos que corregir.";
  }
  const header = response.headers?.get("Retry-After") ?? null;
  const seconds = header === null ? Number.NaN : Number(header);
  return new ApiError(
    response.status,
    message,
    issues,
    Number.isFinite(seconds) ? seconds : null,
  );
}

export async function send(url: string, init: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new ApiError(
      0,
      "No se pudo contactar con el servidor. Comprueba tu conexión e inténtalo de nuevo.",
    );
  }
  if (!response.ok) throw await toApiError(response);
  return response;
}

export async function register(data: {
  email: string;
  username: string;
  password: string;
}): Promise<User> {
  const response = await send(`${API_URL}/api/v1/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return (await response.json()) as User;
}

/** Formulario OAuth2 password: el campo `username` lleva el email. */
export async function login(
  email: string,
  password: string,
): Promise<TokenResponse> {
  const body = new URLSearchParams({ username: email, password });
  const response = await send(`${API_URL}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  return (await response.json()) as TokenResponse;
}

export async function getMe(token: string, signal?: AbortSignal): Promise<User> {
  const response = await send(`${API_URL}/api/v1/me`, {
    headers: { Authorization: `Bearer ${token}` },
    signal,
  });
  return (await response.json()) as User;
}
