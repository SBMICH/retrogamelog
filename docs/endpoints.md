# Endpoints de la API (v0.1)

API REST con FastAPI. Documentación interactiva generada automáticamente en `/docs`.

## Convenciones

- **Prefijo:** todas las rutas empiezan con `/api/v1`. El número de versión permite cambiar la API más adelante sin romper clientes existentes.
- **Formato:** JSON en peticiones y respuestas.
- **Autenticación:** JWT en la cabecera `Authorization: Bearer <token>`. Las rutas marcadas con "Sí" en la columna Auth lo requieren.
- **Datos propios bajo `/me`:** las rutas del usuario no llevan su ID en la URL. El backend sabe quién es por el token, así nadie puede pedir los datos de otro cambiando un número en la URL.
- **Paginación:** los listados aceptan `page` (desde 1) y `size` (por defecto 20, máximo 100) y responden con `{ "items": [...], "total": n, "page": p, "size": s }`.
- **Nombres:** recursos en plural y en inglés (`games`, `devices`), con guiones si son compuestos (`device-models`).

## Códigos de respuesta

| Código | Cuándo |
|---|---|
| 200 OK | Lectura o actualización correcta |
| 201 Created | Se creó un recurso |
| 204 No Content | Se borró un recurso |
| 400 Bad Request | Petición inválida por una regla de negocio (ej.: el dispositivo no es tuyo) |
| 401 Unauthorized | Falta el token o no es válido |
| 404 Not Found | No existe, o pertenece a otro usuario (no se revela cuál de las dos) |
| 409 Conflict | Duplicado (ej.: email ya registrado, juego ya en tu registro), o la descarga de detalles de ese juego ya está en curso en otra petición |
| 413 Content Too Large | El cuerpo de la petición pasa de 64 KiB (`MAX_BODY_BYTES`), en cualquier ruta y método, tanto si lo anuncia `Content-Length` como si llega por partes. Cuerpo `{"detail": "La petición es demasiado grande."}`; la petición no llega a la ruta y la respuesta lleva las cabeceras CORS |
| 429 Too Many Requests | Demasiados intentos de inicio de sesión fallidos con un correo, demasiados inicios de sesión desde una IP, o demasiadas descargas de detalles de un usuario. Lleva `Retry-After` |
| 502 Bad Gateway | La API externa (RetroAchievements) falló o respondió algo inesperado |
| 503 Service Unavailable | El servidor no tiene configurada la clave de la API externa |
| 422 Unprocessable Entity | Datos con formato incorrecto (lo genera FastAPI automáticamente) |

## Sistema

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| GET | `/health` | No | Comprueba que la API está viva. Útil para Render |

## Autenticación y cuenta (H1)

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| POST | `/api/v1/auth/register` | No | Crea una cuenta. Cuerpo: `email`, `username` (nombre público), `password`. El email se guarda en minúsculas. La contraseña tiene de 8 a 128 caracteres, con letra y número, no es común ni contiene el username o el correo (422 si no cumple). 409 si el email o el username ya existen. Responde 201 con el usuario (sin contraseña) |
| POST | `/api/v1/auth/login` | No | Inicia sesión con **email y contraseña**. Se envía como formulario (flujo OAuth2 password); el campo del formulario se llama `username` por el estándar, pero lleva el email. Devuelve `{ "access_token": "...", "token_type": "bearer" }`. Tras 5 fallos con un mismo correo responde 429 con `Retry-After` durante 15 minutos. Además, cada IP puede hacer como mucho 20 intentos de inicio de sesión (correctos o no) cada 15 minutos: el 21 y los siguientes responden 429 con `Retry-After` (los segundos que faltan hasta que termine la ventana), sin comprobar la contraseña ni contar para el límite del correo. La IP se comprueba primero, y un inicio correcto reinicia el contador del correo pero no el de la IP. La IP sale solo de la dirección de la conexión (la API no lee `X-Forwarded-For`) |
| GET | `/api/v1/me` | Sí | Datos del usuario autenticado |

