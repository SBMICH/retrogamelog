# Pruebas de la API con Postman

Esta colección prueba la API **en marcha**, como lo haría una aplicación. Complementa a los tests de pytest de `backend/`, que siguen siendo la verificación principal.

## Qué hay

| Ruta | Contenido |
|---|---|
| `collections/RetroGameLog/` | Una petición por archivo, con sus pruebas |
| `environments/local.environment.yaml` | La dirección de la API (`baseUrl`) |

Las peticiones se ejecutan en este orden:

| Petición | Comprueba |
|---|---|
| Salud | 200 en `/health` |
| Registro | 201, y que la respuesta no incluya la contraseña |
| Registro duplicado | 409 con el mismo correo en mayúsculas |
| Registro con clave insegura | 422, sin repetir la contraseña |
| Entrar | 200 y guarda el token |
| Mi cuenta | 200 con el token |
| Mi cuenta sin token | 401 |
| Bloqueo tras cinco fallos | cinco 401 y un 429 con `Retry-After` |
| Consolas, Generos | listados públicos con paginación y orden por nombre |
| Buscar juegos, Buscar juego sin detalles | búsqueda por título de juegos de ejemplo concretos; guardan sus ID |
| Buscar sin acentos ni mayusculas | `NANDU` encuentra `Ñandú` |
| Buscar con porcentaje | el `%` es texto, no un comodín |
| Filtrar por ano y genero | filtros combinados |
| Paginacion fuera de rango | 422 con `size=101` |
| Ficha de un juego, Ficha inexistente | 200 con la ficha completa y 404 |
| Detalles sin sesion, Detalles de un juego de ejemplo | 401 sin token; 200 sin llamada externa con un juego de ejemplo |
| Mi registro sin sesion | 401 sin token |
| Agregar juego a mi registro, Agregar juego repetido | 201 con su entrada `started` de fecha pasada (guarda `registroId`); 409 al repetirlo |
| Calificacion fuera de rango, Fecha muy en el futuro | 422; el error no repite la nota enviada |
| Cambiar estado a terminado, Borrar calificacion y nota | la entrada `completed` y la prioridad conservada; `null` borra sin crear historial |
| Mi registro, Detalle de mi juego | el listado trae `has_notes` pero no la nota; el detalle trae el historial |
| Agregar entrada al historial, Mi historial, Corregir entrada | entrada manual (guarda `entradaId`), filtros por tipo y fecha, corrección |
| Borrar entrada, Borrar entrada otra vez | 204 y 404 |
| Quitar juego de mi registro, Juego quitado | 204 y 404 |
| Dispositivos Registro, Dispositivos Entrar | cuenta propia de los dispositivos (variables `h8...`), para no depender de la anterior |
| Dispositivos Modelos, Dispositivos Emuladores | toman dos modelos y un emulador del catálogo inicial; guardan sus ID |
| Dispositivos Juego, Dispositivos Agregar juego | toman un juego del catálogo y lo agregan al registro de la cuenta propia |
| Mis dispositivos sin sesion | 401 sin token |
| Agregar dispositivo, Dispositivo con modelo inexistente | 201 con su modelo y marca (guarda el ID); 400 con un modelo que no existe |
| Cambiar apodo y modelo, Mis dispositivos | PATCH con `nickname: null` y otro modelo; el listado paginado trae el dispositivo |
| Agregar configuracion | 201 con `device`, `emulator`, rendimiento y comentario (guarda el ID) |
| Configuracion con dispositivo inexistente, Rendimiento invalido | 400; 422 sin repetir el comentario enviado |
| Corregir configuracion, Detalle con configuraciones | PATCH con `null` borra emulador y comentario; el detalle del juego trae la configuración ampliada |
| Borrar dispositivo en uso, Borrar configuracion | 409 con configuraciones asociadas; 204 |
| Borrar dispositivo, Dispositivo borrado | 204 y 404 |
| Estadisticas - crear cuenta, Estadisticas - iniciar sesion | cuenta propia para las pruebas de estadísticas y sugerencia (guarda `estToken`) |
| Estadisticas sin sesion, Sugerencia sin sesion | 401 sin token |
| Estadisticas de cuenta vacia, Sugerencia con backlog vacio | ceros y `average_rating` null; 404 con mensaje claro |
| Estadisticas - buscar juego A, B y C | búsqueda de tres juegos de ejemplo; guardan sus ID y la consola de B |
| Estadisticas - agregar A al backlog, Estadisticas - agregar B terminado, Estadisticas - agregar C terminado | tres juegos en el registro de la cuenta (guardan `estRegistroA`, `estRegistroB` y `estRegistroC`) |
| Estadisticas - terminar B otra vez | entrada `completed` manual (guarda `estEntradaB`) |
| Estadisticas completas | totales, consolas, media 7 y terminados por año con `times` |
| Estadisticas - mover entrada de ano, Estadisticas tras mover la entrada | corregir la fecha mueve la entrada de año |
| Sugerencia del backlog | 200 con el único juego del backlog, con la forma del listado |
| Sugerencia de una consola sin backlog, Sugerencia con consola invalida | 404 con mensaje de consola; 422 con `platform_id=0` |

