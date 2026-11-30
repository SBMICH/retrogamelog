import { API_URL } from "./client";
import { send } from "./auth";
import type { Setup } from "./devices";
import { idSegment } from "./ids";
import {
  authHeaders,
  withQuery,
  PAGE_SIZE,
  type GameListItem,
  type Page,
} from "./catalog";

export type GameStatus = "playing" | "backlog" | "completed" | "dropped";
export type LogKind = "started" | "completed" | "dropped" | "replayed" | "note";
export type SortName = "updated" | "title" | "rating" | "priority";

export interface UserGameItem {
  id: number;
  game: GameListItem;
  status: GameStatus;
  rating: number | null;
  priority: number | null;
  has_notes: boolean;
  created_at: string;
  updated_at: string;
}

export interface LogEntry {
  id: number;
  kind: LogKind;
  entry_date: string;
  note: string | null;
  created_at: string;
}

export interface LogEntryItem extends LogEntry {
  user_game_id: number;
  game: GameListItem;
}

export interface UserGameDetail extends UserGameItem {
  notes: string | null;
  log: LogEntry[];
  setups: Setup[];
}

export interface MyGamesQuery {
  status: GameStatus | "";
  platformId: string;
  sort: SortName;
  page: number;
}

export interface LogQuery {
  from: string;
  to: string;
  kind: LogKind | "";
  page: number;
}

export interface UserGameChanges {
  status?: GameStatus;
  status_date?: string;
  rating?: number | null;
  notes?: string | null;
  priority?: number | null;
}

function jsonRequest(token: string, method: string, body: unknown) {
  return {
    method,
    headers: { ...authHeaders(token), "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

export async function listMyGames(
  token: string,
  query: MyGamesQuery,
  signal?: AbortSignal,
): Promise<Page<UserGameItem>> {
  const response = await send(
    withQuery("/api/v1/me/games", {
      status: query.status,
      platform_id: query.platformId,
      sort: query.sort,
      page: query.page,
      size: PAGE_SIZE,
    }),
    { headers: authHeaders(token), signal },
  );
  return (await response.json()) as Page<UserGameItem>;
}

export async function addMyGame(
  token: string,
  data: { game_id: number; status: GameStatus; status_date?: string },
): Promise<UserGameDetail> {
  const response = await send(
    `${API_URL}/api/v1/me/games`,
    jsonRequest(token, "POST", data),
  );
  return (await response.json()) as UserGameDetail;
}

export async function getMyGame(
  token: string,
  id: number,
  signal?: AbortSignal,
): Promise<UserGameDetail> {
  const response = await send(`${API_URL}/api/v1/me/games/${idSegment(id)}`, {
    headers: authHeaders(token),
    signal,
  });
  return (await response.json()) as UserGameDetail;
}

export async function updateMyGame(
  token: string,
  id: number,
  changes: UserGameChanges,
): Promise<UserGameDetail> {
  const response = await send(
    `${API_URL}/api/v1/me/games/${idSegment(id)}`,
    jsonRequest(token, "PATCH", changes),
  );
  return (await response.json()) as UserGameDetail;
}

export async function deleteMyGame(token: string, id: number): Promise<void> {
  await send(`${API_URL}/api/v1/me/games/${idSegment(id)}`, {
    method: "DELETE",
    headers: authHeaders(token),
  });
}

export async function listMyLog(
  token: string,
  query: LogQuery,
  signal?: AbortSignal,
): Promise<Page<LogEntryItem>> {
  const response = await send(
    withQuery("/api/v1/me/log", {
      from: query.from,
      to: query.to,
      kind: query.kind,
      page: query.page,
      size: PAGE_SIZE,
    }),
    { headers: authHeaders(token), signal },
  );
  return (await response.json()) as Page<LogEntryItem>;
}

export async function addLogEntry(
  token: string,
  userGameId: number,
  data: { kind: LogKind; entry_date?: string; note?: string },
): Promise<LogEntryItem> {
  const response = await send(
    `${API_URL}/api/v1/me/games/${idSegment(userGameId)}/log`,
    jsonRequest(token, "POST", data),
  );
  return (await response.json()) as LogEntryItem;
}

export async function updateLogEntry(
  token: string,
  entryId: number,
  changes: { entry_date?: string; note?: string | null },
): Promise<LogEntryItem> {
  const response = await send(
    `${API_URL}/api/v1/me/log/${idSegment(entryId)}`,
    jsonRequest(token, "PATCH", changes),
  );
  return (await response.json()) as LogEntryItem;
}

export async function deleteLogEntry(token: string, entryId: number): Promise<void> {
  await send(`${API_URL}/api/v1/me/log/${idSegment(entryId)}`, {
    method: "DELETE",
    headers: authHeaders(token),
  });
}
