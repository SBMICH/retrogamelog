"""Mi historial cronológico: listar, agregar a mano, corregir y borrar entradas (H6)."""

import logging
import traceback

import pytest
from sqlalchemy import func, select
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app.models import LogEntry
from app.services import user_games as servicio
from catalog_fakes import client, crear_consola, crear_juego, sesion, sin_red  # noqa: F401
from registro_fakes import (
    HISTORIAL,
    REGISTRO_JUEGOS,
    agregado,
    borrar_tras_el_commit,  # noqa: F401  (fixture)
    cambiar,
    detalle,
    entradas,
)
from datetime import date

HOY = date(2026, 6, 15)
MARCA = "NOTA-DE-HISTORIAL-71c2"


@pytest.fixture
def consola(db):
    return crear_consola(db, "Consola Uno", external_id="7")


@pytest.fixture
def juego(db, consola):
    return crear_juego(db, "Juego de prueba", consola)


@pytest.fixture
def hoy_fijo(monkeypatch):
    monkeypatch.setattr(servicio, "utc_today", lambda: HOY)


def ruta_nueva(registro_id):
    return f"{REGISTRO_JUEGOS}/{registro_id}/log"


def agregar_entrada(client, cabeceras, registro_id, **campos):
    return client.post(ruta_nueva(registro_id), json=campos, headers=cabeceras)


def entrada(client, cabeceras, registro_id, **campos) -> dict:
    respuesta = agregar_entrada(client, cabeceras, registro_id, **campos)
    assert respuesta.status_code == 201, respuesta.text
    return respuesta.json()


def ruta_entrada(entrada_id):
    return f"{HISTORIAL}/{entrada_id}"


def historial(client, cabeceras, **params):
    respuesta = client.get(HISTORIAL, params=params, headers=cabeceras)
    assert respuesta.status_code == 200, respuesta.text
    return respuesta.json()


# --- Sesión obligatoria --------------------------------------------------------------------------


@pytest.mark.parametrize(
    "metodo, ruta",
    [
        ("GET", HISTORIAL),
        ("POST", f"{REGISTRO_JUEGOS}/1/log"),
        ("PATCH", f"{HISTORIAL}/1"),
        ("DELETE", f"{HISTORIAL}/1"),
    ],
)
def test_todo_exige_sesion(client, metodo, ruta):
    assert client.request(metodo, ruta, json={} if metodo in ("POST", "PATCH") else None).status_code == 401


# --- Entradas manuales ---------------------------------------------------------------------------


@pytest.mark.parametrize("tipo", ["started", "completed", "dropped", "replayed", "note"])
def test_se_permiten_los_cinco_tipos_y_no_cambian_el_estado(client, juego, tipo):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id, "backlog")

    respuesta = agregar_entrada(
        client, cabeceras, registro["id"], kind=tipo, entry_date="2023-04-05", note="a mano"
    )

    assert respuesta.status_code == 201
    cuerpo = respuesta.json()
    assert (cuerpo["kind"], cuerpo["entry_date"], cuerpo["note"]) == (tipo, "2023-04-05", "a mano")
    assert cuerpo["user_game_id"] == registro["id"]
    assert cuerpo["game"]["title"] == "Juego de prueba"
    assert cuerpo["game"]["platform"]["name"] == "Consola Uno"
    assert set(cuerpo) == {"id", "kind", "entry_date", "note", "created_at", "user_game_id", "game"}
    # El estado no cambió y la entrada está en el detalle.
    despues = detalle(client, cabeceras, registro["id"]).json()
    assert despues["status"] == "backlog"
    assert entradas(client, cabeceras, registro["id"]) == [(tipo, "2023-04-05")]


def test_sin_fecha_se_usa_la_de_hoy(client, juego, hoy_fijo):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id)

    cuerpo = entrada(client, cabeceras, registro["id"], kind="note", note="hoy")

    assert cuerpo["entry_date"] == "2026-06-15"


def test_una_entrada_manual_no_cambia_calificacion_ni_prioridad_ni_toca_el_juego(client, juego):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id, "playing", rating=7, priority=2)

    entrada(client, cabeceras, registro["id"], kind="replayed")

    despues = detalle(client, cabeceras, registro["id"]).json()
    assert (despues["rating"], despues["priority"], despues["status"]) == (7, 2, "playing")
    assert despues["updated_at"] == registro["updated_at"]


