# RetroGameLog - Frontend

Aplicación React (TypeScript) creada con Vite. Pantallas actuales: inicio (estado de la API con `GET /health`), registro, inicio de sesión, Mi cuenta (`GET /api/v1/me`, protegida), buscar juegos, ficha del juego, Mi registro (con el detalle de cada juego y su historial) y Mi historial.

- **Sesión:** el token vive solo en `sessionStorage` y se borra al cerrar sesión, al cerrar la pestaña o si la API responde 401. Nunca va en la dirección, en cookies, en `localStorage` ni en la consola.
- **Tema:** verde, en claro y oscuro (`docs/diseno-visual.md`). Sigue la preferencia del sistema; el interruptor "Modo oscuro" guarda la elección en `localStorage` (clave `rgl.theme`; no es un dato sensible).
- **Letras:** paquetes de Fontsource (`@fontsource/krona-one`, `literata`, `ibm-plex-mono`), servidas desde el propio sitio. Caveat (notas personales del diario y del registro) aún no está instalada: `styles.css` usa `Caveat` si existe y, si no, una letra manuscrita del sistema. Falta añadir `@fontsource/caveat` con versión fija (propuesto en el issue #52).
- **Cabecera y sesión:** la cabecera muestra "Mi cuenta / Cerrar sesión" mientras haya un token guardado, aunque ya haya caducado, hasta que se visita `#/cuenta` y la API responde 401 (comportamiento aceptado en la v0.1).
- **Retry-After:** el backend la expone por CORS (`expose_headers=["Retry-After"]`, issue #48), así que el aviso del 429 muestra los minutos exactos que faltan. "Bloqueado hasta 15 minutos" queda solo como respaldo cuando la cabecera no llega.
- **Rutas:** enrutado mínimo por `#`, sin dependencias: `#/entrar`, `#/registro`, `#/cuenta`, `#/juegos` (buscar), `#/juegos/{id}` (ficha), `#/mi-registro`, `#/mi-registro/{id}` y `#/historial`. Los ids van en la dirección; las notas, el token y los filtros nunca.
- **Pantallas protegidas:** Mi registro, su detalle e Historial llevan a iniciar sesión sin sesión o ante un 401 (como Mi cuenta). La búsqueda y la ficha son públicas; la ficha pide `POST .../details` una sola vez si hay sesión y faltan detalles.
- **Notas privadas:** solo viven en memoria mientras se muestran; no se escriben en la dirección, la consola ni `localStorage`/`sessionStorage`.
- **CI:** `.github/workflows/frontend-ci.yml` ejecuta `npm ci --ignore-scripts` (ningún paquete ejecuta scripts al instalarse), `npm test` y `npm run build` en cada PR.

## Requisitos

- Node.js 22 o superior y npm.
- El backend en marcha (por defecto en `http://127.0.0.1:8000`) para ver el estado "API conectada".

## Instalación

```powershell
cd frontend
npm install
Copy-Item .env.example .env
```

El archivo `.env` está ignorado por Git. Variable disponible:

| Variable       | Por defecto             | Descripción        |
| -------------- | ----------------------- | ------------------ |
| `VITE_API_URL` | `http://127.0.0.1:8000` | URL base de la API |

## Ejecutar en desarrollo

```powershell
npm run dev
```

Abre la URL que muestra Vite (normalmente http://localhost:5173).

Nota: el navegador solo podrá leer la respuesta de la API si el backend permite CORS desde el origen del frontend. Si ves "API no disponible" con el backend en marcha, revisa la configuración de CORS del backend.

## Pruebas

```powershell
npm test
```

Los tests usan Vitest y Testing Library y simulan `fetch`, por lo que no necesitan el backend.

## Construir para producción

```powershell
npm run build
```

Comprueba los tipos y genera los archivos en `dist/`. Se puede previsualizar con `npm run preview`.

## Estructura

```
src/
  api/          cliente de la API (client.ts, auth.ts, catalog.ts, tracker.ts)
  auth/         sesión y almacenamiento del token
  components/   piezas reutilizables (Window, Switch, TextField, Field, GameArt, Stars, Pager, ConfirmAction, ApiStatus)
  lib/          formatos y textos (estados, tipos, calificación, fechas) y manejo de errores 422
  pages/        pantallas (inicio, registro, inicio de sesión, Mi cuenta, búsqueda, ficha, Mi registro, detalle, historial)
  router/       enrutado mínimo por "#"
  theme/        tema claro/oscuro
  test/         configuración de tests
```

Las dependencias están fijadas a versiones exactas (`.npmrc` con `save-exact=true`).
