# Diseño de la base de datos (v0.1)

Base de datos: PostgreSQL. Este documento cubre las historias H1 a H10.

## Principio de diseño

Todo lo que varios usuarios comparten y por lo que más adelante se querrá agrupar o filtrar (consolas, juegos, géneros, modelos de dispositivo, emuladores) vive en su propia tabla de catálogo. Los datos personales de cada usuario apuntan a esos catálogos. Así, funciones futuras como "qué juegos corren bien en mi dispositivo" (v0.3) se resuelven con consultas, no con migraciones.

## Diagrama

```mermaid
erDiagram
    users ||--o{ user_games : "registra"
    users ||--o{ devices : "tiene"
    platforms ||--o{ games : "agrupa"
    games ||--o{ game_genres : "tiene"
    genres ||--o{ game_genres : "clasifica"
    games ||--o{ user_games : "aparece en"
    user_games ||--o{ log_entries : "historial"
    user_games ||--o{ play_setups : "se jugó con"
    device_models ||--o{ devices : "modelo de"
    devices ||--o{ play_setups : "se usó en"
    emulators ||--o{ play_setups : "se usó en"

    users {
        int id PK
        string email UK
        string username UK
        string password_hash
        bool is_public
        timestamp created_at
    }
    platforms {
        int id PK
        string name
        string short_name
        string manufacturer
        string source
        string external_id
    }
    games {
        int id PK
        int platform_id FK
        string title
        int release_year
        string developer
        string icon_url
        string cover_url
        string source
        string external_id
        timestamp details_fetched_at
        timestamp created_at
    }
    genres {
        int id PK
        string name UK
    }
    game_genres {
        int game_id PK
        int genre_id PK
    }
    user_games {
        int id PK
        int user_id FK
        int game_id FK
        string status
        int rating
        text notes
        int priority
        timestamp created_at
        timestamp updated_at
    }
    log_entries {
        int id PK
        int user_game_id FK
        string kind
        date entry_date
        text note
        timestamp created_at
    }
    device_models {
        int id PK
        string brand
        string name
    }
    devices {
        int id PK
        int user_id FK
        int device_model_id FK
        string nickname
        timestamp created_at
    }
    emulators {
        int id PK
        string name UK
    }
    play_setups {
        int id PK
        int user_game_id FK
        int device_id FK
        int emulator_id FK
        string performance
        text comment
        timestamp created_at
    }
```

## Catálogos compartidos

Datos iguales para todos los usuarios. Los usuarios los leen; los cargamos nosotros (con scripts o desde la API).

### platforms
Consolas (SNES, Game Boy Advance, Mega Drive...).

| Columna | Tipo | Reglas |
|---|---|---|
| id | serial | Clave primaria |
| name | varchar(100) | Obligatorio. Ej.: "Super Nintendo Entertainment System" |
| short_name | varchar(20) | Ej.: "SNES" |
| manufacturer | varchar(50) | Ej.: "Nintendo" |
| source | varchar(30) | De dónde vino. Ej.: "retroachievements" |
| external_id | varchar(50) | ID en la fuente |

Restricción: `(source, external_id)` único.

### games
El catálogo de juegos. Un juego existe una sola vez, sin importar cuántos usuarios lo registren (H2, H3).

| Columna | Tipo | Reglas |
|---|---|---|
| id | serial | Clave primaria |
| platform_id | int | Clave foránea a `platforms.id`, obligatorio |
| title | varchar(255) | Obligatorio, con índice para búsquedas |
| release_year | smallint | Opcional |
| developer | varchar(150) | Opcional |
| icon_url | varchar(500) | Opcional |
| cover_url | varchar(500) | Opcional |
| source | varchar(30) | Ej.: "retroachievements" |
| external_id | varchar(50) | ID del juego en la fuente |
| details_fetched_at | timestamptz | `null` = todavía no se pidieron los detalles a la API (caché perezosa) |
| created_at | timestamptz | Por defecto `now()` |