@pytest.mark.parametrize(
    "campos",
    [
        {},
        {"kind": "otro"},
        {"kind": "note", "entry_date": "ayer"},
        {"kind": "note", "note": "x" * 5001},
        {"kind": "note", "note": "nulo \x00"},
        {"kind": "note", "sorpresa": 1},
        {"kind": "note", "user_game_id": 1},
    ],
)
def test_entrada_manual_invalida_es_422(client, juego, db, campos):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id)

    assert agregar_entrada(client, cabeceras, registro["id"], **campos).status_code == 422
    assert db.scalar(select(func.count()).select_from(LogEntry)) == 0


def test_la_nota_de_5000_caracteres_cabe(client, juego):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id)
    assert entrada(client, cabeceras, registro["id"], kind="note", note="é" * 5000)["note"] == "é" * 5000


def test_agregar_entrada_a_un_juego_que_no_existe_es_404(client):
    cabeceras = sesion(client)
    assert agregar_entrada(client, cabeceras, 999999, kind="note").status_code == 404
    assert agregar_entrada(client, cabeceras, 0, kind="note").status_code == 422


# --- Regla de fechas -----------------------------------------------------------------------------


def test_fechas_del_historial_hasta_manana_incluido(client, juego, hoy_fijo):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id)
    pedir = lambda fecha: agregar_entrada(  # noqa: E731
        client, cabeceras, registro["id"], kind="note", entry_date=fecha
    ).status_code

    assert pedir("1990-01-01") == 201
    assert pedir("2026-06-15") == 201
    assert pedir("2026-06-16") == 201
    assert pedir("2026-06-17") == 422


def test_al_corregir_la_fecha_rige_la_misma_regla(client, juego, hoy_fijo):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id)
    creada = entrada(client, cabeceras, registro["id"], kind="note", entry_date="2020-01-01")

    def corregir(fecha):
        return client.patch(ruta_entrada(creada["id"]), json={"entry_date": fecha}, headers=cabeceras)

    assert corregir("2026-06-17").status_code == 422
    assert corregir("2026-06-16").status_code == 200
    assert corregir("1999-12-31").status_code == 200


# --- Listado -------------------------------------------------------------------------------------


@pytest.fixture
def con_historial(client, db, consola):
    """Ana con dos juegos y varias entradas, algunas el mismo día."""
    cabeceras = sesion(client)
    uno = agregado(client, cabeceras, crear_juego(db, "Uno", consola).id, "backlog")
    dos = agregado(client, cabeceras, crear_juego(db, "Dos", consola).id, "backlog")
    creadas = [
        entrada(client, cabeceras, uno["id"], kind="started", entry_date="2022-01-10"),
        entrada(client, cabeceras, dos["id"], kind="started", entry_date="2022-03-01"),
        entrada(client, cabeceras, uno["id"], kind="completed", entry_date="2022-03-01"),
        entrada(client, cabeceras, dos["id"], kind="note", entry_date="2021-12-31", note="vieja"),
        entrada(client, cabeceras, uno["id"], kind="replayed", entry_date="2023-05-05"),
    ]
    return cabeceras, uno, dos, creadas


def test_el_historial_va_de_lo_mas_reciente_a_lo_mas_antiguo_con_orden_estable(client, con_historial):
    cabeceras, _, _, creadas = con_historial
    ids = {e["note"] or e["kind"] + e["entry_date"]: e["id"] for e in creadas}

    cuerpo = historial(client, cabeceras)

    assert cuerpo["total"] == 5
    fechas = [(e["entry_date"], e["kind"]) for e in cuerpo["items"]]
    assert fechas == [
        ("2023-05-05", "replayed"),
        ("2022-03-01", "completed"),  # misma fecha: la creada después va antes
        ("2022-03-01", "started"),
        ("2022-01-10", "started"),
        ("2021-12-31", "note"),
    ]
    assert [e["id"] for e in cuerpo["items"]][1] > [e["id"] for e in cuerpo["items"]][2]
    assert ids  # las entradas existen


def test_cada_entrada_trae_el_juego_y_su_consola(client, con_historial):
    cabeceras, uno, _, _ = con_historial

    primera = historial(client, cabeceras)["items"][0]

    assert primera["user_game_id"] == uno["id"]
    assert primera["game"]["title"] == "Uno"
    assert primera["game"]["platform"] == {"id": uno["game"]["platform"]["id"],
                                           "name": "Consola Uno", "short_name": "Conso"}