Las peticiones del registro usan el juego `Cañón Espacial` que guardó Buscar juegos y el usuario nuevo de cada ejecución, así que no chocan entre sí ni con ejecuciones anteriores. Lo ajeno (usuario A contra recursos de B) se prueba en pytest, no aquí.

Las comprobaciones de juegos no suponen que la base solo tenga datos de ejemplo: buscan juegos concretos por título (por ejemplo `q=canon espacial`) y comprueban que los resultados los incluyen, en vez de exigir totales exactos. Así siguen pasando si además se importó el catálogo real de RetroAchievements.

Las peticiones de juegos necesitan los datos de ejemplo cargados antes (`python -m app.seeds.example_games`, ver `backend/README.md`); el workflow de GitHub Actions lo hace. Las peticiones de dispositivos necesitan además los datos iniciales (`python -m app.seeds`: modelos de dispositivo y emuladores). No hace falta la clave de RetroAchievements: la colección nunca llama a la API externa.

Cada ejecución inventa su propio usuario, correo y contraseña, así que se puede repetir sin limpiar nada. No hay claves ni contraseñas reales en estos archivos. Ojo: cada ejecución deja una cuenta de prueba en la base a la que apunte la API.

## Antes de ejecutarla

La API tiene que estar levantada en `http://127.0.0.1:8000` (ver el `README.md` principal), con las migraciones aplicadas y los datos de ejemplo (`python -m app.seeds.example_games`) y los datos iniciales (`python -m app.seeds`) cargados.

## En la aplicación de Postman

1. Instala la aplicación de escritorio.
2. Abre la carpeta del repositorio como carpeta local (según la versión: "Open Folder" o crear un espacio de trabajo "From a local folder"). La aplicación puede pedir una cuenta.
3. Elige el entorno `local` y ejecuta la colección completa.

Para probar una sola petición, usa **Send**. Las que dependen de datos anteriores (por ejemplo "Mi cuenta") necesitan que antes se hayan ejecutado "Registro" y "Entrar". "Bloqueo tras cinco fallos" solo se repite sola al ejecutar la colección; con **Send** hay que pulsar seis veces.

Si la aplicación crea una carpeta `.postman/` con datos de tu cuenta, revísala antes de subirla.

## En la terminal

Con [Postman CLI](https://learning.postman.com/docs/postman-cli/postman-cli-installation/), desde la raíz del repositorio. Se fija la versión 1.88.0, la misma que usa el CI:

```powershell
npm install --prefix "$env:TEMP\postman-cli" --ignore-scripts postman-cli@1.88.0
```

```powershell
& "$env:TEMP\postman-cli\node_modules\.bin\postman.cmd" collection run postman/collections/RetroGameLog --environment postman/environments/local.environment.yaml --no-report-events
```

- **No la instales con `-g` sin `--ignore-scripts`.** El script de una instalación global añade texto a los archivos de instrucciones de asistentes de código de tu usuario (por ejemplo, `~/.claude/CLAUDE.md`).
- **Usa `--no-report-events`.** Sin esa opción la herramienta envía datos de las ejecuciones a Postman.
- No hace falta iniciar sesión ni una clave para ejecutar la colección desde los archivos.

## En GitHub Actions

`.github/workflows/api-tests.yml` levanta una base PostgreSQL desechable, aplica las migraciones, arranca la API y ejecuta la colección en cada PR y en cada push a `main`. Si una comprobación falla, el workflow falla. No usa secretos. Por ahora no es obligatorio para fusionar.