Restricción: `(source, external_id)` único, para no importar el mismo juego dos veces.

`source` vale `retroachievements` para el catálogo real y `ejemplo` para los juegos y consolas inventados que carga `python -m app.seeds.example_games` en desarrollo. Los de `ejemplo` nunca provocan llamadas a RetroAchievements.

Índices de búsqueda por título (H2): el índice normal `ix_games_title` (ordenar y comparar) y el índice GIN `ix_games_title_search`, un índice trigram (`pg_trgm`) sobre `public.rgl_unaccent(lower(title))`. Sirve para buscar "contiene" sin distinguir mayúsculas ni acentos. `rgl_unaccent(text)` es una función `IMMUTABLE` que envuelve `unaccent` con un diccionario fijo; hace falta porque `unaccent` por sí sola no se puede indexar. La consulta usa esa misma expresión. Los crea la migración 0003, que también activa las extensiones `pg_trgm` y `unaccent` si faltan (al revertirla no se borran las extensiones, solo la función y el índice).

Nota: el mismo juego en dos consolas (por ejemplo, la versión de SNES y la de GBA) son dos filas distintas, porque son versiones diferentes.

### genres y game_genres
Un juego puede tener varios géneros y un género tiene muchos juegos: relación muchos a muchos.

`genres`

| Columna | Tipo | Reglas |
|---|---|---|
| id | serial | Clave primaria |
| name | varchar(50) | Único, obligatorio. Ej.: "Plataformas" |

`game_genres` (tabla intermedia)

| Columna | Tipo | Reglas |
|---|---|---|
| game_id | int | Clave foránea a `games.id` |
| genre_id | int | Clave foránea a `genres.id` |

Clave primaria compuesta: `(game_id, genre_id)`.

### device_models
Modelos de dispositivo (Retroid Pocket 5, Anbernic RG35XX...). Lista compartida para que todos usen el mismo nombre.

| Columna | Tipo | Reglas |
|---|---|---|
| id | serial | Clave primaria |
| brand | varchar(50) | Obligatorio. Ej.: "Retroid" |
| name | varchar(100) | Obligatorio. Ej.: "Retroid Pocket 5" |

Restricción: `(brand, name)` único.

### emulators
Emuladores (RetroArch Snes9x, PPSSPP, DuckStation...). Lista compartida por la misma razón.

| Columna | Tipo | Reglas |
|---|---|---|
| id | serial | Clave primaria |
| name | varchar(100) | Único, obligatorio. Ej.: "RetroArch (Snes9x)" |

## Datos de cada usuario

### users
Cuentas de usuario (H1).

| Columna | Tipo | Reglas |
|---|---|---|
| id | serial | Clave primaria |
| email | varchar(255) | Obligatorio. Se guarda siempre en minúsculas y es único. Sirve solo para iniciar sesión y nunca se muestra a otros usuarios |
| username | varchar(30) | Obligatorio. Nombre público que elige el usuario (3 a 30 caracteres: letras, números, `_` y `-`). Único sin distinguir mayúsculas |
| password_hash | varchar(255) | Obligatorio. Nunca se guarda la contraseña en texto plano |
| is_public | boolean | Por defecto `false`. Se usará en la v0.2, pero se crea desde ya |
| created_at | timestamptz | Por defecto `now()` |

### user_games
La relación entre un usuario y un juego: el estado actual de "tu" juego (H4, H5, H7).

| Columna | Tipo | Reglas |
|---|---|---|
| id | serial | Clave primaria |
| user_id | int | Clave foránea a `users.id`, obligatorio. Si se borra el usuario, se borran sus registros |
| game_id | int | Clave foránea a `games.id`, obligatorio |
| status | enum | `playing`, `backlog`, `completed`, `dropped` |
| rating | smallint | Opcional, de 1 a 10 (equivale a media estrella a cinco estrellas) |
| notes | text | Opcional, privada |
| priority | smallint | Opcional, de 1 (alta) a 3 (baja). Tiene sentido sobre todo en `backlog` |
| created_at | timestamptz | Por defecto `now()` |
| updated_at | timestamptz | Se actualiza en cada cambio |