def test_las_paginas_del_historial_no_repiten_ni_se_saltan_entradas(client, con_historial):
    cabeceras, _, _, _ = con_historial
    completo = [e["id"] for e in historial(client, cabeceras, size=100)["items"]]

    por_paginas = []
    for pagina in (1, 2, 3):
        por_paginas += [e["id"] for e in historial(client, cabeceras, size=2, page=pagina)["items"]]

    assert por_paginas == completo
    assert historial(client, cabeceras, size=2, page=3)["total"] == 5


def test_filtros_de_fecha_incluyen_los_extremos(client, con_historial):
    cabeceras, _, _, _ = con_historial

    def fechas(**params):
        return [e["entry_date"] for e in historial(client, cabeceras, **params)["items"]]

    assert fechas(**{"from": "2022-03-01"}) == ["2023-05-05", "2022-03-01", "2022-03-01"]
    assert fechas(to="2022-01-10") == ["2022-01-10", "2021-12-31"]
    assert fechas(**{"from": "2022-01-10", "to": "2022-03-01"}) == [
        "2022-03-01", "2022-03-01", "2022-01-10",
    ]
    assert fechas(**{"from": "2024-01-01"}) == []
    # `from` posterior a `to` no es un error: simplemente no hay entradas.
    assert fechas(**{"from": "2023-01-01", "to": "2022-01-01"}) == []


def test_filtro_por_tipo_y_combinado(client, con_historial):
    cabeceras, _, _, _ = con_historial

    tipos = lambda **p: [e["kind"] for e in historial(client, cabeceras, **p)["items"]]  # noqa: E731

    assert tipos(kind="started") == ["started", "started"]
    assert tipos(kind="note") == ["note"]
    assert tipos(kind="started", to="2022-02-01") == ["started"]
    for malos in ({"kind": "otro"}, {"from": "ayer"}, {"to": "2022-13-45"}):
        assert client.get(HISTORIAL, params=malos, headers=cabeceras).status_code == 422


def test_el_historial_solo_muestra_lo_mio(client, con_historial, db, consola):
    cabeceras, _, _, _ = con_historial
    beto = sesion(client, "beto")
    ajeno = agregado(client, beto, crear_juego(db, "De Beto", consola).id)
    entrada(client, beto, ajeno["id"], kind="note", entry_date="2024-01-01", note=MARCA)

    ana = historial(client, cabeceras, size=100)
    del_beto = historial(client, beto)

    assert ana["total"] == 5
    assert MARCA not in str(ana)
    assert [e["note"] for e in del_beto["items"]] == [MARCA]
    assert del_beto["total"] == 1


# --- Corregir ------------------------------------------------------------------------------------


def test_corregir_fecha_y_nota_sin_cambiar_el_estado_del_juego(client, juego):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id, "playing", status_date="2020-01-01")
    inicial = detalle(client, cabeceras, registro["id"]).json()["log"][0]

    respuesta = client.patch(
        ruta_entrada(inicial["id"]),
        json={"entry_date": "2019-12-25", "note": "empecé antes"},
        headers=cabeceras,
    )

    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert (cuerpo["entry_date"], cuerpo["note"], cuerpo["kind"]) == ("2019-12-25", "empecé antes", "started")
    assert cuerpo["game"]["title"] == "Juego de prueba"
    despues = detalle(client, cabeceras, registro["id"]).json()
    assert despues["status"] == "playing"
    assert despues["updated_at"] == registro["updated_at"]


def test_corregir_solo_cambia_los_campos_enviados(client, juego):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id)
    creada = entrada(client, cabeceras, registro["id"], kind="note", entry_date="2020-02-02", note="n")

    solo_fecha = client.patch(ruta_entrada(creada["id"]), json={"entry_date": "2020-03-03"}, headers=cabeceras).json()
    solo_nota = client.patch(ruta_entrada(creada["id"]), json={"note": "otra"}, headers=cabeceras).json()
    sin_nada = client.patch(ruta_entrada(creada["id"]), json={}, headers=cabeceras).json()

    assert (solo_fecha["entry_date"], solo_fecha["note"]) == ("2020-03-03", "n")
    assert (solo_nota["entry_date"], solo_nota["note"]) == ("2020-03-03", "otra")
    assert sin_nada == solo_nota


def test_note_null_borra_la_nota(client, juego):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id)
    creada = entrada(client, cabeceras, registro["id"], kind="note", note="algo")

    cuerpo = client.patch(ruta_entrada(creada["id"]), json={"note": None}, headers=cabeceras).json()

    assert cuerpo["note"] is None


