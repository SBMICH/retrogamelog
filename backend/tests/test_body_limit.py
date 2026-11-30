"""El cuerpo de una petición no puede pasar de 64 KiB (413), con cabeceras CORS."""

import asyncio
import json

import pytest
from fastapi.testclient import TestClient

from app.core.body_limit import BodyLimitMiddleware, BodyTooLarge
from app.core.config import DEFAULT_CORS_ORIGINS, MAX_BODY_BYTES
from app.main import app
from catalog_fakes import client, crear_consola, crear_juego, sesion  # noqa: F401
from registro_fakes import REGISTRO_JUEGOS, agregado

DETALLE_413 = {"detail": "La petición es demasiado grande."}
ORIGEN = DEFAULT_CORS_ORIGINS[0]
JSON = {"Content-Type": "application/json"}


def trozos(*tamanos):
    """Un cuerpo que se envía por partes (sin Content-Length)."""

    def generador():
        for tamano in tamanos:
            yield b"x" * tamano

    return generador()


def test_el_limite_es_64_kib():
    assert MAX_BODY_BYTES == 64 * 1024


@pytest.mark.parametrize("metodo", ["GET", "POST", "PATCH", "DELETE"])
@pytest.mark.parametrize("ruta", ["/health", "/api/v1/auth/login", "/api/v1/me/games", "/no-existe"])
def test_content_length_grande_responde_413_en_cualquier_ruta_y_metodo(metodo, ruta):
    respuesta = TestClient(app).request(metodo, ruta, content=b"x" * (MAX_BODY_BYTES + 1))

    assert respuesta.status_code == 413
    assert respuesta.json() == DETALLE_413


def test_por_partes_sin_content_length_tambien_responde_413():
    # httpx envía un generador con Transfer-Encoding: chunked y sin Content-Length.
    respuesta = TestClient(app).post(
        "/api/v1/auth/register", content=trozos(40_000, 40_000), headers=JSON
    )

    assert "content-length" not in respuesta.request.headers
    assert respuesta.status_code == 413
    assert respuesta.json() == DETALLE_413


def test_en_el_limite_exacto_el_cuerpo_pasa_a_la_ruta():
    base = {"email": "", "username": "ana", "password": "retro-llave-42"}
    relleno = MAX_BODY_BYTES - len(json.dumps(base))
    cuerpo = json.dumps({**base, "email": "a" * relleno}).encode()
    assert len(cuerpo) == MAX_BODY_BYTES

    respuesta = TestClient(app).post("/api/v1/auth/register", content=cuerpo, headers=JSON)

    assert respuesta.status_code == 422  # llegó a la validación de la ruta


def test_un_byte_mas_que_el_limite_se_rechaza():
    respuesta = TestClient(app).post(
        "/api/v1/auth/register", content=b"x" * (MAX_BODY_BYTES + 1), headers=JSON
    )

    assert respuesta.status_code == 413


def test_el_413_lleva_cabeceras_cors_para_un_origen_permitido():
    cliente = TestClient(app)
    grande = b"x" * (MAX_BODY_BYTES + 1)

    con_longitud = cliente.post("/api/v1/auth/register", content=grande, headers={"Origin": ORIGEN})
    por_partes = cliente.post(
        "/api/v1/auth/register", content=trozos(40_000, 40_000), headers={"Origin": ORIGEN}
    )

    for respuesta in (con_longitud, por_partes):
        assert respuesta.status_code == 413
        assert respuesta.headers["access-control-allow-origin"] == ORIGEN


def test_el_413_no_lleva_cors_para_un_origen_desconocido():
    respuesta = TestClient(app).post(
        "/api/v1/auth/register",
        content=b"x" * (MAX_BODY_BYTES + 1),
        headers={"Origin": "https://sitio-malicioso.example"},
    )

    assert respuesta.status_code == 413
    assert "access-control-allow-origin" not in respuesta.headers


def test_una_nota_de_5000_caracteres_de_4_bytes_cabe(client, db):  # noqa: F811
    consola = crear_consola(db, "Consola Uno", external_id="7")
    juego = crear_juego(db, "Juego de prueba", consola)
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id)
    nota = "\U0001F600" * 5000
    # json.dumps escribe cada carácter como un par de escapes (😀): 12 bytes cada uno.
    cuerpo = json.dumps({"kind": "note", "note": nota}).encode()
    assert len(nota.encode()) == 20_000
    assert 55_000 < len(cuerpo) < MAX_BODY_BYTES

    respuesta = client.post(
        f"{REGISTRO_JUEGOS}/{registro['id']}/log",
        content=cuerpo,
        headers={**cabeceras, **JSON},
    )

    assert respuesta.status_code == 201, respuesta.text
    assert respuesta.json()["note"] == nota


