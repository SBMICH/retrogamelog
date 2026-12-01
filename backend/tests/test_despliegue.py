"""Despliegue en Render: el Blueprint, la orden de arranque y la IP real detrás del proxy."""

import re
from pathlib import Path

import pytest
import yaml
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

from app.core.login_limit import client_ip

BACKEND = Path(__file__).resolve().parent.parent
RAIZ = BACKEND.parent
START = (BACKEND / "start.sh").read_text(encoding="utf-8")
BLUEPRINT = yaml.safe_load((RAIZ / "render.yaml").read_text(encoding="utf-8"))


def servicio(nombre):
    return next(s for s in BLUEPRINT["services"] if s["name"] == nombre)


def variables(nombre):
    return {v["key"]: v for v in servicio(nombre)["envVars"]}


def redes_de_confianza_del_arranque():
    valor = re.search(r'--forwarded-allow-ips\s+"([^"]+)"', START)
    assert valor, "start.sh no pasa --forwarded-allow-ips"
    return valor.group(1)


# --- IP real detrás del proxy (punto 3) ---------------------------------------------------------


def cliente_detras_del_proxy(confiables, conexion):
    """La API real de la app mínima, envuelta en el ProxyHeadersMiddleware de Uvicorn."""
    app = FastAPI()

    @app.get("/ip")
    def ip(request: Request) -> dict[str, str]:
        return {"ip": client_ip(request)}

    return TestClient(ProxyHeadersMiddleware(app, trusted_hosts=confiables), client=(conexion, 40000))


def test_un_xff_falso_a_la_izquierda_no_cambia_la_ip_que_ve_la_api():
    cliente = cliente_detras_del_proxy(redes_de_confianza_del_arranque(), "10.1.2.3")

    # "1.2.3.4" lo escribe el cliente; "203.0.113.9" es la IP que añade el proxy de confianza.
    respuesta = cliente.get("/ip", headers={"X-Forwarded-For": "1.2.3.4, 203.0.113.9"})

    assert respuesta.json() == {"ip": "203.0.113.9"}


def test_los_saltos_privados_intermedios_se_saltan():
    cliente = cliente_detras_del_proxy(redes_de_confianza_del_arranque(), "10.1.2.3")

    respuesta = cliente.get("/ip", headers={"X-Forwarded-For": "1.2.3.4, 203.0.113.9, 172.16.5.5"})

    assert respuesta.json() == {"ip": "203.0.113.9"}


def test_una_conexion_que_no_viene_del_proxy_no_puede_falsear_la_ip():
    cliente = cliente_detras_del_proxy(redes_de_confianza_del_arranque(), "198.51.100.20")

    respuesta = cliente.get("/ip", headers={"X-Forwarded-For": "1.2.3.4"})

    assert respuesta.json() == {"ip": "198.51.100.20"}


def test_con_asterisco_si_se_podria_falsear():
    # Es lo que pone Render por defecto y por lo que no se usa: manda la IP de más a la izquierda.
    cliente = cliente_detras_del_proxy("*", "10.1.2.3")

    respuesta = cliente.get("/ip", headers={"X-Forwarded-For": "1.2.3.4, 203.0.113.9"})

    assert respuesta.json() == {"ip": "1.2.3.4"}


# --- Orden de arranque (punto 1) ----------------------------------------------------------------


def pasos_del_arranque():
    sin_comentarios = [
        linea for linea in START.splitlines() if linea.strip() and not linea.lstrip().startswith("#")
    ]
    return "\n".join(sin_comentarios)


def test_el_arranque_falla_si_un_paso_falla():
    assert re.search(r"^set -[a-z]*e", pasos_del_arranque(), re.MULTILINE)


def test_el_arranque_migra_carga_catalogos_y_arranca_uvicorn_en_ese_orden():
    pasos = pasos_del_arranque()

    migrar = pasos.index("python -m alembic upgrade head")
    catalogos = pasos.index("python -m app.seeds\n")
    uvicorn = pasos.index("python -m uvicorn app.main:app")
    assert migrar < catalogos < uvicorn


