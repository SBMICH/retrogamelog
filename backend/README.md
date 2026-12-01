# Backend

API de RetroGameLog (FastAPI + SQLAlchemy 2 + PostgreSQL). El diseño de la base de datos está en `../docs/diseno-bd.md`.

## Preparación

```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --require-hashes --only-binary :all: -r requirements-dev.txt
```

Los archivos `requirements.txt` (la API) y `requirements-dev.txt` (API, tests y ruff) llevan la versión exacta y los hashes de cada paquete, y `--require-hashes` hace que pip rechace cualquier paquete que no coincida. Sirven igual en Windows y en Linux (el CI y Render). En producción se instala solo `requirements.txt`.

### Regenerar los archivos con hashes

Las dependencias directas, con su versión exacta, están en `requirements.in` y `requirements-dev.in`. Los `.txt` se generan con `pip-tools` (`pip-tools==7.7.0`, proyecto oficial de PyPA), que **no** forma parte de ningún `requirements*.txt` ni se instala en el CI ni en la API. `pip-compile` resuelve para el sistema donde se ejecuta, así que se ejecuta siempre en Linux, por ejemplo con Docker, desde `backend/`:

```powershell
docker run --rm -v "${PWD}:/work" -w /work python:3.12 sh -c "pip install -q pip-tools==7.7.0 && pip-compile --generate-hashes --strip-extras --quiet requirements.in && pip-compile --generate-hashes --strip-extras --quiet requirements-dev.in"
```

Para actualizar un paquete, cambia su versión en el `.in` y repite el comando. Tres paquetes están fijados a mano porque `pip-compile` descarta sus marcadores de sistema: `uvloop` (solo fuera de Windows, con su marcador) y `tzdata` (lo usa psycopg solo en Windows) en `requirements.in`, y `colorama` (lo usa pytest solo en Windows) en `requirements-dev.in`. En Linux `tzdata` y `colorama` son paquetes puros de Python que no hacen nada. Tras regenerar, comprueba la instalación con `--require-hashes` en un entorno limpio de Windows y en un contenedor `python:3.12`.

### Linter (ruff)

```powershell
.\.venv\Scripts\python.exe -m ruff check .
```

Usa las reglas por defecto de ruff (configuradas en `pyproject.toml`). El CI lo ejecuta en un job aparte (`Backend CI`, "Linter del backend").

## Configuración

Todo se lee de variables de entorno:

| Variable | Obligatoria | Ejemplo |
|---|---|---|
| `DATABASE_URL` | Sí | `postgresql+psycopg://usuario:clave@localhost:5432/retrogamelog` (ver abajo) |
| `JWT_SECRET` | Sí, para la API | cadena aleatoria de 32 caracteres o más (ver abajo) |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | No | `60` (por defecto) |
| `CORS_ORIGINS` | No | `https://retrogamelog.example,https://www.retrogamelog.example` |
| `RETROACHIEVEMENTS_API_KEY` | Solo para importar el catálogo | (tu clave de la API web; es un secreto) |

`DATABASE_URL` admite también `postgresql://` y `postgres://`, que son los esquemas con los que Render (y otros proveedores) entregan la URL. SQLAlchemy los asociaría a psycopg2, que no está instalado, así que `get_settings()` (`app/core/config.py`) los cambia por `postgresql+psycopg://` y deja intacto el resto de la URL, incluidos parámetros como `?sslmode=require`. Alembic, la sesión de la API y el importador leen la URL con `get_settings()`, así que los tres lo aprovechan. La URL no se imprime en ningún mensaje de error ni en el `repr` de la configuración.

`CORS_ORIGINS` es la lista (separada por comas) de orígenes del frontend a los que el navegador deja llamar a la API. Si no se define, se usan los de desarrollo local (`http://localhost:5173` y `http://127.0.0.1:5173`). No se admite `*`, y cada origen debe empezar por `http://` o `https://`. En producción hay que definirla con la URL real del frontend.

`JWT_SECRET` firma los tokens de sesión. No tiene valor por defecto: si falta o tiene menos de 32 caracteres, la API no arranca. Genera uno con:

```powershell
.\.venv\Scripts\python.exe -c "import secrets; print(secrets.token_urlsafe(48))"
```

