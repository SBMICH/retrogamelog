"""Los hashes de contraseña simultáneos están limitados: cada uno usa 64 MiB y el servidor tiene 512 MB."""

import asyncio
import inspect
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import anyio
import anyio.to_thread
import httpx
import pytest

from app.core import security
from app.core.config import MAX_CONCURRENT_HASHES
from app.main import create_app


class HasherMedidor:
    """Sustituye al hasher real: cuenta cuántas llamadas están dentro a la vez."""

    def __init__(self):
        self.lock = threading.Lock()
        self.dentro = 0
        self.maximo = 0

    def _trabajar(self):
        with self.lock:
            self.dentro += 1
            self.maximo = max(self.maximo, self.dentro)
        time.sleep(0.05)
        with self.lock:
            self.dentro -= 1

    def hash(self, password):
        self._trabajar()
        return "hash"

    def verify(self, password_hash, password):
        self._trabajar()
        return True


@pytest.fixture
def medidor(monkeypatch):
    medidor = HasherMedidor()
    monkeypatch.setattr(security, "_hasher", medidor)
    return medidor


def test_el_limite_configurado_es_pequeno():
    assert 1 <= MAX_CONCURRENT_HASHES <= 3


@pytest.mark.parametrize("operacion", ["hash", "verify", "mezcla"])
def test_nunca_hay_mas_hashes_a_la_vez_que_el_limite(medidor, operacion):
    def una(i):
        if operacion == "hash" or (operacion == "mezcla" and i % 2):
            return security.hash_password("clave")
        return security.verify_password("hash", "clave")

    with ThreadPoolExecutor(12) as pool:
        resultados = list(pool.map(una, range(12)))

    assert len(resultados) == 12
    assert medidor.maximo == MAX_CONCURRENT_HASHES


def test_un_hash_que_falla_libera_su_turno(medidor, monkeypatch):
    def falla(password_hash, password):
        raise security.InvalidHashError()

    monkeypatch.setattr(medidor, "verify", falla)

    for _ in range(MAX_CONCURRENT_HASHES + 2):
        assert security.verify_password("no-es-un-hash", "clave") is False

    # Si los turnos no se liberaran, cada acquire agotaría su espera de 1 s y el test fallaría
    # en vez de colgarse.
    tomados = [security._hash_slots.acquire(timeout=1) for _ in range(MAX_CONCURRENT_HASHES)]
    for _ in tomados:
        security._hash_slots.release()
    assert all(tomados)


def test_health_es_una_corrutina():
    assert inspect.iscoroutinefunction(health_endpoint())


def health_endpoint():
    app = create_app()
    return next(r.endpoint for r in app.routes if getattr(r, "path", None) == "/health")


def test_health_responde_con_el_grupo_de_hilos_lleno_de_hashes_esperando_turno(monkeypatch):
    """Con todos los hilos esperando turno para un hash, /health sigue respondiendo."""
    monkeypatch.setattr(security, "_hasher", HasherMedidor())
    app = create_app()

    @app.get("/hash")
    def hash_sync() -> dict[str, str]:  # ruta síncrona: corre en el grupo de hilos, como /auth/login
        return {"hash": security.hash_password("clave")}

    @app.get("/health-sync")
    def health_sync() -> dict[str, str]:  # control: lo que pasaría si /health fuera síncrono
        return {"status": "ok"}

    async def escenario():
        anyio.to_thread.current_default_thread_limiter().total_tokens = 2
        tomados = [security._hash_slots.acquire(timeout=1) for _ in range(MAX_CONCURRENT_HASHES)]
        assert all(tomados)
        cliente = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t")
        async with cliente:
            esperando = [asyncio.create_task(cliente.get("/hash")) for _ in range(2)]
            await asyncio.sleep(0.3)  # los dos hilos del grupo ya están bloqueados en el semáforo
            try:
                respuesta = await asyncio.wait_for(cliente.get("/health"), timeout=2)
                assert respuesta.json() == {"status": "ok"}
                with pytest.raises(asyncio.TimeoutError):
                    await asyncio.wait_for(cliente.get("/health-sync"), timeout=0.5)
            finally:
                for _ in tomados:
                    security._hash_slots.release()
            assert all(r.status_code == 200 for r in await asyncio.gather(*esperando))

    anyio.run(escenario)


def test_los_parametros_de_argon2_no_cambian():
    # Los hashes ya guardados deben seguir valiendo: argon2id con los parámetros por defecto.
    hash_guardado = security.hash_password("retro-llave-42")

    assert hash_guardado.startswith("$argon2id$v=19$m=65536,t=3,p=4$")
    assert security.verify_password(hash_guardado, "retro-llave-42")
    assert not security.verify_password(hash_guardado, "otra-clave-77")