Restricciones:
- `(user_id, game_id)` único: un usuario no puede tener el mismo juego dos veces en su registro.
- `rating` entre 1 y 10 si no es `null`.

### log_entries
El historial: qué pasó con un juego y cuándo (H6, H9). `user_games` dice dónde estás ahora; `log_entries` cuenta el camino.

| Columna | Tipo | Reglas |
|---|---|---|
| id | serial | Clave primaria |
| user_game_id | int | Clave foránea a `user_games.id`, obligatorio |
| kind | enum | `started`, `completed`, `dropped`, `replayed`, `note` |
| entry_date | date | Obligatorio. Fecha del evento (puede ser pasada) |
| note | text | Opcional |
| created_at | timestamptz | Por defecto `now()` |

Índice: `ix_log_entries_user_game_id` sobre `user_game_id` (migración 0004). PostgreSQL no indexa solo las claves foráneas, y las estadísticas por año y el detalle de un juego leen el historial por esa columna. También está declarado en el modelo, para que la autogeneración de Alembic no quiera borrarlo.

Regla de negocio: al agregar un juego o cambiar su `status` en `user_games`, el backend crea la entrada de historial que indica esta tabla. La fecha (`entry_date`) es la que envía el usuario en `status_date`; si no la envía, es la de hoy.

| Estado anterior | Estado nuevo | Entrada creada |
|---|---|---|
| (juego nuevo) | `backlog` | ninguna |
| (juego nuevo) | `playing` | `started` |
| (juego nuevo) | `completed` | `completed` |
| (juego nuevo) | `dropped` | `dropped` |
| `backlog` | `playing` | `started` |
| `backlog` | `completed` | `completed` |
| `backlog` | `dropped` | `dropped` |
| `playing` | `completed` | `completed` |
| `playing` | `dropped` | `dropped` |
| `playing` | `backlog` | ninguna |
| `completed` | `playing` | `replayed` |
| `completed` | `dropped` | `dropped` |
| `completed` | `backlog` | ninguna |
| `dropped` | `playing` | `started` |
| `dropped` | `completed` | `completed` |
| `dropped` | `backlog` | ninguna |
| cualquiera | el mismo | ninguna |

Las entradas de tipo `note` solo se crean a mano, con `POST /me/games/{id}/log`.

Reglas que concreta la API (ver `endpoints.md`):

- **Entradas manuales:** se permiten los cinco tipos. No cambian el `status` del juego y cuentan en las estadísticas por año igual que las automáticas.
- **Fechas:** `status_date` y `entry_date` pueden ser pasadas. Se rechazan (422) si son posteriores a mañana, comparando con la fecha de hoy del servidor en UTC. Mañana se acepta, para quien está en una zona horaria por delante. Se comprueba solo en la API, no con una restricción de la base.
- **Notas:** `user_games.notes` y `log_entries.note` admiten hasta 5000 caracteres y no pueden contener el carácter nulo (PostgreSQL no lo admite en un `text`). Se comprueba solo en la API (422); las columnas siguen siendo `text`, sin migración.
- **Concurrencia:** la restricción única `(user_id, game_id)` es la que decide el 409 al agregar un juego; cambiar el estado bloquea la fila de `user_games` (`SELECT ... FOR UPDATE`) para que la transición se calcule una sola vez sobre el estado vigente.
- **Editar o borrar una entrada** no cambia el `status` actual del juego. La tabla de arriba se aplica al estado del juego, no a las entradas que existan.

### devices
Los dispositivos de cada usuario (H8).

