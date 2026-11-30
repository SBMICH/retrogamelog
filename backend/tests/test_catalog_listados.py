"""Listados públicos del catálogo y paginación común."""

import pytest
from catalog_fakes import client, sin_red  # noqa: F401

from app.models import DeviceModel, Emulator, Genre, Platform

LISTADOS = ["/platforms", "/genres", "/device-models", "/emulators"]


def url(ruta):
    return f"/api/v1{ruta}"


def test_listados_publicos_y_ordenados_por_nombre(db, client):
    db.add_all(
        [Platform(name="Zeta"), Platform(name="Alfa"), Platform(name="Medio")]
        + [Genre(name="Rol"), Genre(name="Acción")]
        + [DeviceModel(brand="B", name="Beta"), DeviceModel(brand="A", name="Alfa")]
        + [Emulator(name="Y emu"), Emulator(name="X emu")]
    )
    db.commit()

    nombres = {
        "/platforms": ["Alfa", "Medio", "Zeta"],
        "/genres": ["Acción", "Rol"],
        "/device-models": ["Alfa", "Beta"],
        "/emulators": ["X emu", "Y emu"],
    }
    for ruta, esperado in nombres.items():
        respuesta = client.get(url(ruta))  # sin token: son públicos
        assert respuesta.status_code == 200, ruta
        cuerpo = respuesta.json()
        assert [item["name"] for item in cuerpo["items"]] == esperado, ruta
        assert (cuerpo["total"], cuerpo["page"], cuerpo["size"]) == (len(esperado), 1, 20)


def test_las_consolas_no_exponen_la_fuente(db, client):
    db.add(Platform(name="Alfa", source="retroachievements", external_id="3"))
    db.commit()
    item = client.get(url("/platforms")).json()["items"][0]
    assert set(item) == {"id", "name", "short_name", "manufacturer"}


@pytest.mark.parametrize("ruta", LISTADOS + ["/games"])
def test_paginacion_fuera_de_rango_da_422(client, ruta):
    for consulta in ["page=0", "page=-1", "size=0", "size=101", "page=x", "size=1000000"]:
        assert client.get(url(ruta) + "?" + consulta).status_code == 422, consulta


def test_paginacion_por_paginas(db, client):
    db.add_all([Emulator(name=f"Emulador {n:02d}") for n in range(25)])
    db.commit()

    primera = client.get(url("/emulators")).json()
    assert (primera["total"], primera["page"], primera["size"], len(primera["items"])) == (25, 1, 20, 20)

    segunda = client.get(url("/emulators?page=2&size=20")).json()
    assert [i["name"] for i in segunda["items"]] == [f"Emulador {n:02d}" for n in range(20, 25)]

    vacia = client.get(url("/emulators?page=9&size=20")).json()
    assert vacia["items"] == [] and vacia["total"] == 25

    maxima = client.get(url("/emulators?size=100")).json()
    assert len(maxima["items"]) == 25 and maxima["size"] == 100