## Catálogo (H2, H3)

Solo lectura para los usuarios. Se llena con scripts de importación.

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| GET | `/api/v1/platforms` | No | Lista de consolas, ordenada por nombre. Paginado |
| GET | `/api/v1/genres` | No | Lista de géneros, ordenada por nombre. Paginado |
| GET | `/api/v1/games` | No | Busca juegos. Filtros combinables: `q` (parte del título), `platform_id`, `genre_id`, `year`. Paginado |
| GET | `/api/v1/games/{game_id}` | No | Ficha de un juego con lo que ya está guardado. Es solo lectura: nunca llama a la API externa. Si `has_details` es `false` (`details_fetched_at` es `null`), la ficha aún no tiene carátula, género, año ni desarrollador. 404 si no existe |
| POST | `/api/v1/games/{game_id}/details` | Sí | Descarga los detalles del juego desde RetroAchievements y los guarda. Si ya estaban guardados, o el juego no viene de RetroAchievements, responde con la ficha tal como está sin llamar a la API. Bloquea la fila mientras descarga para que dos peticiones simultáneas no hagan dos llamadas; una petición espera ese bloqueo como mucho 10 segundos y, si no lo consigue, responde 409 (`Descarga en curso; inténtalo de nuevo en unos segundos.`) sin contar para el límite. Límite de 20 descargas por usuario cada 60 minutos (429 con `Retry-After`). 503 si el servidor no tiene la clave de la API; 502 si la API externa falla, tarda más de 5 segundos o responde 429 (nunca espera a su `Retry-After`; solo reintenta una vez un fallo de red o un 5xx). El frontend lo llama cuando la ficha llega sin detalles |
| GET | `/api/v1/device-models` | No | Lista de modelos de dispositivo, ordenada por nombre. Paginado |
| GET | `/api/v1/emulators` | No | Lista de emuladores, ordenada por nombre. Paginado |

### Búsqueda de juegos

- `q` busca por parte del título, sin distinguir mayúsculas ni acentos (`nandu` encuentra `Ñandú`). `%`, `_` y `\` (y sus versiones de anchura completa `％`, `＿`, `＼`) se buscan como texto, no como comodines. Un `q` vacío no filtra. Máximo 100 caracteres y sin caracteres de control (como `%00` o un salto de línea): 422.
- `year` va de 1950 a 2100, el mismo rango que se acepta al guardar el año de los detalles. `platform_id` y `genre_id` son números positivos. Un valor fuera de rango da 422; un ID que no existe da una lista vacía.
- El orden es por título y, a igual título, por ID, así que las páginas no repiten ni se saltan juegos.
- Cada resultado trae `id`, `title`, `platform` (`id`, `name`, `short_name`), `release_year` e `icon_url`.
- **Limitación de la v0.1:** el año y el género solo se conocen cuando se descargan los detalles del juego (`POST .../details`). Filtrar por `year` o `genre_id` solo encuentra juegos con detalles ya pedidos. Importar el catálogo no los trae.
- La ficha devuelve `id`, `title`, `platform`, `release_year`, `developer`, `genres` (lista de `id` y `name`), `icon_url`, `cover_url`, `has_details` y `details_fetched_at`.

### Detalles desde RetroAchievements

Se piden con `API_GetGame` ([documentación](https://api-docs.retroachievements.org/v1/get-game.html)). De la respuesta se guardan:

- `Released`: solo el año (los cuatro primeros dígitos de `YYYY-MM-DD` o `YYYY-MM-DD HH:MM:SS`). Si no tiene esa forma, o el año está fuera de 1950 a 2100, queda vacío.
- `Developer`: texto, máximo 150 caracteres. Vacío si viene vacío.
- `Genre`: un único texto, que se guarda como un solo género (máximo 50 caracteres). La documentación no dice que pueda traer varios, así que no se separa. Si viene vacío, el juego queda sin género. Los géneros se reutilizan por nombre exacto y nunca se duplican.
- `ImageBoxArt` (carátula) e `ImageIcon`: rutas relativas como `/Images/051872.png`. Solo se aceptan con esa forma y se guardan como `https://media.retroachievements.org` más la ruta. Un icono vacío o inválido no borra el que ya había.
- `ConsoleID` debe coincidir con la consola del juego; si no, se trata como un fallo (502).

