import type { Performance } from "../api/devices";
import type { GameStatus, LogKind } from "../api/tracker";

export const STATUS_LABELS: Record<GameStatus, string> = {
  playing: "Jugando",
  backlog: "Próximo",
  completed: "Terminado",
  dropped: "Abandonado",
};

export const STATUSES: GameStatus[] = ["playing", "backlog", "completed", "dropped"];

export const KIND_LABELS: Record<LogKind, string> = {
  started: "Empezado",
  completed: "Terminado",
  dropped: "Abandonado",
  replayed: "Rejugado",
  note: "Nota",
};

export const KINDS: LogKind[] = ["started", "completed", "dropped", "replayed", "note"];

export const PRIORITY_LABELS: Record<number, string> = {
  1: "Alta",
  2: "Media",
  3: "Baja",
};

/** Calificación de 1 a 10 (medias estrellas) como "4,5 de 5"; "Sin calificar" si no hay. */
export function ratingText(rating: number | null): string {
  if (rating === null) return "Sin calificar";
  return `${String(rating / 2).replace(".", ",")} de 5`;
}

/**
 * Calificación media (escala 1 a 10, un decimal) en estrellas exactas: `percent` es cuánto
 * rellenar de las cinco (7,3 es el 73 %) y `text` la cifra sobre 5 con un decimal y coma
 * ("3,7 de 5"). La mitad se redondea hacia arriba con enteros (7,5 es 3,8), sin `toFixed`.
 */
export function averageRatingView(average: number | null): { percent: number; text: string } {
  if (average === null) return { percent: 0, text: "Sin calificar" };
  const tenths = Math.round(average * 10); // 7,3 -> 73
  const halved = Math.floor((tenths + 1) / 2); // 73 / 2 = 36,5 -> 37 (décimas de estrella)
  return {
    percent: tenths,
    text: `${Math.floor(halved / 10)},${halved % 10} de 5`,
  };
}

/** Nombre del modelo tal como lo da la API: `name` ya incluye la marca ("Analogue Pocket"). */
export function modelName(model: { name: string }): string {
  return model.name;
}

/** Un dispositivo con su apodo si lo tiene: "Nintendo Game Boy Color · Mi portátil". */
export function deviceLabel(device: {
  nickname: string | null;
  device_model: { name: string };
}): string {
  const model = modelName(device.device_model);
  return device.nickname ? `${model} · ${device.nickname}` : model;
}

export const PERFORMANCES: Performance[] = ["perfect", "playable", "issues", "unplayable"];

export const PERFORMANCE_LABELS: Record<Performance, string> = {
  perfect: "Perfecto",
  playable: "Jugable",
  issues: "Con fallos",
  unplayable: "Injugable",
};

function parts(isoDate: string): [number, number, number] | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

/** "2026-11-28" como "28 nov 2026", sin pasar por zonas horarias. */
export function shortDate(isoDate: string): string {
  const p = parts(isoDate);
  if (!p) return isoDate;
  return new Date(p[0], p[1] - 1, p[2]).toLocaleDateString("es", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** "2026-11-28" como "28 nov" (para el margen del diario). */
export function dayMonth(isoDate: string): string {
  const p = parts(isoDate);
  if (!p) return isoDate;
  return new Date(p[0], p[1] - 1, p[2]).toLocaleDateString("es", {
    day: "numeric",
    month: "short",
  });
}

export function yearOf(isoDate: string): string {
  const p = parts(isoDate);
  return p ? String(p[0]) : "";
}

/** Texto para el año de un juego, o "Año desconocido" si no se sabe. */
export function yearText(year: number | null): string {
  return year === null ? "Año desconocido" : String(year);
}