def test_una_nota_de_5000_caracteres_con_escapes_u_cabe(client, db):  # noqa: F811
    consola = crear_consola(db, "Consola Uno", external_id="7")
    juego = crear_juego(db, "Juego de prueba", consola)
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id)
    # Cada carácter ocupa 6 bytes escrito como \uXXXX.
    cuerpo = ('{"kind": "note", "note": "' + "\\u00e9" * 5000 + '"}').encode()
    assert len(cuerpo) < MAX_BODY_BYTES

    respuesta = client.post(
        f"{REGISTRO_JUEGOS}/{registro['id']}/log",
        content=cuerpo,
        headers={**cabeceras, **JSON},
    )

    assert respuesta.status_code == 201, respuesta.text
    assert respuesta.json()["note"] == "é" * 5000


# --- El middleware solo, con una aplicación ASGI mínima --------------------------------------


def llamar(app_interna, mensajes, cabeceras=()):
    """Ejecuta el middleware y devuelve (respuesta enviada, mensajes que se llegaron a leer)."""
    enviados = []
    pendientes = list(mensajes)
    leidos = []

    async def receive():
        if not pendientes:
            raise AssertionError("se leyó más cuerpo del que había")
        leidos.append(1)
        return pendientes.pop(0)

    async def send(mensaje):
        enviados.append(mensaje)

    scope = {"type": "http", "method": "POST", "path": "/", "headers": list(cabeceras)}
    asyncio.run(BodyLimitMiddleware(app_interna, max_bytes=100)(scope, receive, send))
    return enviados, len(leidos)


def mensaje(tamano, mas=False):
    return {"type": "http.request", "body": b"x" * tamano, "more_body": mas}


class AppQueLee:
    """Lee todo el cuerpo y responde 200."""

    def __init__(self):
        self.llamada = False
        self.bytes_leidos = 0

    async def __call__(self, scope, receive, send):
        self.llamada = True
        while True:
            parte = await receive()
            self.bytes_leidos += len(parte["body"])
            if not parte.get("more_body"):
                break
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"ok"})


def test_con_content_length_grande_no_se_llama_a_la_aplicacion_ni_se_lee_el_cuerpo():
    interna = AppQueLee()

    enviados, lecturas = llamar(interna, [], cabeceras=[(b"content-length", b"101")])

    assert enviados[0]["status"] == 413
    assert json.loads(enviados[1]["body"]) == DETALLE_413
    assert interna.llamada is False
    assert lecturas == 0


def test_por_partes_se_corta_al_superar_el_limite_sin_llamar_a_la_aplicacion():
    interna = AppQueLee()
    partes = [mensaje(40, mas=True), mensaje(40, mas=True), mensaje(40, mas=True), mensaje(40)]

    enviados, lecturas = llamar(interna, partes)

    assert enviados[0]["status"] == 413
    assert json.loads(enviados[1]["body"]) == DETALLE_413
    assert lecturas == 3  # la tercera parte lo superó (120 > 100): la cuarta no se lee
    assert interna.llamada is False


def test_una_ruta_que_no_lee_el_cuerpo_tambien_recibe_el_413_si_llega_por_partes():
    respuesta = TestClient(app).request("GET", "/health", content=trozos(40_000, 40_000))

    assert "content-length" not in respuesta.request.headers
    assert respuesta.status_code == 413
    assert respuesta.json() == DETALLE_413


def test_por_partes_dentro_del_limite_la_aplicacion_recibe_los_mismos_mensajes():
    mensajes = []

    async def interna(scope, receive, send):
        while True:
            parte = await receive()
            mensajes.append(parte)
            if not parte.get("more_body"):
                break
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"ok"})

    partes = [mensaje(30, mas=True), mensaje(30)]
    enviados, _ = llamar(interna, partes)

    assert enviados[0]["status"] == 200
    assert mensajes == [mensaje(30, mas=True), mensaje(30)]


def test_por_partes_justo_en_el_limite_pasa():
    interna = AppQueLee()

    enviados, _ = llamar(interna, [mensaje(50, mas=True), mensaje(50)])

    assert enviados[0]["status"] == 200
    assert interna.bytes_leidos == 100


def test_si_la_aplicacion_convierte_el_corte_en_otro_error_igual_sale_el_413():
    class AppQueTraga:
        async def __call__(self, scope, receive, send):
            try:
                while (await receive()).get("more_body"):
                    pass
            except BodyTooLarge:
                await send({"type": "http.response.start", "status": 400, "headers": []})
                await send({"type": "http.response.body", "body": b"error al leer"})

    # El cliente anuncia 50 bytes (dentro del límite) pero envía 120.
    enviados, _ = llamar(
        AppQueTraga(), [mensaje(60, mas=True), mensaje(60)], cabeceras=[(b"content-length", b"50")]
    )

    assert [m.get("status") for m in enviados if m["type"] == "http.response.start"] == [413]
    assert b"error al leer" not in b"".join(m.get("body", b"") for m in enviados)