Usa un secreto distinto en cada entorno y no lo guardes en el repositorio. Cambiarlo invalida todos los tokens emitidos. Las migraciones no lo necesitan.

`ACCESS_TOKEN_EXPIRE_MINUTES` es la duración de cada token: un entero entre 1 y 10080 (una semana).

La aplicación no lee archivos `.env`: las variables tienen que estar en el entorno del proceso.

## Arrancar la API en local

Primero levanta la base de datos de desarrollo desde la raíz del repositorio (ver el `README.md` principal): `docker compose up -d`. Luego, desde `backend/` y con el usuario, la contraseña y la base de tu archivo `.env`:

```powershell
$env:DATABASE_URL = "postgresql+psycopg://usuario:clave@localhost:5432/retrogamelog"
$env:JWT_SECRET = .\.venv\Scripts\python.exe -c "import secrets; print(secrets.token_urlsafe(48))"
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload
```

Con este método el secreto dura lo que la ventana de PowerShell: al abrir otra se genera uno nuevo y hay que iniciar sesión otra vez.

La documentación interactiva queda en `http://127.0.0.1:8000/docs`.

## Arranque en producción (Render)

Render ejecuta `sh start.sh` desde `backend/` (`startCommand` de `render.yaml`) tras instalar con `pip install --require-hashes --only-binary :all: -r requirements.txt`. El plan gratuito no tiene `preDeployCommand` ni Shell, así que el script hace todo, con `set -eu` (si un paso falla, la API no arranca):

1. `python -m alembic upgrade head`: migraciones.
2. `python -m app.seeds`: catálogos de dispositivos y emuladores. No carga juegos de ejemplo ni el usuario de desarrollo, ni llama a RetroAchievements: el catálogo real se importa a mano (ver "Importar el catálogo").
3. `exec python -m uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-10000}" --no-access-log --proxy-headers --forwarded-allow-ips "10.0.0.0/8,172.16.0.0/12,192.168.0.0/16"`.

Los pasos 1 y 2 se pueden repetir sin riesgo: cada arranque los vuelve a ejecutar. Variables necesarias: `DATABASE_URL`, `JWT_SECRET` y `CORS_ORIGINS`; opcional `RETROACHIEVEMENTS_API_KEY`. Mediciones con 512 MB y 0,1 CPU: la API tarda unos 28 s en responder `/health` desde el arranque del contenedor (migraciones y catálogos incluidos, con la base ya creada). Más en `../docs/despliegue.md`.