| Columna | Tipo | Reglas |
|---|---|---|
| id | serial | Clave primaria |
| user_id | int | Clave foránea a `users.id`, obligatorio |
| device_model_id | int | Clave foránea a `device_models.id`, obligatorio |
| nickname | varchar(100) | Opcional. Ej.: "La morada" |
| created_at | timestamptz | Por defecto `now()` |

Reglas: `nickname` admite hasta 100 caracteres, sin caracteres de control, separadores de línea o de párrafo ni caracteres de formato; se le quitan los espacios de los extremos y un apodo vacío o solo de espacios se guarda como `null` (validado en la API). Borrar un usuario borra sus dispositivos (`ON DELETE CASCADE`). **Borrar un dispositivo con configuraciones (`play_setups`) no se permite**: la API responde 409 tras comprobarlo de forma explícita, porque la clave foránea de `play_setups.device_id` es diferida (ver `play_setups`).

### play_setups
En qué dispositivo y con qué emulador se jugó un juego del registro, y cómo corrió (H8).

| Columna | Tipo | Reglas |
|---|---|---|
| id | serial | Clave primaria |
| user_game_id | int | Clave foránea a `user_games.id`, obligatorio |
| device_id | int | Clave foránea a `devices.id`, obligatorio |
| emulator_id | int | Clave foránea a `emulators.id`, opcional (puede ser un port nativo) |
| performance | enum | `perfect`, `playable`, `issues`, `unplayable` |
| comment | text | Opcional |
| created_at | timestamptz | Por defecto `now()` |

Regla: `device_id` debe pertenecer al mismo usuario que `user_game_id`. Se valida en el backend.

Reglas:

- `performance` solo admite esos cuatro valores; `comment` sigue las reglas de las notas (hasta 5000 caracteres, sin el carácter nulo, vacío se guarda como `null`; validado en la API).
- Un mismo `user_game_id` puede tener varias configuraciones, incluso con el mismo dispositivo.
- Al borrar un `user_games` se borran sus configuraciones (`ON DELETE CASCADE`).
- `device_id` no tiene `ON DELETE` y su comprobación es diferida (`DEFERRABLE INITIALLY DEFERRED`), para que borrar un usuario funcione. Por eso la API no espera al error de la base: comprueba que no haya configuraciones antes de borrar un dispositivo (409), y bloquea la fila del dispositivo (`FOR KEY SHARE` al crear o mover una configuración, `FOR UPDATE` al borrar). La clave foránea diferida es la que impide que quede una configuración sin dispositivo; el bloqueo solo hace que, si ambas operaciones coinciden, la API responda 409 o 400 en lugar de un 500 al confirmar.

## Seguridad

### login_attempts
Intentos de inicio de sesión recientes. No se relaciona con `users`, porque también se anotan correos sin cuenta (así el bloqueo no revela qué cuentas existen).

| Columna | Tipo | Reglas |
|---|---|---|
| email | varchar(255) | Clave primaria. Normalizado como en `users` |
| failures | int | Intentos desde el último inicio correcto |
| locked_until | timestamptz | `null` si no está bloqueado |
| last_attempt_at | timestamptz | Por defecto `now()` |

Regla de negocio: al quinto intento fallido se fija `locked_until` 15 minutos después. Un inicio correcto borra la fila.

### login_ip_attempts
Intentos de inicio de sesión (correctos o no) de cada IP en la ventana actual. Complementa a `login_attempts`: ese frena a quien prueba muchas contraseñas contra un correo; este, a quien prueba pocas contra muchos correos. No se relaciona con otras tablas.

| Columna | Tipo | Reglas |
|---|---|---|
| ip | varchar(64) | Clave primaria. Sale de la dirección de la conexión (`request.client.host`); si no hay, la clave fija `desconocida` |
| window_start | timestamptz | Cuándo empezó la ventana actual (hora de la base de datos) |
| attempts | int | Intentos desde `window_start` |