El juego queda con `details_fetched_at` aunque la API no tenga desarrollador, género o carátula: esos juegos no se vuelven a pedir.

Los juegos y consolas de la fuente `ejemplo` (datos inventados para desarrollo, ver `backend/README.md`) nunca provocan llamadas.

## Mi registro (H4, H5, H7)

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| GET | `/api/v1/me/games` | Sí | Mis juegos. Filtros: `status`, `platform_id`. Orden: `sort` (`updated`, `title`, `rating`, `priority`). Paginado |
| POST | `/api/v1/me/games` | Sí | Agrega un juego a mi registro. Cuerpo: `game_id`, `status`, y opcionales `status_date` (fecha en que empezó, terminó o abandonó el juego; por defecto, hoy), `rating`, `notes`, `priority`. Crea la entrada de historial que corresponda (ver tabla de transiciones en `diseno-bd.md`). 201 con el detalle; 404 si el juego no existe; 409 si ya lo tengo (también con peticiones simultáneas) |
| GET | `/api/v1/me/games/{user_game_id}` | Sí | Detalle de un juego de mi registro, con su historial y sus configuraciones |
| PATCH | `/api/v1/me/games/{user_game_id}` | Sí | Cambia estado, calificación, notas o prioridad. Si cambia `status`, acepta `status_date` (por defecto, hoy) y crea la entrada de historial que indica la tabla de transiciones de `diseno-bd.md` |
| DELETE | `/api/v1/me/games/{user_game_id}` | Sí | Quita el juego de mi registro, con su historial y configuraciones. 204 |

### Reglas del registro

- **Campos:** `status` es `playing`, `backlog`, `completed` o `dropped`. `rating` es un entero de 1 a 10 (media estrella a cinco estrellas) y `priority` un entero de 1 (alta) a 3 (baja); solo se aceptan enteros JSON (no `"5"`, `5.0` ni `true`). `notes` admite hasta 5000 caracteres y no puede contener el carácter nulo; una nota vacía (`""`) se guarda como `null` (sin nota), igual que la nota de una entrada del historial. Las fechas (`status_date`, `entry_date`) deben ser texto `AAAA-MM-DD`: un número o una fecha con hora (`2020-01-01T00:00:00`) es 422. Un campo desconocido en el cuerpo es 422.
- **PATCH cambia solo lo enviado.** Un campo ausente no se toca. `rating`, `notes` y `priority` aceptan `null` para borrarse; `status` no (422). `status_date` solo se puede enviar junto con `status` (incluso `status_date: null` sin `status` es 422); si el estado enviado es el que ya tiene el juego, no pasa nada (ni entrada ni fecha). Un PATCH vacío responde 200 sin cambios.
- **Cambiar solo `rating`, `notes` o `priority` no crea entradas de historial**, y la prioridad se conserva al cambiar de estado.
- **Cambios simultáneos de estado:** la fila del juego se bloquea mientras se cambia, así que dos peticiones a la vez crean la entrada de la tabla de transiciones una sola vez. Agregar el mismo juego dos veces a la vez da un 201 y un 409 (lo garantiza la restricción única de la base de datos).
- **Fechas (`status_date`, y las del historial):** pueden ser pasadas. Se rechazan con 422 si superan **mañana** según la fecha de hoy del servidor en UTC (más de un día en el futuro); mañana se acepta, para quien está en una zona horaria por delante. Sin fecha, se usa la de hoy (UTC).
- **Listado:** cada elemento trae `id`, `game` (`id`, `title`, `platform`, `release_year`, `icon_url`), `status`, `rating`, `priority`, `has_notes`, `created_at` y `updated_at`. No incluye la nota (puede ser larga): `has_notes` indica si existe, y la nota se lee en el detalle. El detalle añade `notes`, `log` (historial, de lo más reciente a lo más antiguo) y `setups` (configuraciones).
- **Orden (`sort`):** `updated` (por defecto) lo último cambiado primero; `title` de la A a la Z; `rating` la calificación más alta primero; `priority` la prioridad alta (1) primero. En `rating` y `priority`, los juegos sin valor van al final. El desempate es siempre por ID (en `updated`, el más reciente primero; en los demás, el más antiguo primero), así que las páginas no repiten ni se saltan juegos. `updated_at` cambia cuando cambia algo del juego (estado, calificación, nota o prioridad); las entradas de historial no lo mueven.
- **Las notas** solo las ve su dueño. No aparecen en registros del servidor ni en los errores 422 (que no repiten lo enviado).