@pytest.mark.parametrize(
    "campos",
    [
        {"entry_date": None},
        {"entry_date": "nunca"},
        {"note": "x" * 5001},
        {"note": "nulo \x00"},
        {"kind": "completed"},
        {"user_game_id": 2},
        {"id": 9},
    ],
)
def test_correccion_invalida_es_422_y_no_cambia_nada(client, juego, campos):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id)
    creada = entrada(client, cabeceras, registro["id"], kind="note", entry_date="2020-02-02", note="n")

    respuesta = client.patch(ruta_entrada(creada["id"]), json=campos, headers=cabeceras)

    assert respuesta.status_code == 422
    assert historial(client, cabeceras)["items"][0] == creada


def test_corregir_algo_que_no_existe_es_404(client):
    cabeceras = sesion(client)
    assert client.patch(ruta_entrada(999999), json={"note": "x"}, headers=cabeceras).status_code == 404
    assert client.patch(ruta_entrada(0), json={"note": "x"}, headers=cabeceras).status_code == 422


# --- Borrar --------------------------------------------------------------------------------------


def test_borrar_una_entrada_no_cambia_el_estado_del_juego(client, juego):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id, "completed", status_date="2020-01-01")
    terminada = detalle(client, cabeceras, registro["id"]).json()["log"][0]

    respuesta = client.delete(ruta_entrada(terminada["id"]), headers=cabeceras)

    assert respuesta.status_code == 204
    assert respuesta.content == b""
    despues = detalle(client, cabeceras, registro["id"]).json()
    assert despues["status"] == "completed"
    assert despues["log"] == []
    assert despues["updated_at"] == registro["updated_at"]
    assert client.delete(ruta_entrada(terminada["id"]), headers=cabeceras).status_code == 404


def test_borrar_y_volver_a_cambiar_el_estado_se_comporta_como_antes(client, juego):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id, "completed", status_date="2020-01-01")
    client.delete(ruta_entrada(detalle(client, cabeceras, registro["id"]).json()["log"][0]["id"]),
                  headers=cabeceras)

    cambiar(client, cabeceras, registro["id"], status="playing", status_date="2021-01-01")

    # La tabla depende del estado actual (terminado), no de las entradas que queden.
    assert entradas(client, cabeceras, registro["id"]) == [("replayed", "2021-01-01")]


# --- Lo ajeno es 404 -----------------------------------------------------------------------------


def test_un_usuario_no_toca_el_historial_de_otro(client, juego, db):
    ana, beto = sesion(client, "ana"), sesion(client, "beto")
    registro = agregado(client, ana, juego.id, "backlog")
    de_ana = entrada(client, ana, registro["id"], kind="note", entry_date="2020-02-02", note=MARCA)

    agregar = agregar_entrada(client, beto, registro["id"], kind="note", note="intruso")
    corregir = client.patch(ruta_entrada(de_ana["id"]), json={"note": "intruso", "entry_date": "2000-01-01"}, headers=beto)
    borrar = client.delete(ruta_entrada(de_ana["id"]), headers=beto)

    assert (agregar.status_code, corregir.status_code, borrar.status_code) == (404, 404, 404)
    assert MARCA not in agregar.text + corregir.text + borrar.text
    assert historial(client, ana)["items"] == [de_ana]
    assert historial(client, beto)["total"] == 0
    db.expire_all()
    assert db.scalar(select(func.count()).select_from(LogEntry)) == 1


def test_el_404_de_una_entrada_ajena_es_igual_al_de_una_inexistente(client, juego):
    ana, beto = sesion(client, "ana"), sesion(client, "beto")
    registro = agregado(client, ana, juego.id)
    de_ana = entrada(client, ana, registro["id"], kind="note")

    ajena = client.delete(ruta_entrada(de_ana["id"]), headers=beto)
    inexistente = client.delete(ruta_entrada(999999), headers=beto)

    assert ajena.status_code == inexistente.status_code == 404
    assert ajena.json() == inexistente.json()


# --- Las notas no se filtran ---------------------------------------------------------------------


def test_agregar_entrada_responde_201_aunque_borren_el_juego_justo_despues_del_commit(
    client, juego, borrar_tras_el_commit
):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id)
    borrar_tras_el_commit()

    respuesta = agregar_entrada(client, cabeceras, registro["id"], kind="note", note="hola")

    assert respuesta.status_code == 201
    assert respuesta.json()["game"]["title"] == "Juego de prueba"


def test_corregir_entrada_responde_200_aunque_borren_el_juego_justo_despues_del_commit(
    client, juego, borrar_tras_el_commit
):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id)
    creada = entrada(client, cabeceras, registro["id"], kind="note", note="antes")
    borrar_tras_el_commit()

    respuesta = client.patch(ruta_entrada(creada["id"]), json={"note": "despues"}, headers=cabeceras)

    assert respuesta.status_code == 200
    assert respuesta.json()["note"] == "despues"


