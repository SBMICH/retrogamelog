# Despliegue de la demo en Render

Guía para publicar la demo de la v0.1 en [Render](https://render.com), con el plan gratuito. El agente que prepara el repositorio no crea los servicios: los crea el dueño en su cuenta de Render, pone los secretos e importa el catálogo. Ningún secreto va en el repositorio.

Los datos de Render de esta guía (límites del plan gratuito, variables, comprobación de salud) son de su documentación oficial, consultada el 2026-11-30. Pueden cambiar: revísalos si algo no coincide.

## Qué crea el Blueprint

`render.yaml` (en la raíz) declara tres recursos, todos con nombre `retrogamelog-...` y en plan gratuito:

| Recurso | Tipo | Qué es |
|---|---|---|
| `retrogamelog-db` | PostgreSQL 16 (`free`) | La base de datos. La misma versión que el CI |
| `retrogamelog-api` | Web service Python (`free`) | La API FastAPI. Carpeta `backend/`, comprobación de salud en `/health` |
| `retrogamelog-web` | Sitio estático | El frontend. Carpeta `frontend/`, publica `dist/` |

Cada servicio solo se vuelve a construir si cambian sus carpetas (`backend/**` o `frontend/**`) o `render.yaml`.

### Orden de arranque de la API

Render ejecuta `sh start.sh` (en `backend/`) tras instalar con `pip install --require-hashes --only-binary :all: -r requirements.txt`. El plan gratuito no tiene `preDeployCommand` ni Shell, así que el script hace los tres pasos, y si uno falla la API no arranca. Al **desplegar**, Render conserva entonces el despliegue anterior; al **despertar** del plan gratuito `start.sh` se repite y, si falla (por ejemplo, con la base caducada), la API simplemente no responde:

1. `python -m alembic upgrade head` (migraciones).
2. `python -m app.seeds` (catálogos de dispositivos y emuladores). No carga juegos de ejemplo ni el usuario de desarrollo, ni llama a RetroAchievements.
3. Uvicorn con `--host 0.0.0.0 --port $PORT --no-access-log --proxy-headers --forwarded-allow-ips 10.0.0.0/8,172.16.0.0/12,192.168.0.0/16`.

Es seguro repetirlo en cada despliegue y en cada despertar del servicio: solo se aplica o se inserta lo que falta.

### Variables de la API

| Variable | Quién la pone | Valor |
|---|---|---|
| `DATABASE_URL` | Render | La cadena de conexión interna de `retrogamelog-db` (`fromDatabase`). Empieza por `postgresql://`; la API la convierte sola al esquema de psycopg 3 |
| `JWT_SECRET` | Render | Se genera al crear el Blueprint (256 bits en base64, 44 caracteres). No se escribe en ningún sitio |
| `CORS_ORIGINS` | El dueño | La URL del sitio estático, sin barra final: `https://retrogamelog-web.onrender.com` |
| `RETROACHIEVEMENTS_API_KEY` | El dueño | Clave de la API web de RetroAchievements. Sin ella, la ficha del juego responde 503 al pedir detalles; lo demás funciona |
| `PYTHON_VERSION` | El repositorio | `3.12.11` (Render usaría 3.14 por defecto) |
| `FORWARDED_ALLOW_IPS` | El repositorio | `10.0.0.0/8,172.16.0.0/12,192.168.0.0/16`. Render pone `*` por defecto en servicios Python, y con `*` Uvicorn se fiaría del `X-Forwarded-For` que manda el cliente. Debe ser igual al valor de `backend/start.sh` (un test lo comprueba) |

### Variables del sitio estático

| Variable | Quién la pone | Valor |
|---|---|---|
| `VITE_API_URL` | El dueño | La URL pública de la API, sin barra final: `https://retrogamelog-api.onrender.com`. Se lee al construir: cambiarla exige un build nuevo |
| `NODE_VERSION` | El repositorio | `22.22.0` |

El sitio añade a todas las respuestas `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` y `Referrer-Policy: no-referrer`.

## Pasos en Render

1. En el panel de Render: **New > Blueprint**, conecta el repositorio y elige la rama con `render.yaml`. Render muestra los tres recursos y pide los valores de las variables `sync: false`: `CORS_ORIGINS`, `RETROACHIEVEMENTS_API_KEY` y `VITE_API_URL`. Todavía no conoces las URLs finales (Render puede añadir un sufijo al nombre si ya está en uso): escribe un valor provisional en las dos URL y pon la clave de RetroAchievements en la tercera. Nunca la escribas en el repositorio ni en un issue.
2. Espera al primer despliegue. La API tarda unos minutos: instala, migra, carga los catálogos y arranca. Si no responde `/health` en 15 minutos, Render cancela el despliegue.
3. Copia las URLs reales que muestra Render para `retrogamelog-api` y `retrogamelog-web`.
4. En `retrogamelog-api`, **Environment**: pon `CORS_ORIGINS` con la URL real del sitio. Al guardar, la API se reinicia.
5. En `retrogamelog-web`, **Environment**: pon `VITE_API_URL` con la URL real de la API y elige **Save, rebuild, and deploy**. Un simple guardado no basta: el valor se escribe en los archivos al construir.
6. Importa el catálogo (siguiente sección).
7. Recorre la lista de comprobación (más abajo).
8. Escribe la URL de la demo en el `README.md` de la raíz (marcador "Demo").

## Importar el catálogo desde tu PC

Los juegos reales de RetroAchievements se importan a mano con `python -m app.importers`, apuntando a la base de Render. La API ya habrá migrado la base en su primer arranque. Los juegos de ejemplo (`app.seeds.example_games`) son solo para desarrollo y **no** se cargan en Render: ese comando y `app.dev_user` se niegan a trabajar con Render y con bases remotas, y así debe seguir.

1. En el panel de Render, abre `retrogamelog-db` y copia la **External Database URL** (empieza por `postgresql://`). Si no termina en `?sslmode=require`, añádelo (o `&sslmode=require` si ya lleva otros parámetros). Lleva la contraseña de la base: trátala como un secreto.
2. Desde `backend/`, define las dos variables solo en esa terminal. `Read-Host` evita que queden en el historial de PowerShell:

   ```powershell
   $env:DATABASE_URL = Read-Host "URL externa de la base de Render"
   $env:RETROACHIEVEMENTS_API_KEY = Read-Host "Clave de la API de RetroAchievements"
   ```

3. Haz primero una simulación y revisa los totales. No escribe nada:

   ```powershell
   .\.venv\Scripts\python.exe -m app.importers --simular
   ```

4. Si es lo esperado, importa:

   ```powershell
   .\.venv\Scripts\python.exe -m app.importers
   ```

5. Borra las variables de la terminal al acabar:

   ```powershell
   Remove-Item Env:DATABASE_URL, Env:RETROACHIEVEMENTS_API_KEY
   ```

Avisos:

- No ejecutes `pytest` ni ningún otro comando en esa terminal mientras `DATABASE_URL` apunte a Render. Los tests borran tablas (aunque se niegan a correr si el nombre de la base no termina en `test`, no hay que confiar solo en eso).
- La API de RetroAchievements limita las peticiones: no repitas la simulación sin necesidad. Repetir la importación no duplica filas.
- `render.yaml` no declara `ipAllowList`: una base nueva admite conexiones externas desde cualquier IP, lo que permite importar desde un PC con IP variable (la conexión exige usuario, contraseña y TLS). La restricción de IP se gestiona **solo en el panel** de Render (`retrogamelog-db`, apartado de acceso o red), y el Blueprint no la toca ni la reabre al sincronizar. Puedes limitarla a la IP de tu PC, o cerrarla el resto del tiempo y abrirla solo para importar. La API se conecta por la red interna y no se ve afectada.

## Lista de comprobación de la demo

Lo que se probó en local antes de publicar: el YAML con un parser, la orden de arranque contra PostgreSQL 16 (dos arranques seguidos sin errores, `/health` 200, dispositivos y emuladores cargados, sin juegos `ejemplo` ni `user123`), la conversión de `DATABASE_URL`, el middleware de Uvicorn con el valor de `--forwarded-allow-ips`, la memoria con 512 MB y 0,1 CPU, el importador con la API simulada y el build del frontend.

**Solo se puede comprobar en Render.** Marca cada punto al desplegar:

- [ ] Render acepta el Blueprint sin errores de validación.
- [ ] El `pip install` con hashes termina bien en su Linux.
- [ ] Las migraciones terminan: las extensiones `pg_trgm` y `unaccent` existen en su PostgreSQL (la migración `0003` las activa).
- [ ] `https://<api>/health` responde `{"status":"ok"}` y el primer despliegue termina antes del límite de 15 minutos.
- [ ] CORS: el sitio, abierto desde su URL real, muestra "API conectada" en el inicio y permite registrarse e iniciar sesión.
- [ ] La importación real termina sin errores y la búsqueda de juegos devuelve resultados.
- [ ] Las imágenes de RetroAchievements cargan en el sitio (si no, se ve el icono o el mando dentro del marco, como en local).
- [ ] **IP real.** Se hacen dos pruebas de 21 inicios de sesión seguidos, **separadas por más de 15 minutos** (la ventana del límite): si no, la segunda hereda los intentos de la primera y el resultado no sirve. Usa correos distintos en cada intento.
  - **Prueba A (control), sin `X-Forwarded-For`:** el 21 debe dar 429.
  - **Prueba B, con un `X-Forwarded-For` distinto en cada intento:** el 21 también debe dar 429.

  Desde PowerShell, con la URL real de la API (para la prueba B, quita el `-H` en la A):

  ```powershell
  1..21 | ForEach-Object {
    curl.exe -s -o NUL -w "%{http_code}`n" -X POST "https://<api>/api/v1/auth/login" -H "X-Forwarded-For: 1.2.3.$_" -d "username=prueba$_@example.com&password=incorrecta123"
  }
  ```

  Diagnóstico (no se pudo confirmar en la documentación de Render qué cabeceras pone su proxy ni si sobrescribe el `X-Forwarded-For` del cliente):

  | A (sin cabecera) | B (cabeceras distintas) | Qué pasa | Qué hacer |
  |---|---|---|---|
  | 429 en el 21 | 429 en el 21 | Correcto | Nada |
  | 429 en el 21 | nunca da 429 | La cabecera se puede falsear | Cambiar `--forwarded-allow-ips` en `backend/start.sh` y `FORWARDED_ALLOW_IPS` en `render.yaml` |
  | nunca da 429 | nunca da 429 | La IP que ve la API cambia entre peticiones (borde o CDN delante) | Dejar de fiarse de la cabecera (quitar `--proxy-headers`) o ajustar el valor, y avisar: el límite por IP no sirve así |
  | 429 antes del 21 | cualquiera | Todos los visitantes comparten la IP del proxy (no se fía de su cabecera) | Revisar que la IP del proxy esté en `--forwarded-allow-ips` |
- [ ] En los registros de la API no aparecen líneas de acceso con IP (`--no-access-log`).

La lista queda sin marcar para repetirla en cada despliegue nuevo (por ejemplo, al recrear la base).

**Primer despliegue (2026-12-01).** Comprobado: el Blueprint se aplicó y los tres recursos quedaron en marcha; `/health` responde `{"status":"ok"}`; las cabeceras de seguridad del sitio están presentes; CORS acepta el origen del sitio y el registro y el inicio de sesión funcionan; la importación real cargó 6979 juegos (NES 2115, SNES 1938, Game Boy Advance 1737, Genesis 1189) y la búsqueda devuelve resultados; las imágenes de RetroAchievements cargan, y abrir una ficha con sesión descarga su carátula, año, desarrollador y género; las dos pruebas de la IP dieron 429 en el intento 21 (fila "Correcto" del diagnóstico). Sin comprobar: los registros de la API sin líneas de acceso.

### Suspensión por inactividad

El web service gratuito se suspende tras 15 minutos sin tráfico y tarda alrededor de un minuto en volver (en local, con 512 MB y 0,1 CPU, desde el arranque del contenedor hasta responder `/health` pasaron unos 28 segundos con la base ya migrada). La primera visita después de un rato puede mostrar "API no disponible" un momento: recarga. Cada despertar vuelve a ejecutar `start.sh`.

### Memoria y velocidad (512 MB, 0,1 CPU)

Medido en un contenedor con esos límites y la orden de arranque de producción. argon2id usa 64 MiB por hash y FastAPI atiende las rutas síncronas con hasta 40 hilos:

| Peticiones simultáneas | Sin límite de hashes: pico de memoria | Con límite de 2 hashes (lo desplegado): pico de memoria |
|---|---|---|
| Reposo | unos 70 MiB | unos 70 MiB |
| 1 | 134 MiB | 134 MiB |
| 5 | 392 MiB | 200 MiB |
| 20 | el proceso fue terminado por memoria (OOM) | 203 MiB |

Con el límite, 1 petición tarda unos 2 s, 5 unos 9 s y 20 hasta unos 40 s (con 0,1 CPU el hash es lento, y esperar turno no añade tiempo apreciable). Es suficiente para una demo; no para tráfico real. Detalles en la "Deuda conocida" de `backend/README.md`.

## Cuando caduca la base gratuita

La base gratuita de Render **caduca a los 30 días**; después hay 14 días de gracia y luego se borra con sus datos. No tiene copias de seguridad. Para recrearla:

1. En Render, crea otra base PostgreSQL gratuita (versión 16): borra la caducada y vuelve a sincronizar el Blueprint, que crea otra con el mismo nombre (`retrogamelog-db`). Si prefieres crearla a mano en **New > PostgreSQL**, ten en cuenta que cambiar el nombre exigiría cambiar también `fromDatabase.name` en `render.yaml` y el test que lo comprueba. El plan gratuito permite una base por cuenta, así que la caducada se elimina antes.
2. En `retrogamelog-api`, cambia `DATABASE_URL` por la cadena interna de la base nueva (si la creó el Blueprint, ya queda enlazada). Al guardar, la API se reinicia, migra y carga los dispositivos y emuladores sola.
3. Vuelve a importar el catálogo desde tu PC (sección anterior) con la URL externa de la base nueva.
4. Los usuarios de la demo, sus registros y su historial **se pierden**: hay que registrarse de nuevo.

Apunta en tu calendario la fecha de caducidad al crear la base.

## RetroAchievements: términos e imágenes

El catálogo de la demo (títulos, consolas e iconos de juegos) viene de [RetroAchievements](https://retroachievements.org). Según sus términos (https://retroachievements.org/terms), terceros pueden reutilizar sus títulos y metadatos (citan los sitios de seguimiento de juegos como ejemplo) y no pueden reutilizar la lógica de los logros, que RetroGameLog no usa. Las carátulas y los iconos son de sus dueños y solo sirven para identificar el juego. Por eso:

- Las imágenes se **enlazan** desde `media.retroachievements.org` (`GameArt`, con `referrerPolicy="no-referrer"` y solo direcciones `https:`). Nunca se copian al servidor, a la base de datos ni al repositorio.
- Sin imagen, o si falla la carga, se sigue viendo el icono o el mando dentro del marco.
- Todas las pantallas llevan un pie que cita la fuente y ofrece "Pedir la retirada de una imagen", que lleva a los issues del repositorio. Si alguien la pide, se atiende quitando el enlace (por ejemplo, vaciando `icon_url` del juego en la base) y se responde en el issue.
- El proyecto no descarga, aloja ni enlaza ROMs.

## Deuda conocida

- **CSP:** el sitio estático solo lleva tres cabeceras básicas. La política de seguridad de contenido (`Content-Security-Policy`) queda para otra ola.
- El valor de `--forwarded-allow-ips` se basa en el código de Uvicorn, no en una confirmación de Render (ver la lista de comprobación).
- Sin copias de seguridad de la base gratuita ni aviso de caducidad automático.
- **Hashes y `/health`:** `/health` es `async` y corre en el bucle de eventos, así que responde aunque el grupo de 40 hilos esté lleno de peticiones esperando turno para un hash. No se hicieron dos mejoras más: (b) responder 503 cuando la espera por un turno de hash es larga, en vez de dejar esperar, y (c) soltar la conexión de base de datos antes de verificar la contraseña. Mientras no se hagan, cada hilo que espera turno mantiene su conexión: con unas 15 peticiones de inicio de sesión o registro esperando a la vez se agota el grupo de conexiones (15 por defecto) y las siguientes peticiones a la base esperan hasta 30 s y acaban en error 500. No se midió.