## Historial (H6)

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| GET | `/api/v1/me/log` | Sí | Mi historial completo en orden cronológico inverso. Filtros: `from`, `to` (fechas), `kind`. Paginado |
| POST | `/api/v1/me/games/{user_game_id}/log` | Sí | Agrega una entrada manual (ej.: una rejugada o una nota con fecha). Cuerpo: `kind`, y opcionales `entry_date` (por defecto, hoy) y `note`. 201; 404 si el juego no está en mi registro |
| PATCH | `/api/v1/me/log/{entry_id}` | Sí | Corrige fecha o nota de una entrada. Cuerpo: `entry_date` y/o `note` (`note: null` borra la nota; `entry_date` no puede ser `null`; el tipo no se cambia) |
| DELETE | `/api/v1/me/log/{entry_id}` | Sí | Borra una entrada. 204 |

### Reglas del historial

- **Orden:** `entry_date` descendente y, a igual fecha, la entrada creada después primero (ID descendente). Es estable: las páginas no repiten ni se saltan entradas.
- **Filtros:** `from` y `to` son fechas `YYYY-MM-DD` e incluyen los extremos; `kind` es uno de `started`, `completed`, `dropped`, `replayed`, `note`. Un valor mal formado es 422. Si `from` es posterior a `to`, la lista sale vacía (no es un error).
- **Cada entrada** trae `id`, `kind`, `entry_date`, `note`, `created_at`, `user_game_id` y `game` (el mismo resumen del listado de mi registro, con su consola).
- **Entradas manuales:** se permiten los cinco tipos y **no cambian el estado del juego** (una `completed` manual no lo pasa a terminado). Cuentan igual que las automáticas en las estadísticas por año (H9).
- **Editar o borrar entradas no cambia el estado actual del juego**, ni el historial que crean los cambios futuros: la tabla de transiciones mira el estado del juego, no las entradas que queden.
- **Fechas y notas:** las mismas reglas que en Mi registro (fecha hasta mañana UTC; nota de hasta 5000 caracteres).
- Todo filtra por el usuario autenticado: una entrada o un juego ajeno responde 404.

## Dispositivos y configuraciones (H8)

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| GET | `/api/v1/me/devices` | Sí | Mis dispositivos, por ID (el más antiguo primero). Paginado |
| POST | `/api/v1/me/devices` | Sí | Agrega un dispositivo. Cuerpo: `device_model_id`, `nickname` opcional. 201; 400 si el modelo no existe |
| PATCH | `/api/v1/me/devices/{device_id}` | Sí | Cambia el apodo o el modelo. 400 si el modelo no existe |
| DELETE | `/api/v1/me/devices/{device_id}` | Sí | Borra un dispositivo. 204; 409 si tiene configuraciones asociadas (no se borra nada) |
| POST | `/api/v1/me/games/{user_game_id}/setups` | Sí | Registra cómo corrió un juego. Cuerpo: `device_id`, `performance`, y opcionales `emulator_id` y `comment`. 201; 404 si el juego no está en mi registro; 400 si el dispositivo no es mío o no existe, o si el emulador no existe |
| PATCH | `/api/v1/me/setups/{setup_id}` | Sí | Corrige una configuración. Las mismas reglas de 400 que al crear |
| DELETE | `/api/v1/me/setups/{setup_id}` | Sí | Borra una configuración. 204 |

