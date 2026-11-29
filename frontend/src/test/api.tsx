import { StrictMode } from "react";
import { render } from "@testing-library/react";
import { vi } from "vitest";
import { App } from "../App";
import { AuthProvider } from "../auth/AuthContext";

export const TOKEN = "token-de-prueba-123";

export function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

export function noContent() {
  return new Response(null, { status: 204 });
}

export interface Call {
  method: string;
  path: string;
  params: URLSearchParams;
  body: Record<string, unknown> | null;
  auth: string | null;
}

type Handler = (call: Call) => Response | undefined | Promise<Response>;

/**
 * Simula la API: cada ruta es "MÉTODO /ruta". Una ruta sin simular responde 500 y se anota
 * en `unhandled`, para que un test no pase por casualidad.
 */
export function mockApi(routes: Record<string, Handler>) {
  const calls: Call[] = [];
  const unhandled: string[] = [];
  const fetchMock = vi.fn((input: string, init?: RequestInit) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    const call: Call = {
      method: init?.method ?? "GET",
      path: url.pathname,
      params: url.searchParams,
      body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
      auth: headers.get("Authorization"),
    };
    calls.push(call);
    const handler = routes[`${call.method} ${call.path}`];
    const response = handler?.(call);
    if (!response) {
      unhandled.push(`${call.method} ${call.path}`);
      return Promise.resolve(json(500, { detail: "sin simular" }));
    }
    return Promise.resolve(response);
  });
  vi.stubGlobal("fetch", fetchMock);
  return {
    calls,
    unhandled,
    count: (method: string, path: string) =>
      calls.filter((call) => call.method === method && call.path === path).length,
    last: (method: string, path: string) =>
      calls.filter((call) => call.method === method && call.path === path).at(-1),
  };
}

export function open(hash: string, options: { strict?: boolean } = {}) {
  window.location.hash = hash;
  const tree = (
    <AuthProvider>
      <App />
    </AuthProvider>
  );
  return render(options.strict ? <StrictMode>{tree}</StrictMode> : tree);
}

/** Una respuesta que se entrega cuando el test lo decide (para respuestas fuera de orden). */
export function deferred() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

export function signIn() {
  window.sessionStorage.setItem("rgl.token", TOKEN);
}

export function page<T>(items: T[], extra: { total?: number; page?: number; size?: number } = {}) {
  return {
    items,
    total: extra.total ?? items.length,
    page: extra.page ?? 1,
    size: extra.size ?? 20,
  };
}

export const PLATFORM = { id: 4, name: "Game Boy", short_name: "GB" };

export function gameItem(id: number, title: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    title,
    platform: PLATFORM,
    release_year: 1998,
    icon_url: `https://media.retroachievements.org/Images/00${id}.png`,
    ...extra,
  };
}

export function fullGame(id: number, extra: Record<string, unknown> = {}) {
  const game: Record<string, unknown> = {
    ...gameItem(id, "Pokémon Rojo"),
    developer: null,
    genres: [],
    cover_url: null,
    has_details: false,
    details_fetched_at: null,
    ...extra,
  };
  // Con detalles, la API siempre trae la fecha de la descarga.
  if (game.has_details && game.details_fetched_at === null) {
    game.details_fetched_at = "2026-11-10T12:00:00Z";
  }
  return game;
}

/** El 401 real del backend (app/api/deps.py). */
export function unauthorizedResponse() {
  return json(401, { detail: "No se pudo validar la autenticación." });
}

/** Un fallo de red: fetch rechaza la promesa. */
export function networkDown() {
  return Promise.reject(new TypeError("Failed to fetch"));
}

export function userGameItem(id: number, title: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    game: gameItem(id + 100, title),
    status: "playing",
    rating: null,
    priority: null,
    has_notes: false,
    created_at: "2026-11-01T10:00:00Z",
    updated_at: "2026-11-02T10:00:00Z",
    ...extra,
  };
}

export function logEntry(id: number, kind: string, date: string, note: string | null = null) {
  return { id, kind, entry_date: date, note, created_at: "2026-11-02T10:00:00Z" };
}

export function userGameDetail(id: number, extra: Record<string, unknown> = {}) {
  return {
    ...userGameItem(id, "Pokémon Rojo"),
    notes: null,
    log: [logEntry(1, "started", "2026-11-01")],
    setups: [],
    ...extra,
  };
}

export function silenceConsole() {
  return (["log", "info", "warn", "error", "debug"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => {}),
  );
}

/** Un 422 como el del backend: solo type, loc y msg. */
export function unprocessable(loc: (string | number)[], type: string, msg: string) {
  return json(422, { detail: [{ type, loc, msg }] });
}
