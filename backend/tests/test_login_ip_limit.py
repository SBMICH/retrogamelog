"""Cada IP puede hacer 20 intentos de inicio de sesión cada 15 minutos, correctos o no."""

import logging
import time
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select, text

from app.api.routes import auth as auth_routes
from app.core.config import MAX_LOGINS_PER_IP
from app.core.login_limit import UNKNOWN_IP, client_ip, reserve_ip_attempt
from app.db.session import engine
from app.main import app
from app.models import LoginAttempt, LoginIpAttempt

REGISTRO = "/api/v1/auth/register"
LOGIN = "/api/v1/auth/login"
EMAIL = "ana@example.com"
CLAVE = "retro-llave-42"
MALA = "no-es-la-clave-1"
IP = "203.0.113.77"
OTRA_IP = "203.0.113.78"


def cliente_desde(ip):
    return TestClient(app, client=(ip, 50000))


@pytest.fixture
def client(db):
    client = cliente_desde(IP)
    response = client.post(REGISTRO, json={"email": EMAIL, "username": "ana", "password": CLAVE})
    assert response.status_code == 201
    return client


def entrar(client, password=CLAVE, email=EMAIL, **extra):
    return client.post(LOGIN, data={"username": email, "password": password}, **extra)


def correos_distintos(client, veces, inicio=0):
    """Intentos fallidos, cada uno con un correo diferente (para no tocar el límite del correo)."""
    return [
        entrar(client, MALA, f"persona{inicio + i}@example.com").status_code for i in range(veces)
    ]


def fila_ip(db, ip=IP):
    db.rollback()
    db.expire_all()
    return db.get(LoginIpAttempt, ip)


def retrasar_ip(db, minutos, ip=IP):
    db.execute(
        text(
            "UPDATE login_ip_attempts SET window_start = now() - make_interval(mins => :m) "
            "WHERE ip = :ip"
        ),
        {"m": minutos, "ip": ip},
    )
    db.commit()


def test_el_intento_21_responde_429_con_retry_after(client):
    # El registro no cuenta (solo cuentan los inicios de sesión).
    assert correos_distintos(client, MAX_LOGINS_PER_IP) == [401] * MAX_LOGINS_PER_IP

    respuesta = entrar(client, MALA, "otra@example.com")

    assert respuesta.status_code == 429
    assert 890 <= int(respuesta.headers["retry-after"]) <= 900
    assert "Demasiados intentos" in respuesta.json()["detail"]


def test_los_siguientes_intentos_tambien_responden_429(client):
    correos_distintos(client, MAX_LOGINS_PER_IP)

    assert correos_distintos(client, 3, inicio=100) == [429] * 3


def test_cuentan_los_intentos_correctos_y_el_21_no_entra_ni_con_la_clave_buena(client):
    assert [entrar(client).status_code for _ in range(MAX_LOGINS_PER_IP)] == [200] * MAX_LOGINS_PER_IP

    assert entrar(client).status_code == 429


def test_un_inicio_correcto_no_reinicia_el_contador_de_la_ip(client, db):
    correos_distintos(client, 5)

    assert entrar(client).status_code == 200

    assert fila_ip(db).attempts == 6


def test_un_inicio_correcto_si_reinicia_el_del_correo(client, db):
    for _ in range(4):
        entrar(client, MALA)
    assert db.get(LoginAttempt, EMAIL).failures == 4

    assert entrar(client).status_code == 200

    db.rollback()
    db.expire_all()
    assert db.get(LoginAttempt, EMAIL) is None


def test_bloqueada_la_ip_no_se_cuenta_el_correo_ni_se_comprueba_la_contrasena(
    client, db, monkeypatch
):
    correos_distintos(client, MAX_LOGINS_PER_IP)
    verificaciones = []
    monkeypatch.setattr(auth_routes, "verify_password", lambda *args: verificaciones.append(args))

    for _ in range(3):
        assert entrar(client, MALA).status_code == 429

    assert verificaciones == []
    db.rollback()
    assert db.get(LoginAttempt, EMAIL) is None


def test_otra_ip_no_se_ve_afectada(client):
    correos_distintos(client, MAX_LOGINS_PER_IP + 1)

    assert entrar(cliente_desde(OTRA_IP)).status_code == 200


def test_el_bloqueo_de_la_ip_no_alarga_la_ventana(client, db):
    correos_distintos(client, MAX_LOGINS_PER_IP + 5)

    inicio = fila_ip(db).window_start
    correos_distintos(client, 3, inicio=100)

    assert fila_ip(db).window_start == inicio


def test_retry_after_son_los_segundos_que_faltan_para_terminar_la_ventana(client, db):
    correos_distintos(client, MAX_LOGINS_PER_IP)
    retrasar_ip(db, 10)

    respuesta = entrar(client, MALA, "otra@example.com")

    assert respuesta.status_code == 429
    assert 290 <= int(respuesta.headers["retry-after"]) <= 300