Regla de negocio: se permiten 20 intentos por IP cada 15 minutos (`MAX_LOGINS_PER_IP` e `IP_WINDOW_MINUTES`). Pasada la ventana, el siguiente intento reinicia el contador; los intentos de más no la alargan. Cada intento se anota antes de comprobar la contraseña, en una sola sentencia atómica con bloqueo de fila, y un inicio correcto no lo reinicia. La IP es un dato personal: la aplicación no la escribe en sus registros ni en las respuestas (el registro de accesos de Uvicorn sí la incluye: en producción se desactiva, ver `backend/README.md`).

### Limpieza de las tablas de intentos
No hay tareas programadas (el plan gratuito de Render no las tiene). Cada intento de inicio de sesión borra, como mucho, 100 filas caducadas de `login_attempts` (sin bloqueo vigente y con el último intento hace más de 15 minutos) y 100 de `login_ip_attempts` (ventana terminada), saltando las filas que otra petición esté usando. Una fila caducada nunca cambia el resultado de un intento: el siguiente empezaría de cero igualmente, así que borrarla o no da la misma respuesta.

### details_usage
Cuántas descargas de detalles (`POST /games/{id}/details`) ha pedido cada usuario en la ventana actual. Pone el límite de peticiones que protege la cuota de RetroAchievements.

| Columna | Tipo | Reglas |
|---|---|---|
| user_id | int | Clave primaria y clave foránea a `users.id`. Si se borra el usuario, se borra su fila (`ON DELETE CASCADE`) |
| window_start | timestamptz | Cuándo empezó la ventana actual (hora de la base de datos) |
| requests | int | Descargas pedidas desde `window_start` |

Regla de negocio: se permiten 20 descargas por usuario cada 60 minutos. Pasada la ventana, la siguiente descarga reinicia el contador. Cada descarga se anota antes de llamar a la API, en una sola sentencia atómica; las de un juego ya descargado o de otra fuente no cuentan.

## Lo que no necesita tabla

- **Estadísticas (H9):** consultas sobre `user_games` y `log_entries`. Por ejemplo, terminados por año = entradas `completed` agrupadas por año de `entry_date`; por consola = `user_games` unido con `games` y `platforms`.
- **"¿Qué juego ahora?" (H10):** consulta sobre `user_games` con `status = 'backlog'`, eligiendo al azar con más peso para la prioridad alta.

## Decisiones tomadas

1. **Historial en `log_entries`**, separado del estado actual. Permite rejugadas, historial completo y estadísticas por año. Se quitaron `started_on` y `finished_on` de `user_games` para no guardar el mismo dato en dos lugares.
2. **`device_models` y `emulators` como catálogos compartidos.** Evitan duplicados ("RP5" frente a "Retroid Pocket 5") y dejan lista la agregación de la v0.3.
3. **Géneros en tabla propia con relación muchos a muchos**, porque un juego puede tener varios y H2 pide filtrar por género.
4. **Catálogo de dispositivos y emuladores cargado por nosotros.** Se arranca con una lista corta de los más usados y se amplía a pedido de los usuarios. No se intenta cubrir todo el mercado desde el inicio.
5. **Correo en minúsculas y username público.** El correo se normaliza a minúsculas para que `Ana@mail.com` y `ana@mail.com` no sean cuentas distintas. El username es un nombre público independiente del correo.

## Reglas de borrado

| Se borra | Qué pasa con lo que depende de él |
|---|---|
| Un usuario | Se borra todo lo suyo: registro, historial, dispositivos y configuraciones |
| Un juego de mi registro (`user_games`) | Se borran su historial y sus configuraciones |
| Un dispositivo | No se puede si tiene configuraciones asociadas (409). Hay que borrarlas o reasignarlas antes, para no perder ese dato por accidente |
| Un juego, plataforma, género, modelo o emulador del catálogo | No se borran desde la API; solo los administra el equipo |

## Pendiente

Nada por ahora. (La búsqueda por título de H2 se resolvió con `pg_trgm`: ver los índices de `games`.)
