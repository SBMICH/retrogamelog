import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type Call,
  deferred,
  gameItem,
  json,
  logEntry,
  mockApi,
  networkDown,
  open,
  page,
  signIn,
  silenceConsole,
  unauthorizedResponse,
  userGameDetail,
  userGameItem,
} from "./test/api";

const PLATFORMS = page([{ id: 4, name: "Game Boy", short_name: "GB", manufacturer: "Nintendo" }]);
const NOTE_LABEL = "Tu nota (solo la ves tú)";

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.location.hash = "";
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Routes = Record<string, (call: Call) => Response | undefined | Promise<Response>>;

function detailApi(extra: Routes = {}, detail: Record<string, unknown> = userGameDetail(7)) {
  const state = { detail };
  const api = mockApi({
    "GET /api/v1/me/games/7": () => json(200, state.detail),
    // La sección "Cómo corrió" pide mis dispositivos y los emuladores.
    "GET /api/v1/me/devices": () => json(200, page([])),
    "GET /api/v1/emulators": () => json(200, page([])),
    "PATCH /api/v1/me/games/7": ({ body }) => {
      state.detail = { ...state.detail, ...body };
      return json(200, state.detail);
    },
    ...extra,
  });
  return { api, state };
}

describe("detalle: los borradores no se pierden al guardar otra sección", () => {
  it("lo escrito en la nota sigue tras calificar", async () => {
    signIn();
    detailApi();
    open("#/mi-registro/7");
    const box = await screen.findByLabelText(NOTE_LABEL);
    fireEvent.change(box, { target: { value: "sin guardar todavía" } });
    fireEvent.click(screen.getByRole("button", { name: "Calificar con 4 estrellas" }));
    expect(await screen.findByText("4 de 5")).toBeInTheDocument();
    expect(screen.getByLabelText(NOTE_LABEL)).toHaveValue("sin guardar todavía");
  });

  it("el estado y la fecha elegidos sin enviar siguen tras cambiar la prioridad", async () => {
    signIn();
    detailApi();
    open("#/mi-registro/7");
    await screen.findByText("Estado: Jugando");
    fireEvent.change(screen.getByLabelText("Estado"), { target: { value: "dropped" } });
    fireEvent.change(screen.getByLabelText("Fecha del cambio (opcional)"), {
      target: { value: "2026-11-05" },
    });
    fireEvent.change(screen.getByLabelText("Prioridad"), { target: { value: "2" } });
    await waitFor(() => expect(screen.getByLabelText("Prioridad")).toHaveValue("2"));
    expect(screen.getByLabelText("Estado")).toHaveValue("dropped");
    expect(screen.getByLabelText("Fecha del cambio (opcional)")).toHaveValue("2026-11-05");
  });

  it("guardar el estado vacía su fecha pero no toca la nota escrita", async () => {
    signIn();
    detailApi();
    open("#/mi-registro/7");
    const box = await screen.findByLabelText(NOTE_LABEL);
    fireEvent.change(box, { target: { value: "borrador" } });
    fireEvent.change(screen.getByLabelText("Estado"), { target: { value: "completed" } });
    fireEvent.change(screen.getByLabelText("Fecha del cambio (opcional)"), {
      target: { value: "2026-11-05" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Cambiar estado" }));
    await screen.findByText("Estado: Terminado");
    expect(screen.getByLabelText("Fecha del cambio (opcional)")).toHaveValue("");
    expect(screen.getByLabelText(NOTE_LABEL)).toHaveValue("borrador");
  });
});

describe("detalle: secciones ocupadas y respuestas fuera de orden", () => {
  it("una respuesta vieja no pisa a una más nueva y las secciones se guardan por separado", async () => {
    signIn();
    const slowRating = deferred();
    const base = userGameDetail(7);
    const { api } = detailApi({
      "PATCH /api/v1/me/games/7": ({ body }) =>
        body && "rating" in body
          ? slowRating.promise
          : json(200, { ...base, rating: 6, priority: body!.priority }),
    });
    open("#/mi-registro/7");
    await screen.findByText("Sin calificar");

    // La calificación queda en vuelo; mientras tanto la prioridad se puede guardar.
    fireEvent.click(screen.getByRole("button", { name: "Calificar con 3 estrellas" }));
    fireEvent.change(screen.getByLabelText("Prioridad"), { target: { value: "1" } });
    await waitFor(() => expect(screen.getByLabelText("Prioridad")).toHaveValue("1"));
    expect(api.count("PATCH", "/api/v1/me/games/7")).toBe(2);

    // Llega tarde la respuesta antigua (todavía con prioridad vacía): no debe pisar la nueva.
    slowRating.resolve(json(200, { ...base, rating: 6, priority: null }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByLabelText("Prioridad")).toHaveValue("1");
    expect(screen.getByText("3 de 5")).toBeInTheDocument();
  });
});

describe("detalle: el foco no se pierde mientras se guarda", () => {
  it("las estrellas y la prioridad usan aria-disabled y conservan el foco", async () => {
    signIn();
    const slow = deferred();
    detailApi({ "PATCH /api/v1/me/games/7": () => slow.promise });
    open("#/mi-registro/7");
    await screen.findByText("Sin calificar");
    const star = screen.getByRole("button", { name: "Calificar con 2 estrellas" });
    star.focus();
    fireEvent.click(star);
    await waitFor(() => expect(star).toHaveAttribute("aria-disabled", "true"));
    expect(star).not.toBeDisabled();
    expect(document.activeElement).toBe(star);

    // Un segundo clic mientras guarda se ignora.
    fireEvent.click(screen.getByRole("button", { name: "Calificar con 3 estrellas" }));
    slow.resolve(json(200, { ...userGameDetail(7), rating: 4 }));
    await screen.findByText("2 de 5");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Calificar con 2 estrellas" }));
  });

  it("la prioridad tampoco se deshabilita mientras guarda", async () => {
    signIn();
    const slow = deferred();
    detailApi({ "PATCH /api/v1/me/games/7": () => slow.promise });
    open("#/mi-registro/7");
    const select = await screen.findByLabelText("Prioridad");
    select.focus();
    fireEvent.change(select, { target: { value: "3" } });
    await waitFor(() => expect(select).toHaveAttribute("aria-disabled", "true"));
    expect(select).not.toBeDisabled();
    expect(document.activeElement).toBe(select);
    slow.resolve(json(200, { ...userGameDetail(7), priority: 3 }));
    await waitFor(() => expect(select).not.toHaveAttribute("aria-disabled"));
  });

  it("la confirmación enfoca confirmar al abrir y el botón original al cancelar", async () => {
    signIn();
    detailApi();
    open("#/mi-registro/7");
    fireEvent.click(await screen.findByRole("button", { name: "Quitar de mi registro" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Sí, quitar" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Quitar de mi registro" }),
      ),
    );
  });
});

describe("detalle: el historial se guarda aunque falle el refresco", () => {
  it("vacía el formulario, avisa y ofrece recargar la lista", async () => {
    signIn();
    let detailCalls = 0;
    const fresh = userGameDetail(7, {
      log: [logEntry(5, "note", "2026-11-25", "Nueva"), logEntry(1, "started", "2026-11-01")],
    });
    const { api } = detailApi({
      "GET /api/v1/me/games/7": () =>
        ++detailCalls === 1
          ? json(200, userGameDetail(7))
          : detailCalls === 2
            ? networkDown()
            : json(200, fresh),
      "POST /api/v1/me/games/7/log": () =>
        json(201, { ...logEntry(5, "note", "2026-11-25", "Nueva"), user_game_id: 7, game: gameItem(107, "x") }),
    });
    open("#/mi-registro/7");
    const note = await screen.findByLabelText("Nota (opcional)");
    fireEvent.change(note, { target: { value: "Nueva" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar entrada" }));

    expect(await screen.findByText("Guardado, pero no se pudo actualizar la lista.")).toBeInTheDocument();
    expect(api.count("POST", "/api/v1/me/games/7/log")).toBe(1);
    expect(screen.getByLabelText("Nota (opcional)")).toHaveValue("");

    fireEvent.click(screen.getByRole("button", { name: "Recargar la lista" }));
    expect(await screen.findByText("Nueva", { selector: "p" })).toBeInTheDocument();
    expect(screen.queryByText(/Guardado, pero/)).toBeNull();
  });

  it("al corregir una entrada cierra la edición aunque falle el refresco", async () => {
    signIn();
    let detailCalls = 0;
    detailApi({
      "GET /api/v1/me/games/7": () =>
        ++detailCalls === 1 ? json(200, userGameDetail(7)) : networkDown(),
      "PATCH /api/v1/me/log/1": () =>
        json(200, { ...logEntry(1, "started", "2026-11-03"), user_game_id: 7, game: gameItem(107, "x") }),
    });
    open("#/mi-registro/7");
    fireEvent.click(await screen.findByRole("button", { name: "Corregir" }));
    fireEvent.change(screen.getByLabelText(/Fecha de la entrada/), { target: { value: "2026-11-03" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await screen.findByText("Guardado, pero no se pudo actualizar la lista.");
    expect(screen.queryByRole("button", { name: "Guardar cambios" })).toBeNull();
  });
});

describe("detalle: 401 y errores de red en las acciones", () => {
  it.each([
    ["el estado", async () => fireEvent.click(screen.getByRole("button", { name: "Cambiar estado" }))],
    ["la calificación", async () => fireEvent.click(screen.getByRole("button", { name: "Calificar con 2 estrellas" }))],
    ["la prioridad", async () => fireEvent.change(screen.getByLabelText("Prioridad"), { target: { value: "1" } })],
    ["la nota", async () => fireEvent.click(screen.getByRole("button", { name: "Guardar nota" }))],
    ["agregar una entrada", async () => fireEvent.click(screen.getByRole("button", { name: "Agregar entrada" }))],
    ["corregir una entrada", async () => {
      fireEvent.click(screen.getByRole("button", { name: "Corregir" }));
      fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    }],
    ["borrar una entrada", async () => {
      fireEvent.click(screen.getByRole("button", { name: "Borrar entrada" }));
      fireEvent.click(screen.getByRole("button", { name: "Sí, borrar" }));
    }],
    ["quitar el juego", async () => {
      fireEvent.click(screen.getByRole("button", { name: "Quitar de mi registro" }));
      fireEvent.click(screen.getByRole("button", { name: "Sí, quitar" }));
    }],
  ])("un 401 al tocar %s borra el token y lleva a iniciar sesión", async (_name, act) => {
    signIn();
    detailApi({
      "PATCH /api/v1/me/games/7": () => unauthorizedResponse(),
      "POST /api/v1/me/games/7/log": () => unauthorizedResponse(),
      "PATCH /api/v1/me/log/1": () => unauthorizedResponse(),
      "DELETE /api/v1/me/log/1": () => unauthorizedResponse(),
      "DELETE /api/v1/me/games/7": () => unauthorizedResponse(),
    });
    open("#/mi-registro/7");
    await screen.findByText("Estado: Jugando");
    await act();
    await waitFor(() => expect(window.location.hash).toBe("#/entrar"));
    expect(window.sessionStorage.getItem("rgl.token")).toBeNull();
  });

  it("un fallo de red al guardar la nota avisa y conserva lo escrito", async () => {
    signIn();
    detailApi({ "PATCH /api/v1/me/games/7": () => networkDown() });
    open("#/mi-registro/7");
    const box = await screen.findByLabelText(NOTE_LABEL);
    fireEvent.change(box, { target: { value: "mi texto" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar nota" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo contactar con el servidor");
    expect(box).toHaveValue("mi texto");
  });

  it("un fallo de red al quitar el juego avisa y se queda", async () => {
    signIn();
    detailApi({ "DELETE /api/v1/me/games/7": () => networkDown() });
    open("#/mi-registro/7");
    fireEvent.click(await screen.findByRole("button", { name: "Quitar de mi registro" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, quitar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo contactar con el servidor");
    expect(window.location.hash).toBe("#/mi-registro/7");
  });
});

describe("errores de red al cargar cada pantalla", () => {
  it("Mi registro avisa y permite reintentar", async () => {
    signIn();
    let calls = 0;
    mockApi({
      "GET /api/v1/platforms": () => json(200, PLATFORMS),
      "GET /api/v1/me/games": () =>
        ++calls === 1 ? networkDown() : json(200, page([userGameItem(1, "Tetris")])),
    });
    open("#/mi-registro");
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo contactar con el servidor");
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("Tetris")).toBeInTheDocument();
  });

  it("Mi registro avisa junto a los filtros si falla la lista de consolas", async () => {
    signIn();
    mockApi({
      "GET /api/v1/platforms": () => json(500, { detail: "fallo" }),
      "GET /api/v1/me/games": () => json(200, page([])),
    });
    open("#/mi-registro");
    expect(await screen.findByText(/No se pudo cargar la lista de consolas/)).toBeInTheDocument();
  });

  it("el detalle avisa y permite reintentar", async () => {
    signIn();
    let calls = 0;
    mockApi({
      "GET /api/v1/me/games/7": () => (++calls === 1 ? networkDown() : json(200, userGameDetail(7))),
    });
    open("#/mi-registro/7");
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo contactar con el servidor");
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("Estado: Jugando")).toBeInTheDocument();
  });

  it("el historial avisa y permite reintentar", async () => {
    signIn();
    let calls = 0;
    mockApi({
      "GET /api/v1/me/log": () => (++calls === 1 ? networkDown() : json(200, page([]))),
    });
    open("#/historial");
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo contactar con el servidor");
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText(/No hay entradas en tu historial/)).toBeInTheDocument();
  });
});

describe("privacidad: las notas del diario", () => {
  it("las notas de #/historial no salen en la dirección, la consola ni el almacenamiento", async () => {
    const SECRET = "nota-del-diario-privada";
    signIn();
    const spies = silenceConsole();
    mockApi({
      "GET /api/v1/me/log": () =>
        json(
          200,
          page([
            {
              ...logEntry(3, "note", "2026-11-20", SECRET),
              user_game_id: 7,
              game: gameItem(107, "Pokémon Rojo"),
            },
          ]),
        ),
    });
    open("#/historial");
    expect(await screen.findByText(SECRET)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Pokémon Rojo" }));
    expect(window.location.href).not.toContain(SECRET);
    expect(JSON.stringify({ ...window.sessionStorage })).not.toContain(SECRET);
    expect(JSON.stringify({ ...window.localStorage })).not.toContain(SECRET);
    for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toContain(SECRET);
  });
});

