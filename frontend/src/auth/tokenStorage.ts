// El token vive solo en sessionStorage: se borra al cerrar la pestaña.
// Nunca en localStorage, cookies, la URL ni la consola.
const KEY = "rgl.token";

export function loadToken(): string | null {
  try {
    return window.sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function saveToken(token: string): void {
  try {
    window.sessionStorage.setItem(KEY, token);
  } catch {
    // Sin almacenamiento disponible la sesión dura solo mientras no se recargue.
  }
}

export function clearToken(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // Nada que borrar.
  }
}
