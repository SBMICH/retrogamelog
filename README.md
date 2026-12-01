# RetroGameLog

RetroGameLog es un diario y catálogo de videojuegos retro, pensado como un Letterboxd para este hobby. Permite llevar el registro de lo que has jugado, lo que estás jugando y lo que quieres jugar después, con tu calificación, tus notas y el dispositivo y emulador en que corrió cada juego.

El proyecto nace de una dificultad real: entrar al mundo retro es abrumador, y encontrar buenos juegos toma mucho más tiempo del necesario. Tener un registro ordenado ayuda a mirar atrás, planear lo que viene y no perderse entre tantas posibilidades.

A futuro, la meta es construir una comunidad donde los jugadores compartan reseñas y listas, y donde quien empieza pueda descubrir juegos más rápido.

RetroGameLog no descarga, aloja ni enlaza ROMs.

**Demo en vivo: [retrogamelog-web.onrender.com](https://retrogamelog-web.onrender.com)** · puede tardar alrededor de un minuto en despertar si nadie la usó recientemente.

![Búsqueda de juegos](docs/img/busqueda.png)

| Ficha de un juego | Celular |
|---|---|
| ![Ficha de un juego](docs/img/ficha.png) | ![Búsqueda en el celular](docs/img/movil.png) |

En las capturas no aparecen carátulas ni iconos: pertenecen a sus dueños y el repositorio no los copia. En la demo se muestran enlazados desde RetroAchievements.

## Estado

Versión 0.1 publicada: cuenta, catálogo de juegos, registro personal, dispositivos y estadísticas, con una demo en línea. Siguiente: versión 0.2 (comunidad).

## Hoja de ruta

| Versión | Contenido |
|---|---|
| v0.1 | Cuenta, catálogo de juegos, registro personal, dispositivos y estadísticas |
| v0.2 | Comunidad: perfiles públicos, reseñas, listas, seguir a otros |
| v0.3 | Descubrimiento para quien empieza: listas curadas, juegos que corren bien en tu dispositivo |
| v0.4 | Sincronización con RetroAchievements |

Las historias de usuario están en [docs/historias-de-usuario.md](docs/historias-de-usuario.md).

## Desarrollo local

Requisitos: [Docker Desktop](https://www.docker.com/products/docker-desktop/) y Python 3.12.

1. Clona el repositorio y entra a la carpeta del proyecto.
2. Crea tu archivo de configuración a partir de la plantilla y cambia la contraseña:

   ```powershell
   Copy-Item .env.example .env
   ```

   En Linux o macOS: `cp .env.example .env`. El archivo `.env` está en `.gitignore` y nunca se sube al repositorio.

3. Levanta la base de datos PostgreSQL:

   ```
   docker compose up -d
   ```

4. Comprueba que esté lista (el estado debe ser `healthy`):

   ```
   docker compose ps
   ```

5. Para detenerla sin perder los datos, usa `docker compose down`. Para borrar también los datos, `docker compose down -v`.

### Backend

```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
```

Levantar la API. Necesita dos variables de entorno: `DATABASE_URL` (con los datos de tu `.env`) y `JWT_SECRET`, que firma los tokens de sesión. Desde `backend/`:

```powershell
$env:DATABASE_URL = "postgresql+psycopg://usuario:clave@localhost:5432/retrogamelog"
$env:JWT_SECRET = .\.venv\Scripts\python.exe -c "import secrets; print(secrets.token_urlsafe(48))"
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload
```

La documentación interactiva queda en http://127.0.0.1:8000/docs.

Los tests usan una base de datos desechable y borran sus tablas: no los apuntes a tu base de desarrollo. Cómo ejecutarlos y el resto de la configuración están en [backend/README.md](backend/README.md).

## Demo

Demo de la v0.1: https://retrogamelog-web.onrender.com

Está en el plan gratuito de Render: el servidor se duerme tras 15 minutos sin visitas y tarda alrededor de un minuto en despertar, así que la primera visita puede mostrar "API no disponible" un momento (recarga). La ficha de un juego trae solo título, consola e icono hasta que alguien con sesión la abre por primera vez; entonces se descargan su carátula, año, desarrollador y género.

Cómo se despliega en Render, cómo importar el catálogo y qué comprobar está en [docs/despliegue.md](docs/despliegue.md).

El catálogo de juegos (títulos, consolas e iconos) viene de [RetroAchievements](https://retroachievements.org). Las carátulas e iconos pertenecen a sus dueños: se enlazan desde su servidor, nunca se copian, y solo sirven para identificar cada juego.

## Stack

- Backend: FastAPI, SQLAlchemy, Alembic, PostgreSQL, autenticación con JWT
- Frontend: React, Vite y TypeScript
- Infraestructura: Docker Compose, GitHub Actions, SonarCloud
- Despliegue: Render (ver [docs/despliegue.md](docs/despliegue.md))
