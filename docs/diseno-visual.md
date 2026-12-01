# Diseño visual

Cómo se ve RetroGameLog. Toda pantalla nueva del frontend sigue este documento. Si una pantalla necesita algo que aquí no está, se propone primero; no se inventa.

## Idea

Un escritorio retro tranquilo, con la sensación de una agenda en la que anotas tu jornada. Debe poder mirarse mucho rato sin cansar la vista.

- El tracker es lo principal: va al centro y ocupa más espacio. El resto (pendientes, diario, calendario) va a los lados o debajo, más pequeño.
- Ventanas planas con barra de título, bordes de 2 px y esquinas poco redondeadas. Sin degradados brillantes ni efecto de cristal.
- Fondo con una cuadrícula de puntos suave, como una libreta.
- No se parece a Letterboxd ni a GameTrack: nada de muros de carátulas como elemento principal.

## Temas por consola

Cada tema es una paleta inspirada en los colores de una consola. Todos usan las mismas variables (ver abajo), así que cambiar de tema solo cambia sus valores.

- **Tema por defecto:** verde, inspirado en la primera portátil de pantalla verde.
- **Previstos, sin fecha:** Super Nintendo, GameCube, Wii y PSP.
- En la interfaz los temas no llevan nombres de marca ni logos. Por ejemplo, "Verde portátil".
- Cada tema tiene modo claro y oscuro. Por defecto sigue la preferencia del sistema; la persona puede cambiarlo.

### Variables del tema verde

| Variable | Uso | Claro | Oscuro |
|---|---|---|---|
| `--desk` | Fondo de la página | `#dfe5c6` | `#0e170d` |
| `--dot` | Puntos del fondo | `#b3c08c` | `#22331d` |
| `--sheet` | Ventanas y tarjetas | `#eef2da` | `#152213` |
| `--sheet2` | Zonas hundidas (listas, botones normales) | `#d6deb3` | `#111c10` |
| `--raise` | Barras de título y estado al pasar el puntero | `#c9d59e` | `#22381b` |
| `--rule` | Líneas suaves y renglones | `#a8b87c` | `#304a26` |
| `--edge` | Bordes de ventanas y controles | `#1a3214` | `#8fa96a` |
| `--ink` | Texto principal | `#1a3214` | `#d4e6a0` |
| `--ink2` | Texto secundario | `#4d6631` | `#8fa96a` |
| `--mark` | Fondo de lo elegido y botón principal | `#306230` | `#9bbc0f` |
| `--mark-ink` | Texto sobre `--mark` | `#e6f0bf` | `#0f380f` |
| `--hi` | Resaltado suave (días anotados, fondo de iconos) | `#b8cc72` | `#2f4d1d` |
| `--lcd` | Fondo de la pantalla de la ficha | `#9bbc0f` | `#1c3510` |
| `--lcd-ink` | Texto de la pantalla | `#0f380f` | `#b6d96a` |
| `--lcd-dim` | Líneas de la pantalla | `#8bac0f` | `#2a4a17` |
| `--lcd-grid` | Cuadrícula fina de la pantalla (4 px) | `rgb(15 56 15 / 0.08)` | `rgb(182 217 106 / 0.06)` |

`--lcd-grid` es la tinta de la pantalla (`--lcd-ink`) casi transparente. La pantalla lleva además una sombra interior ligera, `inset 3px 3px 0 rgb(0 0 0 / 0.12)`, que la hunde un poco en su marco. Son las únicas transparencias de la paleta y solo se usan en la ficha.

Reglas de color:

- Solo se usan colores de la paleta del tema. No se añaden acentos (azul, rojo, etc.).
- Lo elegido se marca con `--mark` y `--mark-ink`, nunca con un color nuevo.
- El verde de pantalla (`--lcd`) solo aparece en la ficha del juego, que se dibuja como la pantalla de la consola. En ningún otro sitio.
- El texto cumple un contraste mínimo de 4,5:1 con su fondo, en los dos modos.

## Letras

| Uso | Letra |
|---|---|
| Logo "RETROGAMELOG" | Krona One |
| Títulos y texto de lectura | Literata |
| Botones, pestañas, etiquetas, fechas y cifras | IBM Plex Mono |
| Solo las notas personales (diario y nota privada de cada juego) | Patrick Hand |

- No se usa letra pixelada.
- La fecha del día se muestra como en una agenda: "Sábado, 28 de noviembre", con "Semana 48 · noviembre 2026" encima.

## Piezas

- **Ventana:** borde de 2 px en `--edge`, barra de título en `--raise` con el nombre a la izquierda y los símbolos `_ □ ×` decorativos a la derecha.
- **Pestañas:** unidas al panel que controlan; la activa en `--mark`.
- **Lista de juegos:** filas con borde suave; la elegida en `--mark` con una flecha ▶ fija delante.
- **Ficha del juego:** pantalla verde con una cuadrícula fina, esquina inferior derecha más redondeada y sombra interior ligera.
- **Pendientes:** ventanas apiladas, con la de delante legible.
- **Diario:** hoja rayada con margen; la fecha en el margen y las notas personales en Patrick Hand.
- **Calendario del mes:** días anotados en `--hi` y hoy en `--mark`.
- **Interruptores:** píldora con un círculo que se desliza; encendido en `--mark`. No se usan casillas del navegador sin estilo.
- **Pie:** al final de toda pantalla, con filete superior de 2 px en `--rule`, letra IBM Plex Mono pequeña y texto en `--ink2` (enlaces en `--ink`), con la fuente de los datos y el enlace para pedir la retirada de una imagen.

### Calificación

- Se muestran cinco estrellas con medias estrellas, de 0 a 5. En la base de datos es de 1 a 10 (ver `docs/diseno-bd.md`): cada punto es media estrella.
- Junto a las estrellas va la cifra, por ejemplo "4,5 de 5", o "Sin calificar".
- Al editar, la mitad izquierda de una estrella vale media y la derecha la estrella entera. Pulsar la calificación actual la borra.

### Carátulas

- Toda carátula va dentro de un marco: borde de 2 px en `--edge`, esquinas redondeadas y un margen interior de `--sheet`. Así el arte no choca con el fondo del tema.
- Las carátulas no se recolorean con la paleta: se respeta el arte original.
- Un juego sin carátula (lo normal al importar el catálogo) muestra su icono en el mismo marco, sobre `--hi`.

## Movimiento

- Solo al pasar el puntero o pulsar: botones, filas e iconos se levantan 2 px con una sombra dura en `--edge` y se hunden al pulsarlos. Duración de unos 100 ms.
- Nada se mueve solo ni en bucle: sin parpadeos, textos desplazándose ni animaciones de entrada.
- Con la preferencia del sistema "reducir movimiento" no hay ninguna animación.

## Accesibilidad

- Foco visible en todos los controles (borde discontinuo en `--mark`).
- Lo decorativo (símbolos de las ventanas, iconos de juego) lleva `aria-hidden`.
- Las estrellas y el calendario tienen una descripción en texto para lectores de pantalla.
- Toda pantalla funciona a 400 px de ancho, sin desplazamiento horizontal.

## Qué no hacer

- Usar colores fuera de la paleta del tema.
- Letra pixelada o animaciones en bucle.
- Mostrar carátulas sin marco.
- Mostrar, enlazar o mencionar ROMs.