Las configuraciones de un juego se leen dentro de `GET /api/v1/me/games/{user_game_id}`, en `setups`, ordenadas por ID.

### Reglas de dispositivos y configuraciones

- **Dispositivo:** cada elemento trae `id`, `device_model` (`id`, `brand`, `name`), `nickname` y `created_at`. `nickname` admite hasta 100 caracteres y rechaza (422) los caracteres de control (saltos de línea, tabulaciones, el carácter nulo), los separadores de línea y de párrafo (U+2028, U+2029) y los de formato (como U+202E). Se le quitan los espacios de los extremos, y un apodo vacío o solo de espacios se guarda como `null`. El modelo se elige entre los de `GET /api/v1/device-models`.
- **Configuración:** cada una trae `id`, `device_id`, `emulator_id`, `device` (`id`, `nickname`, `device_model`), `emulator` (`id`, `name`, o `null` si se jugó sin emulador o en un port nativo), `performance`, `comment` y `created_at`. `device_id` y `emulator_id` se mantienen por compatibilidad con la primera versión de `SetupOut`; `device` y `emulator` son lo mismo con más detalle.
- **`performance`:** `perfect`, `playable`, `issues` o `unplayable`. Cualquier otro valor es 422.
- **`comment`:** las mismas reglas que las notas de Mi registro: hasta 5000 caracteres, sin el carácter nulo, `""` se guarda como `null`. Solo lo ve su dueño y no aparece en registros del servidor ni en errores (422 ni 500).
- **Enteros estrictos y campos desconocidos:** los IDs del cuerpo (`device_model_id`, `device_id`, `emulator_id`) solo se aceptan como enteros JSON (no `"5"`, `5.0` ni `true`), y un campo desconocido es 422.
- **PATCH cambia solo lo enviado.** `nickname: null`, `emulator_id: null` y `comment: null` borran el valor; `device_model_id`, `device_id` y `performance` no aceptan `null` (422). Un PATCH vacío responde 200 sin cambios.
- **400 frente a 404:** un ID inválido dentro del cuerpo (modelo, dispositivo o emulador que no existe, o dispositivo ajeno) es 400, y no se distingue si no existe o es de otro usuario. Un ID de la URL que no existe o es ajeno (dispositivo, configuración o juego) es 404.
- **Un juego puede tener varias configuraciones**, incluso con el mismo dispositivo.
- **Borrados:** quitar un juego de mi registro borra sus configuraciones; borrar un usuario borra sus dispositivos y configuraciones. Borrar un dispositivo con configuraciones es 409. La comprobación es explícita en la API porque la clave foránea de la base es diferida (solo fallaría al confirmar). Lo que impide que quede una configuración sin dispositivo es esa clave foránea; el bloqueo de la fila del dispositivo solo hace que, si crear una configuración y borrar su dispositivo coinciden, la API responda 409 o 400 en lugar de un 500.

## Estadísticas y sugerencia (H9, H10)

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| GET | `/api/v1/me/stats` | Sí | Totales por estado, juegos por consola, terminados por año y calificación media |
| GET | `/api/v1/me/suggestion` | Sí | Sugiere un juego de mi backlog, al azar con más peso para la prioridad alta. Filtro opcional: `platform_id`. 404 si el backlog está vacío |

### Reglas de las estadísticas (H9)