## Autenticación

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/api/v1/auth/register` | JSON con `email`, `username` y `password`. 201, 409 (duplicado) o 422 |
| POST | `/api/v1/auth/login` | Formulario OAuth2; `username` lleva el email. 200 con `access_token`, 401 o 429 |
| GET | `/api/v1/me` | Datos propios. Requiere `Authorization: Bearer <token>` |

Para probar en `/docs`: registra una cuenta, pulsa **Authorize**, escribe el email en `username` y la contraseña (deja `client_id` y `client_secret` vacíos) y llama a `GET /api/v1/me`.

Cómo funciona:

- `username`: de 3 a 30 caracteres entre letras sin acentos, números, `_` y `-`. El email se guarda en minúsculas.
- Contraseña (solo al registrarse): de 8 a 128 caracteres, con al menos una letra y un número, que no esté en la lista de contraseñas comunes (`app/core/common_passwords.txt`) y que no contenga el nombre de usuario ni la parte del correo anterior a la arroba.
- Límite de intentos: tras 5 inicios de sesión fallidos con un mismo correo, ese correo queda bloqueado 15 minutos y la API responde 429 con la cabecera `Retry-After`, aunque la contraseña sea correcta. Se aplica igual a correos sin cuenta. Un inicio correcto reinicia el contador, y los fallos de hace más de 15 minutos no se acumulan. El estado vive en la tabla `login_attempts`.
- Límite por IP: cada IP puede hacer como mucho 20 inicios de sesión (correctos o no) cada 15 minutos (`MAX_LOGINS_PER_IP` e `IP_WINDOW_MINUTES` en `app/core/config.py`). El 21 y los siguientes responden 429 con `Retry-After` (lo que falta hasta que termine la ventana), sin comprobar la contraseña ni contar para el límite del correo. Se comprueba antes que el del correo, se anota antes de mirar la contraseña (una sola sentencia con bloqueo de fila, como el del correo) y un inicio correcto no lo reinicia. El estado vive en la tabla `login_ip_attempts`, y la aplicación no escribe la IP en sus registros ni en respuestas. Ojo: el registro de accesos de Uvicorn (activo por defecto) sí incluye `IP:puerto` en cada petición. **Requisito del despliegue (ola B):** arrancar con `--no-access-log` (o un `--log-config` sin `client_addr`).
- **De dónde sale la IP.** Solo de `request.client.host`; la API nunca lee `X-Forwarded-For` por su cuenta, porque cualquiera puede mandarla y evitaría el límite. Uvicorn (0.54) ya tiene `--proxy-headers` activo por defecto, pero solo hace caso a `X-Forwarded-For` si la conexión viene de una IP de `--forwarded-allow-ips` (o la variable `FORWARDED_ALLOW_IPS`), que por defecto es `127.0.0.1,::1`. Detrás de un proxy (Render), `client.host` es la IP del proxy y todos los usuarios compartirían un único límite, salvo que se indique la IP del proxy en `--forwarded-allow-ips`. **Valor en producción:** `10.0.0.0/8,172.16.0.0/12,192.168.0.0/16` (las redes privadas por las que llega el proxy), en `start.sh` y en la variable `FORWARDED_ALLOW_IPS` de `render.yaml`; nunca `*`. Se comprobó en el código de Uvicorn 0.54 (`uvicorn/middleware/proxy_headers.py`): admite rangos CIDR, y con una lista de redes recorre `X-Forwarded-For` de derecha a izquierda y devuelve la primera IP que no es de confianza, es decir, la que añadió el proxy. Con `*` devolvería la de más a la izquierda, que escribe el cliente, y Render pone `FORWARDED_ALLOW_IPS=*` por defecto en los servicios Python, por eso se fija explícitamente. `tests/test_despliegue.py` lo prueba con el `ProxyHeadersMiddleware` real. **No se ha podido confirmar cómo trata Render la cabecera** (si añade la IP del cliente al final o la sobrescribe, ni desde qué IP conecta su proxy): el dueño lo comprueba en la demo con la lista de `docs/despliegue.md` (21 inicios de sesión con un `X-Forwarded-For` distinto cada vez deben dar 429 en el 21). En local, una conexión desde `127.0.0.1` sí puede cambiar `client.host` con `X-Forwarded-For`; es solo un efecto de desarrollo.
- Limpieza: no hay tareas programadas. Cada intento de inicio de sesión borra, como mucho, 100 filas caducadas de `login_attempts` y 100 de `login_ip_attempts`. Una fila caducada nunca cambia el resultado de un intento, así que borrarla o no da la misma respuesta.
- Tamaño del cuerpo: una petición con más de 64 KiB (`MAX_BODY_BYTES`) responde 413 sin llegar a la ruta, con `Content-Length` o por partes, y con las cabeceras CORS (`app/core/body_limit.py`). Una nota de 5000 caracteres cabe de sobra, aun escrita con escapes unicode.
- Las contraseñas se guardan solo como hash argon2id.
- Los tokens son JWT firmados con HS256 (el algoritmo lo fija el servidor), con `sub` (ID del usuario) y `exp`.
- Las respuestas 422 de toda la API indican `type`, `loc` y `msg`, pero no repiten lo que envió el cliente.

Para una ruta nueva bajo `/me`, pide la dependencia `CurrentUser` (en `app/api/deps.py`), filtra las consultas por `user.id` y responde 404 ante recursos ajenos. Los routers se registran en `app/api/router.py`.

No actives el nivel `DEBUG` del registro `sqlalchemy.engine` con datos reales: imprime las filas leídas, incluidos los hashes de contraseñas.

## Usuario de desarrollo

Para probar en tu máquina sin registrarte. Crea el usuario `user123` (correo `user123@example.com`) con la contraseña de `DEV_USER_PASSWORD`, cuyo valor de ejemplo está en `.env.example`. Con la base levantada y migrada, desde `backend/`:

```powershell
$env:DATABASE_URL = "postgresql+psycopg://usuario:clave@localhost:5432/retrogamelog"
$env:APP_ENV = "development"
$env:DEV_USER_PASSWORD = "el valor de .env.example"
.\.venv\Scripts\python.exe -m app.dev_user
```

Solo funciona con `APP_ENV=development` y una base en `localhost`: comprueba la URL (solo admite los parámetros `application_name`, `connect_timeout` y `sslmode`) y también la dirección a la que se conectó de verdad. No lo uses con un túnel o un proxy en `localhost` que lleve a una base remota: para el comando esa conexión parece local. No cambia cuentas que ya existan. La API no tiene ninguna excepción para este usuario: el inicio de sesión no aplica las reglas de contraseña y el límite de intentos le afecta como a cualquiera.

## Deuda conocida

- El límite de intentos por correo permite que alguien bloquee una cuenta ajena 15 minutos fallando a propósito. El límite por IP frena el probar pocas contraseñas contra muchos correos, pero solo es útil si la IP es la real (ver "De dónde sale la IP").
- Un inicio correcto borra el contador aunque otro acabara de provocar el bloqueo en ese mismo instante.
- El registro no tiene límite por IP. Cada hash argon2 usa 64 MiB, y FastAPI ejecuta las rutas síncronas en hasta 40 hilos, así que sin freno unas 8 peticiones simultáneas agotarían los 512 MB de Render gratis. Medido en un contenedor con `--memory=512m --cpus=0.1` y la orden de arranque de producción: sin freno, 5 peticiones simultáneas a `/auth/register` llevaron el pico a 392 MiB y con 20 el proceso fue terminado por falta de memoria (OOM). Por eso `app/core/security.py` limita a 2 los hashes simultáneos (`MAX_CONCURRENT_HASHES` en `app/core/config.py`; los demás esperan su turno y los parámetros de argon2 no cambian). Con el límite, el pico fue de unos 200 MiB con 5 y con 20 peticiones simultáneas, tanto a `/auth/register` como a `/auth/login` (reposo: unos 70 MiB). A cambio, con 0,1 CPU cada hash tarda unos 1,8 s, así que 20 peticiones simultáneas tardan hasta unos 40 s en terminar: la memoria aguanta, la latencia no es buena. Un hilo que espera turno mantiene abierta su sesión de base de datos; con una avalancha mayor que las 20 peticiones medidas podría agotar el grupo de conexiones (15 por defecto) y dar errores 500 (no medido).
- Hashes y `/health`: `/health` es `async` (corre en el bucle de eventos), así que responde aunque los 40 hilos estén esperando turno para un hash. Queda sin hacer (b) responder 503 si la espera por un turno es larga y (c) soltar la conexión de base de datos antes de verificar la contraseña. Mientras tanto, cada hilo que espera turno conserva su conexión: con unas 15 peticiones de login o registro esperando a la vez se agota el grupo de conexiones (15) y las siguientes peticiones a la base esperan hasta 30 s y acaban en 500. No medido.
- El registro responde 409 si el email ya existe (lo pide el contrato), así que permite averiguar qué emails tienen cuenta.
- No hay token de refresco, ni cierre de sesión que revoque tokens, ni recuperación de contraseña, ni verificación de correo.

## Migraciones (Alembic)

```powershell
$env:DATABASE_URL = "postgresql+psycopg://..."
.\.venv\Scripts\alembic.exe upgrade head      # aplicar
.\.venv\Scripts\alembic.exe downgrade base    # revertir todo
.\.venv\Scripts\alembic.exe revision --autogenerate -m "descripción"
```

## Importar el catálogo (RetroAchievements)

`python -m app.importers` llena las tablas `platforms` y `games` con la [API web de RetroAchievements](https://api-docs.retroachievements.org/). La API de RetroGameLog nunca llama a este comando: se ejecuta a mano.

| Opción | Efecto |
|---|---|
| (ninguna) | Importa NES, SNES, Game Boy Advance y Mega Drive |
| `--consolas snes gba` | Importa solo esas. Admite los alias `nes`, `snes`, `gba`, `megadrive` (o `md`), el nombre exacto de la API entre comillas o su ID |
| `--simular` | Consulta la API y la base y muestra lo que haría, sin escribir |

No se importan los hacks (títulos con `~Hack~`) ni los subconjuntos de logros (`[Subset - ...]`), según la [convención de nombres de RetroAchievements](https://docs.retroachievements.org/guidelines/content/game-info-and-hub-guidelines.html). Los juegos caseros, prototipos, demos y sin licencia sí entran. El comando dice cuántos excluye, y con `--simular` muestra ejemplos. No borra juegos que ya estén guardados.

### Primera importación real

1. En tu cuenta de RetroAchievements, abre el [panel de control](https://retroachievements.org/controlpanel.php) y copia la clave de la API web (sección "Keys"). Es un secreto: no la escribas en archivos del repositorio, en commits ni en el frontend.
2. Desde `backend/`, con PostgreSQL en marcha, define la base y aplica las migraciones:

```powershell
$env:DATABASE_URL = "postgresql+psycopg://usuario:clave@localhost:5432/retrogamelog"
.\.venv\Scripts\alembic.exe upgrade head
```

3. Define la clave solo en esta terminal. `Read-Host` evita que quede en el historial de PowerShell:

```powershell
$env:RETROACHIEVEMENTS_API_KEY = Read-Host "Clave de la API de RetroAchievements"
```

4. Haz primero una simulación y revisa los totales:

```powershell
.\.venv\Scripts\python.exe -m app.importers --simular
```

5. Si el resultado es el esperado, importa y después borra la clave de la terminal:

```powershell
.\.venv\Scripts\python.exe -m app.importers
```

```powershell
Remove-Item Env:RETROACHIEVEMENTS_API_KEY
```

### Cómo se comporta

- **Llamadas:** una para la lista de consolas (de ahí salen los ID) y una por cada consola, con 1 segundo de pausa. La simulación hace las mismas llamadas, así que no la repitas sin necesidad: la API limita las peticiones y pide cachear sus respuestas (la copia es la propia base de datos).
- **Errores temporales** (fallos de red, 408, 429 y errores 5xx habituales): hasta 4 intentos por llamada, con esperas de 2, 4 y 8 segundos, o lo que pida la cabecera `Retry-After` hasta un máximo de 120. Los demás errores no se reintentan.
- **Repetir la importación** no duplica filas. Actualiza el nombre de la consola y el título, la consola y el icono de cada juego (sobrescribe cambios hechos a mano en esos campos). No borra juegos, no vacía valores y no toca `short_name`, `manufacturer`, `release_year`, `developer`, `cover_url` ni `details_fetched_at`.
- **Fallos a mitad:** cada consola se guarda en una transacción propia. Si una falla, no queda nada de ella, las anteriores se conservan y el comando indica cuáles faltan; vuelve a ejecutarlo con `--consolas` para esas.
- **Códigos de salida:** `0` correcto, `1` falló la API o la base, `2` configuración o argumentos incorrectos.
- **Qué no se guarda:** el importador no pide los hashes de ROMs ni guarda enlaces a ROMs. De cada juego lee solo su ID, título, consola e icono.

**Contra la base de Render:** el importador funciona igual con la URL externa que da Render (`postgresql://...?sslmode=require`, gracias a la conversión de `DATABASE_URL`) y sin `APP_ENV`; no tiene ninguna protección que lo impida. `app.dev_user` y `app.seeds.example_games`, en cambio, siguen negándose a trabajar con Render y con bases remotas. Los pasos están en `../docs/despliegue.md`. Los términos de RetroAchievements (https://retroachievements.org/terms) y la política de imágenes de la demo, en el mismo documento.

