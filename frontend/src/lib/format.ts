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
