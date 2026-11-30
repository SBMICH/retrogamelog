import { API_URL } from "./client";
import { send } from "./auth";
import { idSegment } from "./ids";

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  size: number;
}

export interface Platform {
  id: number;
  name: string;
  short_name: string | null;
  manufacturer: string | null;
}

export interface PlatformRef {
  id: number;
  name: string;
  short_name: string | null;
}

export interface Genre {
  id: number;
  name: string;
}

export interface GameListItem {
  id: number;
  title: string;
  platform: PlatformRef;
  release_year: number | null;
  icon_url: string | null;
}

export interface Game {
  id: number;
  title: string;
  platform: PlatformRef;
  release_year: number | null;
  developer: string | null;
  genres: Genre[];
  icon_url: string | null;
  cover_url: string | null;
  has_details: boolean;
  details_fetched_at: string | null;
}

export interface GameFilters {
  q: string;
  platformId: string;
  genreId: string;
  year: string;
}

export const PAGE_SIZE = 20;

/** Arma una dirección con parámetros; omite los vacíos. */
export function withQuery(
  path: string,
  params: Record<string, string | number>,
): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== "") query.set(key, String(value));
  }
  const text = query.toString();
  return `${API_URL}${path}${text ? `?${text}` : ""}`;
}

export function authHeaders(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

export async function searchGames(
  filters: GameFilters,
  page: number,
  signal?: AbortSignal,
): Promise<Page<GameListItem>> {
  const response = await send(
    withQuery("/api/v1/games", {
      q: filters.q.trim(),
      platform_id: filters.platformId,
      genre_id: filters.genreId,
      year: filters.year.trim(),
      page,
      size: PAGE_SIZE,
    }),
    { signal },
  );
  return (await response.json()) as Page<GameListItem>;
}

/** Pide todas las páginas de un listado (hasta 20 de 100). Con `token`, es un listado de /me. */
export async function listAll<T>(
  path: string,
  signal?: AbortSignal,
  token?: string,
): Promise<T[]> {
  const items: T[] = [];
  const headers = token ? authHeaders(token) : undefined;
  for (let page = 1; page <= 20; page += 1) {
    const response = await send(withQuery(path, { page, size: 100 }), { headers, signal });
    const body = (await response.json()) as Page<T>;
    items.push(...body.items);
    if (items.length >= body.total || body.items.length === 0) break;
  }
  return items;
}

export function listPlatforms(signal?: AbortSignal): Promise<Platform[]> {
  return listAll<Platform>("/api/v1/platforms", signal);
}

export function listGenres(signal?: AbortSignal): Promise<Genre[]> {
  return listAll<Genre>("/api/v1/genres", signal);
}

export async function getGame(id: number, signal?: AbortSignal): Promise<Game> {
  const response = await send(`${API_URL}/api/v1/games/${idSegment(id)}`, { signal });
  return (await response.json()) as Game;
}

/** Pide a la API que descargue los detalles del juego (POST con sesión). */
export async function fetchGameDetails(token: string, id: number): Promise<Game> {
  const response = await send(`${API_URL}/api/v1/games/${idSegment(id)}/details`, {
    method: "POST",
    headers: authHeaders(token),
  });
  return (await response.json()) as Game;
}