## Datos iniciales

Carga los catálogos compartidos de modelos de dispositivo (`device_models`) y emuladores (`emulators`). Desde `backend/`, con las migraciones ya aplicadas:

```powershell
$env:DATABASE_URL = "postgresql+psycopg://..."
.\.venv\Scripts\python.exe -m app.seeds
```

Se puede ejecutar las veces que haga falta: solo inserta lo que falta, y nunca modifica ni borra filas, incluidas las añadidas a mano. Dos nombres que solo se diferencian en mayúsculas o espacios se consideran el mismo. Como no modifica ni borra, cambiar un nombre en el archivo añade una fila nueva y deja la anterior; quitar una entrada del archivo no la quita de la base.

Los datos están en `app/seeds/catalog.json`. Para añadir un modelo o un emulador:

1. Verifica el nombre en el sitio oficial del fabricante o del proyecto.
2. Agrega la línea al archivo. Reglas:
   - Dispositivos: `brand` es la marca y `name` el nombre comercial completo, con la marca delante (`"Retroid Pocket 5"`, `"Anbernic RG35XX H"`). La excepción es Steam Deck, cuyo nombre no incluye a Valve.
   - Emuladores: el nombre como lo escribe el proyecto. Los núcleos de RetroArch van como `"RetroArch (Núcleo)"`.
