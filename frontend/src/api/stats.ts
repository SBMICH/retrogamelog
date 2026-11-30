import { send } from "./auth";
import { API_URL } from "./client";
import { authHeaders, withQuery, type GameListItem, type PlatformRef } from "./catalog";
import { idSegment } from "./ids";
import type { UserGameItem } from "./tracker";

export interface StatusCounts {
  playing: number;
  backlog: number;
  completed: number;
  dropped: number;
}

export interface PlatformCount {
  platform: PlatformRef;
  count: number;
}

export interface CompletedGame {
  user_game_id: number;
  game: GameListItem;
  cover_url: string | null;
  times: number;
}

export interface CompletedYear {
  year: number;
  total: number;
  games: CompletedGame[];
}

export interface Stats {
  total: number;
  by_status: StatusCounts;
  by_platform: PlatformCount[];
  /** Escala de la base (1 a 10), un decimal; null si ningún juego tiene calificación. */
  average_rating: number | null;
  rated_count: number;
  completed_by_year: CompletedYear[];
}

export async function getStats(token: string, signal?: AbortSignal): Promise<Stats> {
  const response = await send(`${API_URL}/api/v1/me/stats`, {
    headers: authHeaders(token),
    signal,
  });
  return (await response.json()) as Stats;
}

/** Un juego de mi Próximo al azar; con `platformId`, solo de esa consola. 404 si no hay. */
export async function getSuggestion(
  token: string,
  platformId: number | null,
  signal?: AbortSignal,
): Promise<UserGameItem> {
  const response = await send(
    withQuery("/api/v1/me/suggestion", {
      platform_id: platformId === null ? "" : idSegment(platformId),
    }),
    { headers: authHeaders(token), signal },
  );
  return (await response.json()) as UserGameItem;
}
