// Respuestas simuladas de dispositivos, configuraciones y estadísticas (H8, H9, H10).
// Siguen campo por campo los esquemas del backend: DeviceOut, SetupOut y Stats.
import { gameItem, PLATFORM } from "./api";

export const MODEL_GBC = { id: 1, brand: "Nintendo", name: "Nintendo Game Boy Color" };
export const MODEL_SWITCH = { id: 2, brand: "Nintendo", name: "Nintendo Switch" };
export const MODELS = [MODEL_GBC, MODEL_SWITCH];
export const EMULATORS = [
  { id: 1, name: "mGBA" },
  { id: 2, name: "RetroArch" },
];

/** DeviceOut. */
export function device(
  id: number,
  model = MODEL_GBC,
  nickname: string | null = null,
): Record<string, unknown> {
  return { id, device_model: model, nickname, created_at: "2026-11-01T10:00:00Z" };
}

/** SetupOut (con `device` y `emulator` anidados, como el backend). */
export function setup(
  id: number,
  extra: {
    device?: Record<string, unknown>;
    emulator?: { id: number; name: string } | null;
    performance?: string;
    comment?: string | null;
  } = {},
): Record<string, unknown> {
  const dev = extra.device ?? device(1, MODEL_GBC, "Mi portátil");
  const emulator = extra.emulator === undefined ? null : extra.emulator;
  return {
    id,
    device_id: dev.id,
    emulator_id: emulator ? emulator.id : null,
    device: { id: dev.id, nickname: dev.nickname, device_model: dev.device_model },
    emulator,
    performance: extra.performance ?? "playable",
    comment: extra.comment ?? null,
    created_at: "2026-11-02T10:00:00Z",
  };
}

/** Un juego terminado en un año (CompletedGame). */
export function completedGame(
  userGameId: number,
  title: string,
  times = 1,
  coverUrl: string | null = null,
): Record<string, unknown> {
  return {
    user_game_id: userGameId,
    game: gameItem(userGameId + 100, title),
    cover_url: coverUrl,
    times,
  };
}

/** Stats. Por defecto, un registro con juegos de una sola consola. */
export function stats(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    total: 6,
    by_status: { playing: 1, backlog: 2, completed: 2, dropped: 1 },
    by_platform: [{ platform: PLATFORM, count: 6 }],
    average_rating: 7.3,
    rated_count: 4,
    completed_by_year: [],
    ...extra,
  };
}

/** Stats de un usuario sin juegos (todo en cero). */
export function emptyStats(): Record<string, unknown> {
  return stats({
    total: 0,
    by_status: { playing: 0, backlog: 0, completed: 0, dropped: 0 },
    by_platform: [],
    average_rating: null,
    rated_count: 0,
  });
}