3. Ejecuta el comando. Si el archivo tiene un error (JSON inválido, entradas repetidas, textos vacíos o demasiado largos), lo indica y no carga nada.

## Mi registro e historial

Rutas bajo `/api/v1/me/games` y `/api/v1/me/log` (H4 a H7; contrato en `../docs/endpoints.md`). Todas exigen sesión y filtran por el usuario autenticado: lo ajeno responde 404.

- **Dónde está cada cosa.** Rutas en `app/api/routes/me_games.py` y `me_log.py`; esquemas de entrada y salida en `app/schemas/user_games.py`; reglas en `app/services/user_games.py` (la tabla de transiciones de estado, el límite de fechas y las altas). Los tests están en `tests/test_transiciones.py` (las 17 filas de la tabla), `test_me_games.py` y `test_me_log.py`, con ayudas en `registro_fakes.py`.
- **Transiciones.** `transition_kind(anterior, nuevo)` devuelve la entrada de historial que crea cada cambio de estado (o `None`). Agregar un juego y cambiar su estado la usan; las entradas manuales (`POST .../log`) no.
- **Concurrencia.** Agregar el mismo juego dos veces lo resuelve la restricción única `(user_id, game_id)`: la segunda petición recibe un error de la base que la ruta convierte en 409. Cambiar el estado toma `SELECT ... FOR UPDATE` sobre la fila del juego, así que dos cambios simultáneos se ejecutan uno tras otro y el segundo ve el estado ya cambiado (sin entrada duplicada). Las altas de historial toman un bloqueo compartido (`FOR KEY SHARE`) para que el juego no se borre justo en medio.
- **Fechas.** Hasta mañana en UTC (`latest_allowed_date()`); más allá, 422. Los tests fijan "hoy" reemplazando `app.services.user_games.utc_today`.
- **Notas.** Máximo 5000 caracteres (`MAX_NOTE_LENGTH`) y sin caracteres nulos, comprobado solo en la API. Los 422 de la API nunca repiten lo recibido, así que una nota rechazada no vuelve en el error. El listado no incluye las notas (`has_notes` avisa si existen); solo el detalle las devuelve.
- **Borrado.** `DELETE /me/games/{id}` es una sola sentencia; el historial y las configuraciones se borran por `ON DELETE CASCADE` de la base.

