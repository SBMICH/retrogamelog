"""Detalles de un juego desde la API de RetroAchievements (API_GetGame).

Documentación (https://api-docs.retroachievements.org/v1/get-game.html): la respuesta es un objeto
con "Title", "ConsoleID", "ImageIcon" y "ImageBoxArt" (rutas relativas como "/Images/051872.png"),
"Developer" y "Genre" (textos que pueden venir vacíos) y "Released" (texto "YYYY-MM-DD HH:MM:SS";
la documentación de API_GetGameExtended admite también "YYYY-MM-DD"). Solo se lee el año.
"Genre" es un único texto: no está documentado que pueda llevar varios géneros, así que se guarda
entero como un solo género.

Cliente propio y corto (no el del importador, que espera y reintenta durante minutos); reutiliza
de aquél la censura de la clave en los registros.
"""

import json
import logging
import re
import unicodedata
from dataclasses import dataclass
from typing import Self

import httpx

from app.importers.client import (
    API_BASE_URL,
    HTTP_LOGGERS,
    ICON_PATH_PATTERN,
    MEDIA_BASE_URL,
    TEMPORARY_NETWORK_ERRORS,
    RetroAchievementsError,
    _RedactKeyFilter,
)

# Límites pensados para una petición de usuario (ver GameDetailsClient).
TIMEOUT = httpx.Timeout(5.0, connect=5.0)
MAX_ATTEMPTS = 2
# Fallos del servidor que merecen un segundo intento. El 429 no: nunca se espera a Retry-After.
RETRY_STATUS_CODES = frozenset({408, 500, 502, 503, 504})

DEVELOPER_LENGTH = 150
GENRE_LENGTH = 50
URL_LENGTH = 500
MIN_YEAR, MAX_YEAR = 1950, 2100
YEAR_PATTERN = re.compile(r"(\d{4})-\d{2}-\d{2}")


@dataclass(frozen=True)
class RemoteGameDetails:
    console_id: int
    release_year: int | None
    developer: str | None
    genre: str | None
    icon_url: str | None
    cover_url: str | None


class GameDetailsClient:
    """Cliente de una petición de usuario: corto y sin esperas.

    Se llama con la fila del juego bloqueada y una conexión de la base ocupada, así que no puede
    tardar como el del importador: 5 segundos de límite por operación, como mucho 2 intentos (solo
    ante fallos de red o errores 5xx) y nunca duerme. Un 429 o cualquier otro error se informa al
    momento, sin respetar Retry-After. La clave se censura en los registros con el mismo filtro del
    importador, y los errores no encadenan la excepción de httpx (que puede incluir la URL).
    """

    def __init__(self, api_key: str, *, transport: httpx.BaseTransport | None = None):
        self._api_key = api_key
        # Sin seguir redirecciones (valor por defecto de httpx): la clave no viaja a otra URL.
        self._http = httpx.Client(base_url=API_BASE_URL, transport=transport, timeout=TIMEOUT)
        self._log_filter = _RedactKeyFilter(api_key)
        for name in HTTP_LOGGERS:
            logging.getLogger(name).addFilter(self._log_filter)

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *exc_info) -> None:
        self.close()

    def close(self) -> None:
        self._http.close()
        for name in HTTP_LOGGERS:
            logging.getLogger(name).removeFilter(self._log_filter)

    def _request(self, endpoint: str, params: dict[str, int]) -> bytes:
        for attempt in range(1, MAX_ATTEMPTS + 1):
            try:
                response = self._http.get(endpoint, params={"y": self._api_key, **params})
            except TEMPORARY_NETWORK_ERRORS as error:
                reason, retry = f"error de red ({type(error).__name__})", True
            except Exception as error:  # noqa: BLE001
                # El texto de la excepción puede incluir la URL: solo se informa su tipo.
                reason, retry = f"error al hacer la petición ({type(error).__name__})", False
            else:
                if response.status_code == 200:
                    return response.content
                reason = f"HTTP {response.status_code}"
                retry = response.status_code in RETRY_STATUS_CODES

            # Se lanza fuera del "except" para no arrastrar la excepción original.
            if not retry or attempt == MAX_ATTEMPTS:
                raise RetroAchievementsError(f"{endpoint}: {reason}.")
        raise AssertionError("inalcanzable")

    def get_game_details(self, game_id: int) -> RemoteGameDetails:
        endpoint = "API_GetGame.php"
        content = self._request(endpoint, {"i": game_id})
        try:
            data = json.loads(content)
        except ValueError:
            data = None
        console_id = data.get("ConsoleID") if isinstance(data, dict) else None
        # Un ID desconocido no trae título ni consola: no es una ficha válida.
        if type(console_id) is not int or not isinstance(data.get("Title"), str):
            raise RetroAchievementsError(
                f"{endpoint}: la respuesta no tiene la forma que indica la documentación."
            )
        return RemoteGameDetails(
            console_id=console_id,
            release_year=_year(data.get("Released")),
            developer=_text(data.get("Developer"), DEVELOPER_LENGTH),
            genre=_text(data.get("Genre"), GENRE_LENGTH),
            icon_url=_image_url(data.get("ImageIcon")),
            cover_url=_image_url(data.get("ImageBoxArt")),
        )


def _text(value: object, max_length: int) -> str | None:
    if not isinstance(value, str):
        return None
    # PostgreSQL no admite el carácter nulo; los controles se vuelven espacios.
    clean = "".join(
        " " if unicodedata.category(char) in ("Cc", "Cs") else char for char in value
    )
    clean = " ".join(clean.split())[:max_length].rstrip()
    return clean or None


def _year(value: object) -> int | None:
    match = YEAR_PATTERN.match(value) if isinstance(value, str) else None
    if match and MIN_YEAR <= int(match.group(1)) <= MAX_YEAR:
        return int(match.group(1))
    return None


def _image_url(path: object) -> str | None:
    """Solo se acepta la forma de ruta documentada: nunca se guarda un enlace arbitrario."""
    if isinstance(path, str) and ICON_PATH_PATTERN.fullmatch(path):
        url = MEDIA_BASE_URL + path
        if len(url) <= URL_LENGTH:
            return url
    return None
