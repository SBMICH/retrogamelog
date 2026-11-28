"""Búsqueda de juegos: filtros, texto sin acentos ni mayúsculas, orden e índice."""

from sqlalchemy import text

from app.api.routes.games import build_search_statement
from catalog_fakes import client, crear_consola, crear_juego, sin_red  # noqa: F401

GAMES = "/api/v1/games"


def titulos(client, consulta=""):
    respuesta = client.get(f"{GAMES}?{consulta}")
    assert respuesta.status_code == 200
    return [item["title"] for item in respuesta.json()["items"]]


def test_cada_resultado_trae_lo_necesario(db, client):
    consola = crear_consola(db, "Consola Uno")
    crear_juego(db, "Torre", consola, año=1993, icon_url="https://x.example/i.png")
    cuerpo = client.get(GAMES).json()  # público: sin token
    assert cuerpo["total"] == 1
    assert cuerpo["items"][0] == {
        "id": cuerpo["items"][0]["id"],
        "title": "Torre",
        "platform": {"id": consola.id, "name": "Consola Uno", "short_name": "Conso"},
        "release_year": 1993,
        "icon_url": "https://x.example/i.png",
    }


def test_q_no_distingue_mayusculas_ni_acentos(db, client):
    consola = crear_consola(db)
    for titulo in ["Cañón Espacial", "CANON de Fuego", "Aventura del Ñandú", "Otro"]:
        crear_juego(db, titulo, consola)
    assert titulos(client, "q=canon") == ["CANON de Fuego", "Cañón Espacial"]
    assert titulos(client, "q=CAÑÓN") == ["CANON de Fuego", "Cañón Espacial"]
    assert titulos(client, "q=nandu") == ["Aventura del Ñandú"]
    assert titulos(client, "q=ventura%20del") == ["Aventura del Ñandú"]  # parte del título
    assert titulos(client, "q=zzz") == []


def test_porcentaje_y_guion_bajo_son_texto(db, client):
    consola = crear_consola(db)
    for titulo in ["100% Héroe", "100 Héroes", "Rana_Saltarina", "RanaXSaltarina", r"Ruta\Larga"]:
        crear_juego(db, titulo, consola)
    assert titulos(client, "q=100%25") == ["100% Héroe"]
    assert titulos(client, "q=a_s") == ["Rana_Saltarina"]
    assert titulos(client, "q=%25") == ["100% Héroe"]
    assert titulos(client, "q=_") == ["Rana_Saltarina"]
    assert titulos(client, "q=" + "%5C") == [r"Ruta\Larga"]


def test_q_vacio_o_de_espacios_no_filtra(db, client):
    consola = crear_consola(db)
    crear_juego(db, "A", consola)
    crear_juego(db, "B", consola)
    assert titulos(client, "q=") == ["A", "B"]
    assert titulos(client, "q=%20%20") == ["A", "B"]


def test_filtros_combinables(db, client):
    uno = crear_consola(db, "Uno", external_id="1")
    dos = crear_consola(db, "Dos", external_id="2")
    crear_juego(db, "A", uno, año=1990, generos=["Rol"])
    crear_juego(db, "B", uno, año=1991, generos=["Rol", "Aventura"])
    crear_juego(db, "C", dos, año=1991, generos=["Rol"])
    crear_juego(db, "Ab", dos, año=1991, generos=["Puzle"])
    rol = client.get("/api/v1/genres").json()["items"]
    rol_id = next(g["id"] for g in rol if g["name"] == "Rol")

    assert titulos(client, f"platform_id={uno.id}") == ["A", "B"]
    assert titulos(client, f"genre_id={rol_id}") == ["A", "B", "C"]
    assert titulos(client, "year=1991") == ["Ab", "B", "C"]
    assert titulos(client, f"year=1991&genre_id={rol_id}") == ["B", "C"]
    assert titulos(client, f"year=1991&genre_id={rol_id}&platform_id={dos.id}") == ["C"]
    assert titulos(client, f"q=b&year=1991&platform_id={uno.id}") == ["B"]
    assert titulos(client, "platform_id=99999") == []
    # El total cuenta juegos, no combinaciones: B tiene dos géneros y sale una vez.
    assert client.get(f"{GAMES}?platform_id={uno.id}").json()["total"] == 2


def test_orden_estable_por_titulo_y_paginas_sin_repetir(db, client):
    consola = crear_consola(db)
    for n in range(7):
        crear_juego(db, "Igual", consola)
    crear_juego(db, "Antes", consola)
    vistos = []
    for pagina in (1, 2, 3):
        cuerpo = client.get(f"{GAMES}?size=3&page={pagina}").json()
        vistos += [(i["title"], i["id"]) for i in cuerpo["items"]]
        assert cuerpo["total"] == 8
    assert vistos[0][0] == "Antes"
    assert len(set(vistos)) == 8
    assert vistos == sorted(vistos)


def test_parametros_invalidos_dan_422(client):
    consultas = ["year=abc", "year=0", "year=1949", "year=2101", "platform_id=0", "genre_id=-1"]
    for consulta in consultas + ["q=" + "a" * 101]:
        assert client.get(f"{GAMES}?{consulta}").status_code == 422, consulta
    # Los extremos del rango (los mismos que se aceptan al guardar el año) sí valen.
    assert client.get(f"{GAMES}?year=1950").status_code == 200
    assert client.get(f"{GAMES}?year=2100").status_code == 200


def test_q_con_caracteres_de_control_da_422_y_no_500(db, client):
    crear_juego(db, "Algo", crear_consola(db))
    for q in ["%00", "a%00b", "%0a", "%09", "%1f", "%7f", "%c2%85"]:
        respuesta = client.get(f"{GAMES}?q={q}")
        assert respuesta.status_code == 422, q
    # El texto normal, con acentos y símbolos, sigue valiendo.
    assert client.get(f"{GAMES}?q=al%C3%B1").status_code == 200


def test_comodines_de_anchura_completa_son_texto(db, client):
    """unaccent convierte ％, ＿ y ＼ en %, _ y \\: el escape va después de normalizar."""
    consola = crear_consola(db)
    for titulo in ["100% Héroe", "Rana_Saltarina", r"Ruta\Larga", "Otro juego", "Zeta"]:
        crear_juego(db, titulo, consola)
    assert titulos(client, "q=%EF%BC%85") == ["100% Héroe"]  # ％
    assert titulos(client, "q=%EF%BC%BF") == ["Rana_Saltarina"]  # ＿
    assert titulos(client, "q=%EF%BC%BC") == [r"Ruta\Larga"]  # ＼


def test_la_busqueda_usa_el_indice(db):
    """Con muchos juegos, el plan usa el índice GIN trigram y no recorre la tabla."""
    consola = crear_consola(db)
    db.execute(
        text(
            "INSERT INTO games (platform_id, title, source, external_id) "
            "SELECT :p, 'Juego ' || md5(g::text) || CASE WHEN g % 1000 = 0 THEN ' Cañón' ELSE '' END,'retroachievements', g::text "
            "FROM generate_series(1, 30000) AS g"
        ),
        {"p": consola.id},
    )
    db.commit()
    db.execute(text("ANALYZE games"))

    # Con parámetros reales, como los envía la API (no con el valor escrito en el SQL).
    sentencia = build_search_statement("CANON", None, None, None)
    compilada = sentencia.compile(dialect=db.get_bind().dialect)
    filas = db.connection().exec_driver_sql("EXPLAIN " + str(compilada), compilada.params)
    plan = "\n".join(fila[0] for fila in filas)
    print(plan)
    assert "ix_games_title_search" in plan
    assert "Seq Scan on games" not in plan