- Responde 200 con un solo objeto (no paginado): `total`, `by_status`, `by_platform`, `average_rating`, `rated_count` y `completed_by_year`. Los dos GET solo leen: no escriben nada.
- **`total`:** juegos en mi registro. **`by_status`:** siempre las cuatro claves (`playing`, `backlog`, `completed`, `dropped`), con 0 si no hay.
- **`by_platform`:** lista de `platform` (`id`, `name`, `short_name`) y `count`, contando mis juegos de cualquier estado. Solo salen consolas con al menos un juego; orden por `count` descendente y, a igual cifra, por nombre.
- **`average_rating`:** media de las calificaciones en la escala de la base (1 a 10), redondeada a un decimal (la mitad sube: 7.25 es 7.3), o `null` si ningún juego tiene calificación. `rated_count` es cuántos juegos la tienen.
- **`completed_by_year`:** lista de años, del más reciente al más antiguo, cada uno con `year`, `total` y `games`. Cuenta cada entrada `completed` del historial por el año de su `entry_date`, las automáticas y las manuales por igual (una entrada `completed` manual no cambia el estado del juego, pero sí cuenta). Terminar un juego dos veces en un año cuenta dos: el `total` del año suma las veces (A dos veces y B una dan 3).
- **`games` de cada año:** cada juego aparece una sola vez, con `user_game_id`, `game` (el mismo resumen del listado de Mi registro: `id`, `title`, `platform`, `release_year`, `icon_url`), `cover_url` y `times` (veces que se terminó ese año; la pantalla pone el número sobre la carátula desde 2). Orden por título y, a igual título, por ID. Un juego terminado en dos años distintos sale en cada uno.
- Editar la fecha de una entrada `completed` la mueve de año; borrarla la quita.
- Un usuario sin juegos recibe ceros, listas vacías y `average_rating: null`.

### Reglas de la sugerencia (H10)

- Elige al azar un juego de mi registro con estado `backlog`. Los de otros estados nunca salen.
- **Pesos por prioridad:** alta (1) pesa 3, media (2) pesa 2, baja (3) pesa 1 y sin prioridad pesa 1. Con un backlog de alta, media, baja y sin prioridad, las probabilidades son 3/7, 2/7, 1/7 y 1/7.
- **Filtro `platform_id`:** entero positivo (si no, 422). Una consola que no existe o sin juegos en mi backlog da 404, igual que un backlog vacío. El mensaje es `No tienes juegos en el backlog.` sin filtro y `No tienes juegos en el backlog de esa consola.` con él.
- **Respuesta:** 200 con el mismo elemento que el listado de `GET /api/v1/me/games` (`id`, `game`, `status`, `rating`, `priority`, `has_notes`, `created_at`, `updated_at`).
- **Fuente de azar sustituible:** la ruta pide `get_random()` (`app/api/routes/me_stats.py`), que devuelve un generador con `random()`. Los tests la sustituyen con `app.dependency_overrides` y fijan el número para comprobar qué juego sale en cada tramo. Los candidatos se ordenan por ID.
- Como todo bajo `/me`, solo mira los datos del usuario autenticado.

## Decisiones

1. **Solo token de acceso en la v0.1, sin token de refresco.** El token dura un tiempo limitado (por ejemplo 60 minutos) y luego hay que volver a iniciar sesión. Los tokens de refresco se pueden añadir después sin romper nada.
2. **Login con email, enviado como formulario OAuth2.** Es lo que FastAPI espera para que el botón "Authorize" de `/docs` funcione, y facilita probar la API a mano. El estándar llama `username` al campo, pero en esta API lleva el email. El username público es otra cosa y se elige al registrarse.
6. **Los GET nunca escriben ni llaman a APIs externas.** La descarga de detalles de un juego es un POST autenticado y con límite de peticiones, para que nadie pueda agotar la cuota de RetroAchievements desde fuera.
3. **404 en lugar de 403 para recursos ajenos.** Así no se revela que existe un registro con ese ID.
4. **Rutas cortas para editar y borrar** (`/me/log/{entry_id}`, `/me/setups/{setup_id}`): el ID ya identifica el recurso, no hace falta anidarlo bajo el juego.
5. **Las rutas públicas de la v0.2** (perfiles, reseñas, listas) irán bajo `/api/v1/users/{username}/...` y no chocan con estas.
