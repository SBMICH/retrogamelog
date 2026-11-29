import { ApiError } from "../api/auth";

/** Mensajes de los 422 que son de un campo concreto del cuerpo. */
export function fieldMessages(error: unknown, ...fields: string[]): string[] {
  if (!(error instanceof ApiError)) return [];
  return error.issues
    .filter((issue) => issue.field !== null && fields.includes(issue.field))
    .map((issue) => issue.message);
}

/** Mensaje general: de red, o un 422 que no es de ningún campo de los mostrados. */
export function generalMessage(error: unknown, ...shownFields: string[]): string | null {
  if (!(error instanceof ApiError)) return "Ocurrió un error inesperado.";
  if (error.status === 0) return error.message;
  if (error.status === 422) {
    const other = error.issues.filter(
      (issue) => issue.field === null || !shownFields.includes(issue.field),
    );
    return other.length > 0
      ? other.map((issue) => issue.message).join(" ")
      : null;
  }
  if (error.status >= 500) return "El servidor no pudo completar la acción. Inténtalo más tarde.";
  return error.message;
}
