import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Stars } from "./components/Stars";
import {
  TOKEN,
  type Call,
  gameItem,
  json,
  logEntry,
  mockApi,
  noContent,
  open,
  page,
  signIn,
  silenceConsole,
  unauthorizedResponse,
  unprocessable,
  userGameDetail,
  userGameItem,
} from "./test/api";

const PLATFORMS = page([{ id: 4, name: "Game Boy", short_name: "GB", manufacturer: "Nintendo" }]);

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.location.hash = "";
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("calificación con estrellas", () => {
  it("la mitad izquierda vale media estrella, la derecha la entera, y la actual se borra", () => {
    const onChange = vi.fn();
    const { rerender } = render(<Stars value={null} onChange={onChange} />);
    expect(screen.getByText("Sin calificar")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Calificar con 0,5 estrellas" }));
    expect(onChange).toHaveBeenLastCalledWith(1);
    fireEvent.click(screen.getByRole("button", { name: "Calificar con 4,5 estrellas" }));
    expect(onChange).toHaveBeenLastCalledWith(9);
    fireEvent.click(screen.getByRole("button", { name: "Calificar con 5 estrellas" }));
    expect(onChange).toHaveBeenLastCalledWith(10);

    rerender(<Stars value={9} onChange={onChange} />);
    expect(screen.getByText("4,5 de 5")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Calificación actual: 4,5 de 5 estrellas");
    fireEvent.click(screen.getByRole("button", { name: "Calificar con 4,5 estrellas" }));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("de solo lectura describe la calificación para lectores de pantalla", () => {
    render(<Stars value={7} />);
    expect(screen.getByRole("img", { name: "3,5 de 5 estrellas" })).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("Mi registro (#/mi-registro)", () => {
  it("sin sesión lleva a iniciar sesión y no pide nada", async () => {
    const api = mockApi({});
    open("#/mi-registro");
    await waitFor(() => expect(window.location.hash).toBe("#/entrar"));
    expect(api.calls).toHaveLength(0);
  });

  it("con un token caducado (401) lo borra y lleva a iniciar sesión", async () => {
    signIn();
    mockApi({
      "GET /api/v1/platforms": () => json(200, PLATFORMS),
      "GET /api/v1/me/games": () => unauthorizedResponse(),
    });
    open("#/mi-registro");
    await waitFor(() => expect(window.location.hash).toBe("#/entrar"));
    expect(window.sessionStorage.getItem("rgl.token")).toBeNull();
    expect(await screen.findByText(/Tu sesión caducó/)).toBeInTheDocument();
  });

  it("cada fila trae icono, título, consola, estrellas, prioridad y marca de nota", async () => {
    signIn();
    const api = mockApi({
      "GET /api/v1/platforms": () => json(200, PLATFORMS),
      "GET /api/v1/me/games": () =>
        json(
          200,
          page([
            userGameItem(1, "Pokémon Rojo", { rating: 9, priority: 1, has_notes: true }),
            userGameItem(2, "Tetris", { status: "backlog" }),
          ]),
        ),
    });
    const { container } = open("#/mi-registro");
    const first = await screen.findByRole("link", { name: /Pokémon Rojo/ });
    expect(first).toHaveAttribute("href", "#/mi-registro/1");
    expect(first).toHaveTextContent("Game Boy");
    expect(first).toHaveTextContent("Prioridad alta");
    expect(first).toHaveTextContent("Con nota");
    expect(within(first).getByRole("img", { name: "4,5 de 5 estrellas" })).toBeInTheDocument();
    const second = screen.getByRole("link", { name: /Tetris/ });
    expect(within(second).getByRole("img", { name: "Sin calificar" })).toBeInTheDocument();
    expect(second).not.toHaveTextContent("Con nota");
    expect(second).not.toHaveTextContent("Prioridad");
    expect(container.querySelectorAll(".row .frame.icon")).toHaveLength(2);
    expect(api.last("GET", "/api/v1/me/games")!.auth).toBe(`Bearer ${TOKEN}`);
  });

  it("filtra por pestaña de estado, por consola y por orden, y pagina", async () => {
    signIn();
    const api = mockApi({
      "GET /api/v1/platforms": () => json(200, PLATFORMS),
      "GET /api/v1/me/games": ({ params }) =>
        json(
          200,
          params.get("page") === "2"
            ? page([userGameItem(21, "Juego 21")], { total: 21, page: 2 })
            : page([userGameItem(1, "Juego 1")], { total: 21 }),
        ),
    });
    open("#/mi-registro");
    await screen.findByText("Juego 1");
    expect(api.last("GET", "/api/v1/me/games")!.params.has("status")).toBe(false);
    expect(screen.getByRole("button", { name: "Todos" })).toHaveAttribute("aria-pressed", "true");
    for (const name of ["Jugando", "Próximo", "Terminado", "Abandonado"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole("button", { name: "Jugando" }));
    await waitFor(() =>
      expect(api.last("GET", "/api/v1/me/games")!.params.get("status")).toBe("playing"),
    );
    expect(screen.getByRole("button", { name: "Jugando" })).toHaveAttribute("aria-pressed", "true");

    await screen.findByRole("option", { name: "Game Boy" });
    fireEvent.change(screen.getByLabelText("Consola"), { target: { value: "4" } });
    await waitFor(() =>
      expect(api.last("GET", "/api/v1/me/games")!.params.get("platform_id")).toBe("4"),
    );
    fireEvent.change(screen.getByLabelText("Ordenar por"), { target: { value: "rating" } });
    await waitFor(() =>
      expect(api.last("GET", "/api/v1/me/games")!.params.get("sort")).toBe("rating"),
    );

    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
    await screen.findByText("Juego 21");
    const params = api.last("GET", "/api/v1/me/games")!.params;
    expect(params.get("page")).toBe("2");
    expect(params.get("status")).toBe("playing");
    expect(params.get("sort")).toBe("rating");
  });

  it("avisa cuando no hay juegos y enlaza a la búsqueda", async () => {
    signIn();
    mockApi({
      "GET /api/v1/platforms": () => json(200, PLATFORMS),
      "GET /api/v1/me/games": () => json(200, page([])),
    });
    open("#/mi-registro");
    const notice = await screen.findByText(/No hay juegos aquí todavía/);
    expect(within(notice).getByRole("link", { name: "Busca un juego" })).toHaveAttribute("href", "#/juegos");
  });
});

describe("detalle de mi juego (#/mi-registro/{id})", () => {
  function detailRoutes(
    state: { detail: Record<string, unknown> },
    extra: Record<string, (call: Call) => Response | undefined> = {},
  ) {
    return {
      "GET /api/v1/me/games/7": () => json(200, state.detail),
      // La sección "Cómo corrió" pide mis dispositivos y los emuladores.
      "GET /api/v1/me/devices": () => json(200, page([])),
      "GET /api/v1/emulators": () => json(200, page([])),
      ...extra,
    };
  }

  it("sin sesión lleva a iniciar sesión", async () => {
    const api = mockApi({});
    open("#/mi-registro/7");
    await waitFor(() => expect(window.location.hash).toBe("#/entrar"));
    expect(api.calls).toHaveLength(0);
  });

  it("un 404 dice que no está en el registro; un 401 lleva a iniciar sesión", async () => {
    signIn();
    mockApi({ "GET /api/v1/me/games/7": () => json(404, { detail: "No está en tu registro." }) });
    const { unmount } = open("#/mi-registro/7");
    expect(await screen.findByText("Este juego no está en tu registro.")).toBeInTheDocument();
    unmount();

    mockApi({ "GET /api/v1/me/games/7": () => unauthorizedResponse() });
    open("#/mi-registro/7");
    await waitFor(() => expect(window.location.hash).toBe("#/entrar"));
    expect(window.sessionStorage.getItem("rgl.token")).toBeNull();
  });

  it("cambia el estado con su fecha y el historial se actualiza al momento", async () => {
    signIn();
    const state: { detail: Record<string, unknown> } = { detail: userGameDetail(7) };
    const api = mockApi(
      detailRoutes(state, {
        "PATCH /api/v1/me/games/7": () =>
          json(
            200,
            userGameDetail(7, {
              status: "completed",
              log: [logEntry(2, "completed", "2026-11-20"), logEntry(1, "started", "2026-11-01")],
            }),
          ),
      }),
    );
    open("#/mi-registro/7");
    await screen.findByText("Estado: Jugando");
    expect(screen.getAllByText("Empezado", { selector: "b" })).toHaveLength(1);

    fireEvent.change(screen.getByLabelText("Estado"), { target: { value: "completed" } });
    fireEvent.change(screen.getByLabelText("Fecha del cambio (opcional)"), { target: { value: "2026-11-20" } });
    fireEvent.click(screen.getByRole("button", { name: "Cambiar estado" }));

    expect(await screen.findByText("Estado: Terminado")).toBeInTheDocument();
    expect(api.last("PATCH", "/api/v1/me/games/7")!.body).toEqual({
      status: "completed",
      status_date: "2026-11-20",
    });
    expect(screen.getByText("Terminado", { selector: "b" })).toBeInTheDocument();
    expect(screen.getAllByText("Empezado", { selector: "b" })).toHaveLength(1);
  });

  it("un 422 de la fecha del estado se muestra junto al campo", async () => {
    signIn();
    mockApi(
      detailRoutes(
        { detail: userGameDetail(7) },
        {
          "PATCH /api/v1/me/games/7": () =>
            unprocessable(
              ["body", "status_date"],
              "value_error",
              "Value error, La fecha no puede estar más de un día en el futuro.",
            ),
        },
      ),
    );
    open("#/mi-registro/7");
    await screen.findByText("Estado: Jugando");
    fireEvent.change(screen.getByLabelText("Fecha del cambio (opcional)"), { target: { value: "2030-01-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Cambiar estado" }));
    const field = screen.getByLabelText("Fecha del cambio (opcional)");
    await waitFor(() => expect(field).toHaveAttribute("aria-invalid", "true"));
    expect(field).toHaveAccessibleDescription(/más de un día en el futuro/);
  });

  it("califica con media estrella, y pulsar la actual la borra", async () => {
    signIn();
    const state: { detail: Record<string, unknown> } = { detail: userGameDetail(7) };
    const api = mockApi(
      detailRoutes(state, {
        "PATCH /api/v1/me/games/7": ({ body }) => {
          state.detail = { ...state.detail, rating: body!.rating };
          return json(200, state.detail);
        },
      }),
    );
    open("#/mi-registro/7");
    await screen.findByText("Sin calificar");

    fireEvent.click(screen.getByRole("button", { name: "Calificar con 4,5 estrellas" }));
    expect(await screen.findByText("4,5 de 5")).toBeInTheDocument();
    expect(api.last("PATCH", "/api/v1/me/games/7")!.body).toEqual({ rating: 9 });

    fireEvent.click(screen.getByRole("button", { name: "Calificar con 4,5 estrellas" }));
    expect(await screen.findByText("Sin calificar")).toBeInTheDocument();
    expect(api.last("PATCH", "/api/v1/me/games/7")!.body).toEqual({ rating: null });
  });

  it("cambia y borra la prioridad", async () => {
    signIn();
    const state: { detail: Record<string, unknown> } = { detail: userGameDetail(7) };
    const api = mockApi(
      detailRoutes(state, {
        "PATCH /api/v1/me/games/7": ({ body }) => {
          state.detail = { ...state.detail, priority: body!.priority };
          return json(200, state.detail);
        },
      }),
    );
    open("#/mi-registro/7");
    const select = await screen.findByLabelText("Prioridad");
    fireEvent.change(select, { target: { value: "1" } });
    await waitFor(() => expect(screen.getByLabelText("Prioridad")).toHaveValue("1"));
    expect(api.last("PATCH", "/api/v1/me/games/7")!.body).toEqual({ priority: 1 });
    fireEvent.change(screen.getByLabelText("Prioridad"), { target: { value: "" } });
    await waitFor(() => expect(screen.getByLabelText("Prioridad")).toHaveValue(""));
    expect(api.last("PATCH", "/api/v1/me/games/7")!.body).toEqual({ priority: null });
  });

  it("guarda la nota privada y se puede borrar", async () => {
    signIn();
    const state: { detail: Record<string, unknown> } = { detail: userGameDetail(7) };
    const api = mockApi(
      detailRoutes(state, {
        "PATCH /api/v1/me/games/7": ({ body }) => {
          state.detail = { ...state.detail, notes: body!.notes };
          return json(200, state.detail);
        },
      }),
    );
    open("#/mi-registro/7");
    const box = await screen.findByLabelText("Tu nota (solo la ves tú)");
    expect(screen.queryByRole("button", { name: "Borrar nota" })).toBeNull();
    fireEvent.change(box, { target: { value: "Me encantó el mapa" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar nota" }));
    const erase = await screen.findByRole("button", { name: "Borrar nota" });
    expect(api.last("PATCH", "/api/v1/me/games/7")!.body).toEqual({ notes: "Me encantó el mapa" });

    fireEvent.click(erase);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Borrar nota" })).toBeNull());
    expect(api.last("PATCH", "/api/v1/me/games/7")!.body).toEqual({ notes: null });
    expect(screen.getByLabelText("Tu nota (solo la ves tú)")).toHaveValue("");
  });

  it("un 422 de nota demasiado larga se muestra junto al campo", async () => {
    signIn();
    mockApi(
      detailRoutes(
        { detail: userGameDetail(7) },
        {
          "PATCH /api/v1/me/games/7": () =>
            unprocessable(
              ["body", "notes"],
              "string_too_long",
              "String should have at most 5000 characters",
            ),
        },
      ),
    );
    open("#/mi-registro/7");
    const box = await screen.findByLabelText("Tu nota (solo la ves tú)");
    fireEvent.change(box, { target: { value: "x".repeat(5001) } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar nota" }));
    await waitFor(() => expect(box).toHaveAttribute("aria-invalid", "true"));
    expect(box).toHaveAccessibleDescription("No puede tener más de 5000 caracteres.");
    // Lo escrito no se pierde.
    expect(box).toHaveValue("x".repeat(5001));
  });

  it("quitar el juego pide confirmación antes de borrar", async () => {
    signIn();
    const api = mockApi(
      detailRoutes(
        { detail: userGameDetail(7) },
        {
          "DELETE /api/v1/me/games/7": () => noContent(),
          "GET /api/v1/me/games": () => json(200, page([])),
          "GET /api/v1/platforms": () => json(200, PLATFORMS),
        },
      ),
    );
    open("#/mi-registro/7");
    fireEvent.click(await screen.findByRole("button", { name: "Quitar de mi registro" }));
    expect(api.count("DELETE", "/api/v1/me/games/7")).toBe(0);
    expect(screen.getByText(/Se borran también su historial/)).toBeInTheDocument();

    // Cancelar no borra.
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(api.count("DELETE", "/api/v1/me/games/7")).toBe(0);

    fireEvent.click(screen.getByRole("button", { name: "Quitar de mi registro" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, quitar" }));
    await waitFor(() => expect(window.location.hash).toBe("#/mi-registro"));
    expect(api.count("DELETE", "/api/v1/me/games/7")).toBe(1);
  });

  it("si falla al quitar, se queda y avisa", async () => {
    signIn();
    mockApi(
      detailRoutes(
        { detail: userGameDetail(7) },
        { "DELETE /api/v1/me/games/7": () => json(404, { detail: "No está en tu registro." }) },
      ),
    );
    open("#/mi-registro/7");
    fireEvent.click(await screen.findByRole("button", { name: "Quitar de mi registro" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, quitar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No está en tu registro.");
    expect(window.location.hash).toBe("#/mi-registro/7");
  });

  describe("historial del juego", () => {
    it("agrega una entrada manual de cualquier tipo y la lista se actualiza", async () => {
      signIn();
      const state: { detail: Record<string, unknown> } = { detail: userGameDetail(7) };
      const api = mockApi(
        detailRoutes(state, {
          "POST /api/v1/me/games/7/log": ({ body }) => {
            state.detail = {
              ...state.detail,
              log: [logEntry(5, body!.kind as string, "2026-11-25", body!.note as string), ...(state.detail.log as never[])],
            };
            return json(201, {
              ...logEntry(5, body!.kind as string, "2026-11-25"),
              user_game_id: 7,
              game: gameItem(107, "Pokémon Rojo"),
            });
          },
        }),
      );
      open("#/mi-registro/7");
      await screen.findByRole("heading", { name: "Agregar una entrada" });
      const kinds = within(screen.getByLabelText("Tipo")).getAllByRole("option");
      expect(kinds.map((option) => option.textContent)).toEqual([
        "Empezado",
        "Terminado",
        "Abandonado",
        "Rejugado",
        "Nota",
      ]);
      fireEvent.change(screen.getByLabelText("Tipo"), { target: { value: "replayed" } });
      fireEvent.change(screen.getByLabelText("Nota (opcional)"), { target: { value: "Otra vuelta" } });
      fireEvent.click(screen.getByRole("button", { name: "Agregar entrada" }));
      expect(await screen.findByText("Otra vuelta")).toBeInTheDocument();
      expect(screen.getByText("Rejugado", { selector: "b" })).toBeInTheDocument();
      expect(api.last("POST", "/api/v1/me/games/7/log")!.body).toEqual({
        kind: "replayed",
        note: "Otra vuelta",
      });
      // Se vuelve a pedir el detalle para ver la lista al momento.
      expect(api.count("GET", "/api/v1/me/games/7")).toBe(2);
    });

    it("corrige la fecha y la nota de una entrada, con el error de la fecha junto al campo", async () => {
      signIn();
      const state = {
        detail: userGameDetail(7, { log: [logEntry(1, "started", "2026-11-01", "Primera nota")] }),
      };
      let fail = true;
      const api = mockApi(
        detailRoutes(state, {
          "PATCH /api/v1/me/log/1": ({ body }) => {
            if (fail) {
              fail = false;
              return unprocessable(
                ["body", "entry_date"],
                "value_error",
                "Value error, La fecha no puede estar más de un día en el futuro.",
              );
            }
            state.detail = {
              ...state.detail,
              log: [logEntry(1, "started", body!.entry_date as string, body!.note as string)],
            };
            return json(200, {
              ...logEntry(1, "started", body!.entry_date as string),
              user_game_id: 7,
              game: gameItem(107, "Pokémon Rojo"),
            });
          },
        }),
      );
      open("#/mi-registro/7");
      fireEvent.click(await screen.findByRole("button", { name: "Corregir" }));
      const date = screen.getByLabelText(/Fecha de la entrada/);
      fireEvent.change(date, { target: { value: "2030-01-01" } });
      fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
      await waitFor(() => expect(date).toHaveAttribute("aria-invalid", "true"));
      expect(date).toHaveAccessibleDescription(/más de un día en el futuro/);

      fireEvent.change(date, { target: { value: "2026-11-03" } });
      fireEvent.change(screen.getByLabelText("Nota de la entrada"), { target: { value: "Nota corregida" } });
      fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
      expect(await screen.findByText("Nota corregida", { selector: "p" })).toBeInTheDocument();
      expect(api.last("PATCH", "/api/v1/me/log/1")!.body).toEqual({
        entry_date: "2026-11-03",
        note: "Nota corregida",
      });
      expect(screen.queryByRole("button", { name: "Guardar cambios" })).toBeNull();
    });

    it("borra una entrada solo tras confirmar", async () => {
      signIn();
      const state: { detail: Record<string, unknown> } = { detail: userGameDetail(7) };
      const api = mockApi(
        detailRoutes(state, {
          "DELETE /api/v1/me/log/1": () => {
            state.detail = { ...state.detail, log: [] };
            return noContent();
          },
        }),
      );
      open("#/mi-registro/7");
      fireEvent.click(await screen.findByRole("button", { name: "Borrar entrada" }));
      expect(api.count("DELETE", "/api/v1/me/log/1")).toBe(0);
      expect(screen.getByText(/No cambia el estado del juego/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Sí, borrar" }));
      expect(await screen.findByText("Todavía no hay entradas.")).toBeInTheDocument();
      expect(api.count("DELETE", "/api/v1/me/log/1")).toBe(1);
    });
  });
});

describe("Mi historial (#/historial)", () => {
  const ENTRIES = [
    {
      ...logEntry(3, "completed", "2026-11-20", "Qué final"),
      user_game_id: 7,
      game: gameItem(107, "Pokémon Rojo"),
    },
    {
      ...logEntry(2, "started", "2026-11-01"),
      user_game_id: 8,
      game: gameItem(108, "Tetris"),
    },
  ];

  it("sin sesión lleva a iniciar sesión", async () => {
    const api = mockApi({});
    open("#/historial");
    await waitFor(() => expect(window.location.hash).toBe("#/entrar"));
    expect(api.calls).toHaveLength(0);
  });

  it("un 401 borra el token y lleva a iniciar sesión", async () => {
    signIn();
    mockApi({ "GET /api/v1/me/log": () => unauthorizedResponse() });
    open("#/historial");
    await waitFor(() => expect(window.location.hash).toBe("#/entrar"));
    expect(window.sessionStorage.getItem("rgl.token")).toBeNull();
  });

  it("dibuja el diario con la fecha en el margen, la nota a mano y enlace al juego", async () => {
    signIn();
    mockApi({ "GET /api/v1/me/log": () => json(200, page(ENTRIES)) });
    const { container } = open("#/historial");
    const link = await screen.findByRole("link", { name: "Pokémon Rojo" });
    expect(link).toHaveAttribute("href", "#/mi-registro/7");
    expect(container.querySelector(".lined .journal")).not.toBeNull();
    const first = container.querySelectorAll(".entry")[0];
    expect(first.querySelector("time")).toHaveAttribute("datetime", "2026-11-20");
    expect(first.querySelector(".hand")).toHaveTextContent("Qué final");
    // Orden de la API (lo más reciente primero) se respeta.
    const titles = screen.getAllByRole("link", { name: /Pokémon Rojo|Tetris/ }).map((a) => a.textContent);
    expect(titles).toEqual(["Pokémon Rojo", "Tetris"]);
  });

  it("filtra por desde, hasta y tipo al enviar, y pagina", async () => {
    signIn();
    const api = mockApi({
      "GET /api/v1/me/log": ({ params }) =>
        json(
          200,
          params.get("page") === "2"
            ? page([ENTRIES[1]], { total: 21, page: 2 })
            : page([ENTRIES[0]], { total: 21 }),
        ),
    });
    open("#/historial");
    await screen.findByText("Pokémon Rojo");
    expect(api.count("GET", "/api/v1/me/log")).toBe(1);

    fireEvent.change(screen.getByLabelText("Desde"), { target: { value: "2026-11-01" } });
    fireEvent.change(screen.getByLabelText("Hasta"), { target: { value: "2026-11-30" } });
    fireEvent.change(screen.getByLabelText("Tipo"), { target: { value: "completed" } });
    expect(api.count("GET", "/api/v1/me/log")).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "Filtrar" }));
    await waitFor(() => expect(api.count("GET", "/api/v1/me/log")).toBe(2));
    const params = api.last("GET", "/api/v1/me/log")!.params;
    expect(params.get("from")).toBe("2026-11-01");
    expect(params.get("to")).toBe("2026-11-30");
    expect(params.get("kind")).toBe("completed");

    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
    await screen.findByText("Tetris");
    expect(api.last("GET", "/api/v1/me/log")!.params.get("page")).toBe("2");
    expect(api.last("GET", "/api/v1/me/log")!.params.get("kind")).toBe("completed");
  });

  it("avisa cuando no hay entradas y explica un 422", async () => {
    signIn();
    let calls = 0;
    mockApi({
      "GET /api/v1/me/log": () =>
        ++calls === 1
          ? json(200, page([]))
          : unprocessable(["query", "from"], "date_from_datetime_parsing", "Input should be a valid date"),
    });
    open("#/historial");
    expect(await screen.findByText(/No hay entradas en tu historial/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Filtrar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("AAAA-MM-DD");
  });
});

describe("privacidad de las notas", () => {
  it("la nota no sale en la dirección, la consola ni el almacenamiento", async () => {
    const SECRET = "mi-nota-muy-privada";
    signIn();
    const spies = silenceConsole();
    // Dispositivos y emuladores simulados: sin ellos, la sección de configuraciones muestra su propio
    // aviso de error y, según el orden en que lleguen las respuestas, hay uno o dos avisos en pantalla.
    const api = mockApi({
      "GET /api/v1/me/games/7": () => json(200, userGameDetail(7, { notes: SECRET })),
      "PATCH /api/v1/me/games/7": () => json(500, { detail: "fallo" }),
      "GET /api/v1/me/devices": () => json(200, page([])),
      "GET /api/v1/emulators": () => json(200, page([])),
    });
    open("#/mi-registro/7");
    const box = await screen.findByLabelText("Tu nota (solo la ves tú)");
    expect(box).toHaveValue(SECRET);
    // Un fallo al guardar tampoco la deja en consola. Se espera el aviso del formulario de la nota.
    fireEvent.click(screen.getByRole("button", { name: "Guardar nota" }));
    const notesForm = box.closest("form");
    expect(notesForm).not.toBeNull();
    await within(notesForm as HTMLFormElement).findByRole("alert");
    expect(api.unhandled).toEqual([]);

    expect(window.location.href).not.toContain(SECRET);
    expect(JSON.stringify({ ...window.sessionStorage })).not.toContain(SECRET);
    expect(JSON.stringify({ ...window.localStorage })).not.toContain(SECRET);
    for (const spy of spies) {
      expect(JSON.stringify(spy.mock.calls)).not.toContain(SECRET);
    }
    expect(window.sessionStorage.getItem("rgl.token")).toBe(TOKEN);
  });
});