## Catálogo: búsqueda y fichas

Rutas públicas (ver `../docs/endpoints.md`): `GET /api/v1/platforms`, `/genres`, `/device-models`, `/emulators`, `/games` (con `q`, `platform_id`, `genre_id` y `year`) y `/games/{id}`. Todos los listados usan la misma paginación (`app/api/pagination.py`): `page` desde 1, `size` de 1 a 100 (20 por defecto), respuesta `{items, total, page, size}`, y 422 fuera de rango.

- **Búsqueda sin mayúsculas ni acentos, con índice.** La migración `0003` activa las extensiones `pg_trgm` y `unaccent` si faltan (al revertirla no las borra), crea la función `public.rgl_unaccent(text)` (envuelve `unaccent` como `IMMUTABLE`, requisito para indexar) y el índice GIN `ix_games_title_search` sobre `rgl_unaccent(lower(title))`. Para que lo use, la consulta aplica exactamente esa expresión (`app/api/routes/games.py`). Con menos de 3 letras en `q` un índice trigram no ayuda y PostgreSQL recorre la tabla; con el catálogo real (decenas de miles de juegos) sigue siendo rápido. Crear las extensiones necesita un usuario con permiso para ello (en PostgreSQL 13 o superior basta con ser dueño de la base). El test `test_la_busqueda_usa_el_indice` comprueba con `EXPLAIN` que el plan usa el índice.
- **Descarga de detalles** (`POST /api/v1/games/{id}/details`). Necesita `RETROACHIEVEMENTS_API_KEY` en el entorno del servidor (sin ella, 503). Usa un cliente propio y corto (`GameDetailsClient` en `app/services/ra_game.py`), distinto del del importador porque se ejecuta dentro de una petición con la fila bloqueada: 5 segundos de límite por operación, como mucho 2 intentos (solo ante fallo de red o error 5xx), nunca duerme y no respeta `Retry-After` (un 429 externo da 502 al instante). Reutiliza del importador la censura de la clave en los registros. Mientras descarga, la fila del juego queda bloqueada (`SELECT ... FOR UPDATE`) dentro de una sola transacción: las peticiones simultáneas esperan como mucho 10 segundos (`lock_timeout`, `DETAILS_LOCK_TIMEOUT_SECONDS`) y encuentran los detalles ya guardados, así que solo hay una llamada externa. Si no consiguen el bloqueo en ese tiempo, responden 409 sin contar para el límite. Si la primera descarga falla, las que esperaban entran de una en una y cada una hace su propia llamada corta, hasta agotar su espera de 10 segundos. El límite por usuario (20 descargas por hora, `MAX_DETAILS_REQUESTS` y `DETAILS_WINDOW_MINUTES` en `app/core/config.py`) vive en la tabla `details_usage`; solo cuentan las peticiones que llegarían a la API (no las de juegos ya descargados ni las de otra fuente), y un fallo externo también cuenta.
- Los GET nunca escriben ni llaman a APIs externas (decisión 6 de `docs/endpoints.md`).
- Ningún test llama a la API real: usan un transporte simulado (`tests/catalog_fakes.py`).