def test_pasada_la_ventana_se_puede_volver_a_entrar_y_cuenta_de_cero(client, db):
    correos_distintos(client, MAX_LOGINS_PER_IP + 1)
    retrasar_ip(db, 16)

    assert entrar(client).status_code == 200
    assert fila_ip(db).attempts == 1


def test_la_cabecera_x_forwarded_for_no_evita_el_limite(client):
    correos_distintos(client, MAX_LOGINS_PER_IP)

    for i, valor in enumerate(["198.51.100.1", "198.51.100.2, 198.51.100.3", "::1"]):
        respuesta = entrar(
            client, MALA, f"nuevo{i}@example.com", headers={"X-Forwarded-For": valor}
        )
        assert respuesta.status_code == 429


def test_la_cabecera_x_forwarded_for_no_crea_filas_de_ip(client, db):
    entrar(client, MALA, headers={"X-Forwarded-For": "198.51.100.1", "X-Real-IP": "198.51.100.9"})

    db.rollback()
    assert list(db.scalars(select(LoginIpAttempt.ip))) == [IP]


def test_la_ip_no_aparece_en_los_registros_ni_en_las_respuestas(client, caplog):
    caplog.set_level(logging.DEBUG)

    respuestas = [entrar(client, MALA, f"x{i}@example.com") for i in range(MAX_LOGINS_PER_IP + 2)]

    assert respuestas[-1].status_code == 429
    for respuesta in respuestas:
        assert IP not in respuesta.text
        assert IP not in str(respuesta.headers)
    assert IP not in caplog.text


def test_sin_direccion_de_cliente_se_usa_una_clave_fija(db):
    assert client_ip(SimpleNamespace(client=None)) == UNKNOWN_IP
    assert client_ip(SimpleNamespace(client=SimpleNamespace(host=""))) == UNKNOWN_IP

    # Una conexión sin dirección de cliente (p. ej. un socket Unix).
    sin_cliente = TestClient(app, client=None)
    assert entrar(sin_cliente, MALA).status_code == 401

    db.rollback()
    assert db.get(LoginIpAttempt, UNKNOWN_IP).attempts == 1


def test_una_ip_rara_se_recorta_y_no_rompe_la_base(db):
    larga = SimpleNamespace(client=SimpleNamespace(host="a" * 200))
    con_nulo = SimpleNamespace(client=SimpleNamespace(host="1.2.3.4\x00"))

    larga_limpia = client_ip(larga)
    nulo_limpio = client_ip(con_nulo)
    assert len(larga_limpia) == 64
    assert nulo_limpio == "1.2.3.4"

    # Las claves limpias se guardan de verdad en la base.
    assert reserve_ip_attempt(db, larga_limpia) is None
    assert reserve_ip_attempt(db, nulo_limpio) is None
    assert sorted(db.scalars(select(LoginIpAttempt.ip))) == sorted([larga_limpia, nulo_limpio])


def test_intentos_simultaneos_de_una_ip_no_superan_el_limite(client, db, monkeypatch):
    verificaciones = []
    original = auth_routes.verify_password

    def espia(password_hash, password):
        verificaciones.append(password)
        return original(password_hash, password)

    monkeypatch.setattr(auth_routes, "verify_password", espia)
    simultaneas = 12
    libres = 4
    # La IP ya lleva MAX - 4 intentos: solo caben 4 más.
    db.execute(
        text(
            "INSERT INTO login_ip_attempts (ip, window_start, attempts) VALUES (:ip, now(), :n)"
        ),
        {"ip": IP, "n": MAX_LOGINS_PER_IP - libres},
    )
    db.commit()

    def intento(i):
        # Un correo distinto por petición: solo el límite de la IP puede frenarlas.
        return entrar(cliente_desde(IP), MALA, f"persona{i}@example.com").status_code

    # Otra conexión mantiene bloqueada la fila de la IP: todas las peticiones llegan a la
    # sentencia y esperan ahí, así que el choque está garantizado (sin depender de la suerte).
    with engine.connect() as bloqueo, ThreadPoolExecutor(max_workers=simultaneas) as pool:
        bloqueo.execute(text("SELECT 1 FROM login_ip_attempts WHERE ip = :ip FOR UPDATE"), {"ip": IP})
        futuros = [pool.submit(intento, i) for i in range(simultaneas)]

        esperando = 0
        limite = time.monotonic() + 15
        while time.monotonic() < limite:
            with engine.connect() as vigia:
                esperando = vigia.scalar(
                    text(
                        "SELECT count(*) FROM pg_stat_activity "
                        "WHERE datname = current_database() AND wait_event_type = 'Lock'"
                    )
                )
            if esperando >= simultaneas:
                break
            time.sleep(0.05)
        bloqueo.rollback()  # suelta la fila: las peticiones avanzan todas a la vez
        codigos = [futuro.result() for futuro in futuros]

    assert esperando == simultaneas
    assert sorted(codigos) == [401] * libres + [429] * (simultaneas - libres)
    assert len(verificaciones) == libres
    assert fila_ip(db).attempts == MAX_LOGINS_PER_IP - libres + simultaneas