FECHAS_LAXAS = [0, 1704067200, 20240302, "2020-01-01T00:00:00", "2020-01-01 ", "20200101", True, [], {}]


@pytest.mark.parametrize("fecha", FECHAS_LAXAS)
def test_solo_se_acepta_la_fecha_aaaa_mm_dd(client, juego, db, fecha):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id)
    creada = entrada(client, cabeceras, registro["id"], kind="note", entry_date="2020-02-02")

    nueva = agregar_entrada(client, cabeceras, registro["id"], kind="note", entry_date=fecha)
    corregida = client.patch(ruta_entrada(creada["id"]), json={"entry_date": fecha}, headers=cabeceras)

    assert (nueva.status_code, corregida.status_code) == (422, 422)
    assert historial(client, cabeceras)["items"] == [creada]


def test_una_nota_vacia_del_historial_se_guarda_como_sin_nota(client, juego):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id)

    creada = entrada(client, cabeceras, registro["id"], kind="note", note="")
    assert creada["note"] is None

    con_nota = entrada(client, cabeceras, registro["id"], kind="note", note="algo")
    corregida = client.patch(ruta_entrada(con_nota["id"]), json={"note": ""}, headers=cabeceras).json()
    assert corregida["note"] is None


@pytest.fixture
def flush_con_error(monkeypatch):
    """Hace que el próximo guardado con cambios pendientes falle como lo haría PostgreSQL.

    log_entries no tiene restricciones alcanzables desde la API, así que se simula el error que
    PostgreSQL daría al rechazar la fila: su mensaje incluye la fila, con la nota dentro.
    """
    estado = {"armado": False}
    original = Session.flush

    def flush(self, *argumentos, **opciones):
        if estado["armado"] and (self.new or self.dirty):
            estado["armado"] = False
            raise DBAPIError(
                "INSERT INTO log_entries ...",
                None,
                Exception(f"DETAIL:  Failing row contains (1, 2, note, 2024-01-01, {MARCA})"),
            )
        return original(self, *argumentos, **opciones)

    monkeypatch.setattr(Session, "flush", flush)

    def armar():
        estado["armado"] = True

    return armar


def sin_marca(error, caplog):
    assert MARCA not in str(error.value) + repr(error.value)
    assert MARCA not in "".join(traceback.format_exception(error.value))
    assert MARCA not in caplog.text


def test_un_error_de_la_base_no_filtra_la_nota_al_agregar_una_entrada(
    client, juego, flush_con_error, caplog
):
    caplog.set_level(logging.DEBUG)
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id)
    flush_con_error()

    with pytest.raises(servicio.StorageError) as error:
        agregar_entrada(client, cabeceras, registro["id"], kind="note", note=MARCA)

    sin_marca(error, caplog)
    assert entradas(client, cabeceras, registro["id"]) == []  # nada quedó a medias


def test_un_error_de_la_base_no_filtra_la_nota_al_corregir_una_entrada(
    client, juego, flush_con_error, caplog
):
    caplog.set_level(logging.DEBUG)
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id)
    creada = entrada(client, cabeceras, registro["id"], kind="note", note="antes")
    flush_con_error()

    with pytest.raises(servicio.StorageError) as error:
        client.patch(ruta_entrada(creada["id"]), json={"note": MARCA}, headers=cabeceras)

    sin_marca(error, caplog)
    assert historial(client, cabeceras)["items"] == [creada]


def test_un_422_no_repite_la_nota_del_historial(client, juego):
    cabeceras = sesion(client)
    registro = agregado(client, cabeceras, juego.id)
    creada = entrada(client, cabeceras, registro["id"], kind="note")

    respuestas = [
        agregar_entrada(client, cabeceras, registro["id"], kind="note", note=MARCA + "x" * 5000),
        agregar_entrada(client, cabeceras, registro["id"], kind="otro", note=MARCA),
        client.patch(ruta_entrada(creada["id"]), json={"note": MARCA + "x" * 5000}, headers=cabeceras),
        client.patch(ruta_entrada(creada["id"]), json={"note": MARCA, "entry_date": "x"}, headers=cabeceras),
        client.patch(ruta_entrada(creada["id"]), json={"note": MARCA + "\x00"}, headers=cabeceras),
    ]

    for respuesta in respuestas:
        assert respuesta.status_code == 422
        assert MARCA not in respuesta.text