### Datos de ejemplo

`python -m app.seeds.example_games` carga 3 consolas y 13 juegos **inventados** (títulos ficticios, con acentos, `%` y `_` para probar la búsqueda), con la fuente `ejemplo`. Sirve para desarrollar y probar sin la clave de RetroAchievements. Con la base migrada, desde `backend/`:

```powershell
$env:DATABASE_URL = "postgresql+psycopg://usuario:clave@localhost:5432/retrogamelog"
$env:APP_ENV = "development"
.\.venv\Scripts\python.exe -m app.seeds.example_games
```

Es idempotente (solo inserta lo que falta, nunca modifica ni borra) y se niega a correr si `APP_ENV` no es `development`, si estás en Render, o si la base no está en `localhost`/`127.0.0.1` (mismas comprobaciones que `app.dev_user`, incluida la dirección real de la conexión). Algunos juegos traen año, género y `details_fetched_at` para probar filtros y fichas; otros no, para probar la ficha sin detalles. Los juegos de esta fuente nunca provocan llamadas a RetroAchievements.

## Tests

Los tests usan PostgreSQL real y **borran todas las tablas** al terminar, así que nunca apuntes `DATABASE_URL` a una base con datos. Usa un contenedor desechable:

```powershell
docker run -d --name rgl-test-db -p 55432:5432 -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=test postgres:16
.\.venv\Scripts\python.exe -m pytest
docker rm -f rgl-test-db
```

Salvaguarda: si el nombre de la base de `DATABASE_URL` no termina en `test` (por ejemplo `test` o `retrogamelog_test`), pytest aborta con código 2 antes de tocar nada.

Si `DATABASE_URL` no está definida, los tests usan `postgresql+psycopg://test:test@localhost:55432/test` (el contenedor de arriba).

## Notas de diseño

- `play_setups.device_id` no tiene `ON DELETE`, pero su comprobación es diferida (`DEFERRABLE INITIALLY DEFERRED`). Así borrar un dispositivo con configuraciones falla (al hacer commit), y aun así borrar un usuario funciona: PostgreSQL revisa los dispositivos antes de que la cascada borre sus configuraciones, y con una comprobación inmediata eso fallaba.
- El email único sin distinguir mayúsculas es un índice sobre `lower(email)`; guardarlo en minúsculas es responsabilidad de la API.
