# RetroGameLog - Frontend

Aplicación React (TypeScript) creada con Vite. Pantallas actuales: inicio (estado de la API con `GET /health`), registro, inicio de sesión, Mi cuenta (`GET /api/v1/me`, protegida), buscar juegos, ficha del juego, Mi registro (con el detalle de cada juego, su historial y "Cómo corrió"), Mi historial, Mis dispositivos, Mis estadísticas y la sugerencia de qué jugar.

- **Sesión:** el token vive solo en `sessionStorage` y se borra al cerrar sesión, al cerrar la pestaña o si la API responde 401. Nunca va en la dirección, en cookies, en `localStorage` ni en la consola.
- **Tema:** verde, en claro y oscuro (`docs/diseno-visual.md`). Sigue la preferencia del sistema; el interruptor "Modo oscuro" guarda la elección en `localStorage` (clave `rgl.theme`; no es un dato sensible).
- **Letras:** paquetes de Fontsource (`@fontsource/krona-one`, `literata`, `ibm-plex-mono` y `patrick-hand`), servidas desde el propio sitio. Patrick Hand solo se usa en las notas personales del diario y del registro.
- **Cabecera y sesión:** la cabecera muestra "Cerrar sesión" (y los iconos de las pantallas con sesión, incluida Cuenta) mientras haya un token guardado, aunque ya haya caducado, hasta que una pantalla protegida recibe un 401 (comportamiento aceptado en la v0.1).
- **Retry-After:** el backend la expone por CORS (`expose_headers=["Retry-After"]`, issue #48), así que el aviso del 429 muestra los minutos exactos que faltan. "Bloqueado hasta 15 minutos" queda solo como respaldo cuando la cabecera no llega.
- **Rutas:** enrutado mínimo por `#`, sin dependencias: `#/entrar`, `#/registro`, `#/cuenta`, `#/juegos` (buscar), `#/juegos/{id}` (ficha), `#/mi-registro`, `#/mi-registro/{id}`, `#/historial`, `#/dispositivos`, `#/estadisticas` y `#/sugerencia`. Los ids van en la dirección; las notas, el token y los filtros nunca.
- **Navegación:** columnas de iconos a los lados del contenido (izquierda: Inicio, Buscar, Mi registro, Diario; derecha: Dispositivos, Números, Sugerencia, Cuenta); en el móvil, una fila encima. Sin sesión solo se ven Inicio y Buscar. La barra superior lleva el logo, el modo oscuro y Entrar / Cerrar sesión.
- **Calificación media:** las estadísticas dibujan la media (escala 1 a 10) con las cinco estrellas rellenas en proporción y la cifra sobre 5 con un decimal y coma ("3,7 de 5").
- **Pantallas protegidas:** Mi registro, su detalle, Historial, Dispositivos, Estadísticas y Sugerencia llevan a iniciar sesión sin sesión o ante un 401 (como Mi cuenta). La búsqueda y la ficha son públicas; la ficha pide `POST .../details` una sola vez si hay sesión y faltan detalles.
- **Notas privadas:** solo viven en memoria mientras se muestran; no se escriben en la dirección, la consola ni `localStorage`/`sessionStorage`.
- **CI:** `.github/workflows/frontend-ci.yml` ejecuta `npm ci --ignore-scripts` (ningún paquete ejecuta scripts al instalarse), `npm test` y `npm run build` en cada PR, y un job aparte con `npm run lint`.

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

## Linter

```powershell
npm run lint
```

ESLint con la configuración plana de `eslint.config.js`: las reglas recomendadas de ESLint, typescript-eslint y eslint-plugin-react-hooks. Está desactivada una regla nueva de este último, `react-hooks/set-state-in-effect`, porque obligaría a reescribir la forma de cargar datos de casi todas las pantallas. Otra, `react-hooks/refs`, se desactiva solo en la línea de `GamePage.tsx` que escribe una referencia al renderizar a propósito. El CI lo ejecuta en un job aparte (`Frontend CI`, "Linter del frontend").

`typescript` está declarado como alias de `@typescript/typescript6` (la API de TypeScript 6.0, que typescript-eslint necesita) y TypeScript 7 como `typescript7` (`npm run build` ejecuta su `tsc` directamente, porque el `tsc` de `node_modules/.bin` es el de TypeScript 6). Es la forma que recomienda el anuncio de TypeScript 7.0 mientras typescript-eslint no admita TypeScript 7. Cuando lo admita (7.1 o posterior), se puede volver a un único paquete `typescript`.

## Construir para producción

```powershell
npm run build
```

Comprueba los tipos y genera los archivos en `dist/`. Se puede previsualizar con `npm run preview`.

### En producción (Render)

`VITE_API_URL` se lee **al construir**, no al ejecutar: queda escrita en los archivos de `dist/`. Para la demo, el sitio estático `retrogamelog-web` la recibe de Render (`sync: false` en `render.yaml`, la pone el dueño con la URL pública de la API, por ejemplo `https://retrogamelog-api.onrender.com`, sin barra final). Cambiarla en Render solo surte efecto con un build nuevo ("Save, rebuild, and deploy"). Si no se define, el build usa `http://127.0.0.1:8000`, que en producción no funciona. Para comprobarlo en local:

```powershell
$env:VITE_API_URL = "https://ejemplo.onrender.com"
npm run build
Remove-Item Env:VITE_API_URL
```

En `dist/` debe aparecer esa URL y no `127.0.0.1:8000`. El enrutado es por `#`, así que el sitio estático no necesita reglas de reescritura. Los pasos completos están en [`../docs/despliegue.md`](../docs/despliegue.md).

### Pie del sitio

Todas las pantallas llevan un pie (`<footer>` en `src/App.tsx`, estilo `.site-footer`) con la fuente de los datos ("Datos e imágenes de juegos: RetroAchievements", enlazado a https://retroachievements.org), el aviso de que las carátulas e iconos pertenecen a sus dueños y el enlace "Pedir la retirada de una imagen", que lleva a los issues del repositorio. Los enlaces externos se abren en la misma pestaña y llevan `rel="noopener noreferrer"`. Sus tests están en `src/pie.test.tsx`.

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