def test_uvicorn_arranca_con_las_opciones_de_produccion():
    pasos = pasos_del_arranque()

    for opcion in ("--host 0.0.0.0", "--no-access-log", "--proxy-headers"):
        assert opcion in pasos
    assert '--port "${PORT:-10000}"' in pasos
    assert redes_de_confianza_del_arranque() != "*"


def test_el_arranque_no_carga_datos_de_desarrollo_ni_llama_a_retroachievements():
    pasos = pasos_del_arranque()

    for prohibido in ("example_games", "dev_user", "app.importers", "APP_ENV"):
        assert prohibido not in pasos


def test_el_script_usa_saltos_de_linea_lf():
    assert b"\r" not in (BACKEND / "start.sh").read_bytes()


# --- render.yaml (punto 1) ----------------------------------------------------------------------


def test_el_blueprint_declara_base_api_y_sitio_en_plan_gratuito():
    base = BLUEPRINT["databases"][0]
    assert (base["name"], base["plan"], base["postgresMajorVersion"]) == ("retrogamelog-db", "free", "16")

    api = servicio("retrogamelog-api")
    assert (api["runtime"], api["plan"], api["rootDir"]) == ("python", "free", "backend")
    assert api["healthCheckPath"] == "/health"
    assert api["startCommand"] == "sh start.sh"
    assert "--require-hashes" in api["buildCommand"] and "--only-binary :all:" in api["buildCommand"]
    assert api["buildFilter"]["paths"] == ["backend/**", "render.yaml"]

    web = servicio("retrogamelog-web")
    assert (web["runtime"], web["rootDir"], web["staticPublishPath"]) == ("static", "frontend", "dist")
    assert "plan" not in web  # los sitios estáticos no admiten `plan`
    assert web["buildCommand"] == "npm ci --ignore-scripts && npm run build"
    assert web["buildFilter"]["paths"] == ["frontend/**", "render.yaml"]


def test_las_variables_de_la_api_no_llevan_secretos():
    api = variables("retrogamelog-api")

    assert api["DATABASE_URL"]["fromDatabase"] == {"name": "retrogamelog-db", "property": "connectionString"}
    assert api["JWT_SECRET"] == {"key": "JWT_SECRET", "generateValue": True}
    assert api["CORS_ORIGINS"]["sync"] is False
    assert api["RETROACHIEVEMENTS_API_KEY"]["sync"] is False
    assert re.fullmatch(r"3\.12\.\d+", api["PYTHON_VERSION"]["value"])
    # Solo llevan `value` las que no son secretas.
    con_valor = {clave for clave, v in api.items() if "value" in v}
    assert con_valor == {"PYTHON_VERSION", "FORWARDED_ALLOW_IPS"}


def test_forwarded_allow_ips_del_blueprint_es_igual_al_del_arranque():
    valor = variables("retrogamelog-api")["FORWARDED_ALLOW_IPS"]["value"]

    assert valor == redes_de_confianza_del_arranque()
    assert "*" not in valor


def test_el_sitio_pide_la_url_de_la_api_y_pone_cabeceras_basicas():
    web = variables("retrogamelog-web")
    assert web["VITE_API_URL"]["sync"] is False
    assert re.fullmatch(r"22\.\d+\.\d+", web["NODE_VERSION"]["value"])

    cabeceras = {(h["path"], h["name"]): h["value"] for h in servicio("retrogamelog-web")["headers"]}
    assert cabeceras == {
        ("/*", "X-Frame-Options"): "DENY",
        ("/*", "X-Content-Type-Options"): "nosniff",
        ("/*", "Referrer-Policy"): "no-referrer",
    }


@pytest.mark.parametrize("tipo", ["databases", "services"])
def test_los_recursos_empiezan_por_retrogamelog(tipo):
    assert all(recurso["name"].startswith("retrogamelog-") for recurso in BLUEPRINT[tipo])