# --- Limpieza de filas caducadas ------------------------------------------------------------


def sembrar(db, correos_caducados=0, ips_caducadas=0):
    """Filas caducadas: correos sin bloqueo con último intento de hace 20 min, e IP de hace 20 min."""
    db.execute(
        text(
            "INSERT INTO login_attempts (email, failures, locked_until, last_attempt_at) "
            "SELECT 'viejo' || n || '@example.com', 3, NULL, now() - interval '20 minutes' "
            "FROM generate_series(1, :n) AS n"
        ),
        {"n": correos_caducados},
    )
    db.execute(
        text(
            "INSERT INTO login_ip_attempts (ip, window_start, attempts) "
            "SELECT '10.0.' || (n / 250) || '.' || (n % 250), now() - interval '20 minutes', 7 "
            "FROM generate_series(1, :n) AS n"
        ),
        {"n": ips_caducadas},
    )
    db.commit()


def contar(db, modelo):
    db.rollback()
    return db.scalar(select(func.count()).select_from(modelo))


def test_cada_intento_borra_como_mucho_100_filas_caducadas_de_cada_tabla(client, db):
    sembrar(db, correos_caducados=250, ips_caducadas=250)

    entrar(client, MALA)

    # 150 caducadas quedan, más la fila que acaba de crear el propio intento.
    assert contar(db, LoginAttempt) == 150 + 1
    assert contar(db, LoginIpAttempt) == 150 + 1

    entrar(client, MALA)
    assert contar(db, LoginAttempt) == 50 + 1
    assert contar(db, LoginIpAttempt) == 50 + 1


def test_con_menos_de_100_filas_caducadas_se_borran_todas(client, db):
    sembrar(db, correos_caducados=30, ips_caducadas=30)

    entrar(client, MALA)

    assert contar(db, LoginAttempt) == 1
    assert contar(db, LoginIpAttempt) == 1


def test_la_limpieza_tambien_ocurre_con_un_intento_bloqueado_por_ip(client, db):
    correos_distintos(client, MAX_LOGINS_PER_IP)
    sembrar(db, correos_caducados=5)

    assert entrar(client, MALA, "otra@example.com").status_code == 429

    assert contar(db, LoginAttempt) == MAX_LOGINS_PER_IP


def test_la_limpieza_no_toca_filas_vigentes(client, db):
    db.execute(
        text(
            "INSERT INTO login_attempts (email, failures, locked_until, last_attempt_at) VALUES "
            # bloqueo vigente, aunque el último intento sea antiguo
            "('bloqueado@example.com', 6, now() + interval '5 minutes', now() - interval '20 minutes'),"
            # fallos recientes
            "('reciente@example.com', 2, NULL, now() - interval '5 minutes')"
        )
    )
    db.execute(
        text(
            "INSERT INTO login_ip_attempts (ip, window_start, attempts) "
            "VALUES ('10.9.9.9', now() - interval '5 minutes', 3)"
        )
    )
    db.commit()

    entrar(client, MALA)

    db.rollback()
    correos = set(db.scalars(select(LoginAttempt.email)))
    assert {"bloqueado@example.com", "reciente@example.com"} <= correos
    assert db.get(LoginIpAttempt, "10.9.9.9").attempts == 3


@pytest.mark.parametrize("limpieza", [True, False], ids=["con limpieza", "sin limpieza"])
def test_una_fila_caducada_nunca_cambia_el_resultado(client, db, monkeypatch, limpieza):
    if not limpieza:
        monkeypatch.setattr(auth_routes, "purge_expired_attempts", lambda db: None)
    # El correo estuvo bloqueado y el bloqueo terminó hace tiempo; la IP tenía la ventana llena.
    db.execute(
        text(
            "INSERT INTO login_attempts (email, failures, locked_until, last_attempt_at) "
            "VALUES (:e, 5, now() - interval '10 minutes', now() - interval '25 minutes')"
        ),
        {"e": EMAIL},
    )
    db.execute(
        text(
            "INSERT INTO login_ip_attempts (ip, window_start, attempts) "
            "VALUES (:ip, now() - interval '20 minutes', 500)"
        ),
        {"ip": IP},
    )
    db.commit()

    assert entrar(client, MALA).status_code == 401
    assert entrar(client).status_code == 200

    assert fila_ip(db).attempts == 2
