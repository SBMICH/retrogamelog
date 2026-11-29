import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  TOKEN,
  fullGame,
  gameItem,
  json,
  mockApi,
  open,
  page,
  signIn,
  unauthorizedResponse,
  unprocessable,
  userGameDetail,
} from "./test/api";

// Lo que responde la API al agregar el juego 5 (el mismo que se estaba mirando).
const ADDED = userGameDetail(9, { game: gameItem(5, "Pokémon Rojo") });

const PLATFORMS = page([
  { id: 4, name: "Game Boy", short_name: "GB", manufacturer: "Nintendo" },
  { id: 7, name: "Mega Drive", short_name: "MD", manufacturer: "Sega" },
]);
const GENRES = page([{ id: 3, name: "RPG" }]);

function baseRoutes(extra: Parameters<typeof mockApi>[0] = {}) {
  return {
    "GET /api/v1/platforms": () => json(200, PLATFORMS),
    "GET /api/v1/genres": () => json(200, GENRES),
    ...extra,
  };
}

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.location.hash = "";
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("buscar juegos (#/juegos)", () => {
  it("busca al enviar el formulario, no en cada tecla, con todos los filtros", async () => {
    const api = mockApi(
      baseRoutes({
        "GET /api/v1/games": () => json(200, page([gameItem(1, "Pokémon Rojo")])),
      }),
    );
    open("#/juegos");
    await screen.findByText("Pokémon Rojo");
    expect(api.count("GET", "/api/v1/games")).toBe(1);

    fireEvent.change(screen.getByLabelText("Título"), { target: { value: "poke" } });
    fireEvent.change(screen.getByLabelText("Año"), { target: { value: "1998" } });
    expect(api.count("GET", "/api/v1/games")).toBe(1);
    await screen.findByRole("option", { name: "Game Boy" });
    await screen.findByRole("option", { name: "RPG" });
    fireEvent.change(screen.getByLabelText("Consola"), { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText("Género"), { target: { value: "3" } });
    expect(api.count("GET", "/api/v1/games")).toBe(1);

    fireEvent.click(screen.getByRole("button", { name: "Buscar" }));
    await waitFor(() => expect(api.count("GET", "/api/v1/games")).toBe(2));
    const params = api.last("GET", "/api/v1/games")!.params;
    expect(params.get("q")).toBe("poke");
    expect(params.get("platform_id")).toBe("4");
    expect(params.get("genre_id")).toBe("3");
    expect(params.get("year")).toBe("1998");
    expect(params.get("page")).toBe("1");
  });

  it("muestra cada resultado como una fila con icono en su marco, título, consola y año", async () => {
    mockApi(
      baseRoutes({
        "GET /api/v1/games": () =>
          json(
            200,
            page([
              gameItem(1, "Pokémon Rojo"),
              gameItem(2, "Tetris", { release_year: null, icon_url: null }),
            ]),
          ),
      }),
    );
    const { container } = open("#/juegos");
    const link = await screen.findByRole("link", { name: /Pokémon Rojo/ });
    expect(link).toHaveAttribute("href", "#/juegos/1");
    expect(link).toHaveTextContent("Game Boy · 1998");
    expect(screen.getByRole("link", { name: /Tetris/ })).toHaveTextContent("Año desconocido");
    // Toda carátula va en su marco, con o sin icono, y lo decorativo no se anuncia.
    const frames = container.querySelectorAll(".row .frame.icon");
    expect(frames).toHaveLength(2);
    frames.forEach((frame) => expect(frame).toHaveAttribute("aria-hidden", "true"));
    expect(frames[0].querySelector("img")).toHaveAttribute("src", expect.stringContaining("001.png"));
    expect(frames[1].querySelector("svg")).not.toBeNull();
  });

  it("pagina con anterior y siguiente", async () => {
    const api = mockApi(
      baseRoutes({
        "GET /api/v1/games": ({ params }) =>
          json(
            200,
            params.get("page") === "2"
              ? page([gameItem(21, "Juego 21")], { total: 21, page: 2 })
              : page([gameItem(1, "Juego 1")], { total: 21, page: 1 }),
          ),
      }),
    );
    open("#/juegos");
    await screen.findByText("Juego 1");
    expect(screen.getByText("Página 1 de 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Anterior" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
    await screen.findByText("Juego 21");
    expect(api.last("GET", "/api/v1/games")!.params.get("page")).toBe("2");
    expect(screen.getByRole("button", { name: "Siguiente" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Anterior" }));
    await screen.findByText("Juego 1");
  });

  it("avisa cuando no hay resultados", async () => {
    mockApi(baseRoutes({ "GET /api/v1/games": () => json(200, page([])) }));
    open("#/juegos");
    expect(await screen.findByText(/No hay juegos que coincidan/)).toBeInTheDocument();
  });

  it("explica un 422 (año fuera de rango) sin repetir lo escrito", async () => {
    let first = true;
    mockApi(
      baseRoutes({
        "GET /api/v1/games": () => {
          if (first) {
            first = false;
            return json(200, page([]));
          }
          return unprocessable(
            ["query", "year"],
            "less_than_equal",
            "Input should be less than or equal to 2100",
          );
        },
      }),
    );
    open("#/juegos");
    await screen.findByText(/No hay juegos/);
    fireEvent.change(screen.getByLabelText("Año"), { target: { value: "3000" } });
    fireEvent.click(screen.getByRole("button", { name: "Buscar" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("1950 a 2100");
    expect(alert).not.toHaveTextContent("3000");
  });

  it("explica que año y género solo filtran juegos con detalles descargados", async () => {
    mockApi(baseRoutes({ "GET /api/v1/games": () => json(200, page([])) }));
    open("#/juegos");
    expect(await screen.findByText(/solo filtran juegos con detalles ya descargados/)).toBeInTheDocument();
  });

  it("la barra superior enlaza a Buscar juegos, y a Mi registro e historial solo con sesión", async () => {
    mockApi(baseRoutes({ "GET /api/v1/games": () => json(200, page([])) }));
    const { unmount } = open("#/juegos");
    const nav = screen.getByRole("navigation", { name: "Principal" });
    expect(within(nav).getByRole("link", { name: "Buscar juegos" })).toHaveAttribute("href", "#/juegos");
    expect(within(nav).queryByRole("link", { name: "Mi registro" })).toBeNull();
    expect(within(nav).queryByRole("link", { name: "Mi historial" })).toBeNull();
    await screen.findByText(/No hay juegos/);
    unmount();

    signIn();
    open("#/juegos");
    const nav2 = screen.getByRole("navigation", { name: "Principal" });
    expect(within(nav2).getByRole("link", { name: "Mi registro" })).toHaveAttribute("href", "#/mi-registro");
    expect(within(nav2).getByRole("link", { name: "Mi historial" })).toHaveAttribute("href", "#/historial");
    await screen.findByText(/No hay juegos/);
  });
});

describe("ficha del juego (#/juegos/{id})", () => {
  it("sin sesión muestra la ficha, no pide detalles e invita a entrar", async () => {
    const api = mockApi({ "GET /api/v1/games/5": () => json(200, fullGame(5)) });
    const { container } = open("#/juegos/5");
    expect(await screen.findByRole("heading", { name: "Pokémon Rojo" })).toBeInTheDocument();
    expect(screen.getByText("Game Boy · 1998")).toBeInTheDocument();
    expect(container.querySelector(".lcd")).not.toBeNull();
    expect(container.querySelector(".lcd .frame.icon")).not.toBeNull();
    expect(screen.getAllByRole("link", { name: "Inicia sesión" })[0]).toHaveAttribute("href", "#/entrar");
    expect(api.count("POST", "/api/v1/games/5/details")).toBe(0);
    expect(screen.queryByRole("button", { name: "Agregar a mi registro" })).toBeNull();
  });

  it("con sesión pide los detalles una sola vez y actualiza la ficha con carátula", async () => {
    signIn();
    const api = mockApi({
      "GET /api/v1/games/5": () => json(200, fullGame(5)),
      "POST /api/v1/games/5/details": () =>
        json(
          200,
          fullGame(5, {
            has_details: true,
            developer: "Game Freak",
            genres: [{ id: 3, name: "RPG" }],
            cover_url: "https://media.retroachievements.org/Images/051872.png",
          }),
        ),
    });
    const { container } = open("#/juegos/5");
    expect(await screen.findByText("Game Freak")).toBeInTheDocument();
    expect(screen.getByText("RPG")).toBeInTheDocument();
    const cover = screen.getByRole("img", { name: "Carátula de Pokémon Rojo" });
    expect(cover.closest(".frame")).not.toBeNull();
    expect(container.querySelector(".lcd .frame.icon")).toBeNull();
    expect(api.count("POST", "/api/v1/games/5/details")).toBe(1);
    expect(api.last("POST", "/api/v1/games/5/details")!.auth).toBe(`Bearer ${TOKEN}`);
    // No se vuelve a pedir al seguir en la ficha.
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(api.count("POST", "/api/v1/games/5/details")).toBe(1);
  });

  it("no pide los detalles si la ficha ya los trae", async () => {
    signIn();
    const api = mockApi({
      "GET /api/v1/games/5": () => json(200, fullGame(5, { has_details: true, developer: "Game Freak" })),
    });
    open("#/juegos/5");
    await screen.findByText("Game Freak");
    expect(api.count("POST", "/api/v1/games/5/details")).toBe(0);
  });

  it("con 409 ofrece reintentar", async () => {
    signIn();
    let calls = 0;
    const api = mockApi({
      "GET /api/v1/games/5": () => json(200, fullGame(5)),
      "POST /api/v1/games/5/details": () =>
        ++calls === 1
          ? json(409, { detail: "Descarga en curso; inténtalo de nuevo en unos segundos." })
          : json(200, fullGame(5, { has_details: true, developer: "Game Freak" })),
    });
    open("#/juegos/5");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Otra descarga de este juego está en curso");
    fireEvent.click(within(alert).getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("Game Freak")).toBeInTheDocument();
    expect(api.count("POST", "/api/v1/games/5/details")).toBe(2);
  });

  it("con 429 dice cuántos minutos esperar según Retry-After", async () => {
    signIn();
    const api = mockApi({
      "GET /api/v1/games/5": () => json(200, fullGame(5)),
      "POST /api/v1/games/5/details": () =>
        json(429, { detail: "Demasiadas descargas" }, { "Retry-After": "1500" }),
    });
    open("#/juegos/5");
    expect(await screen.findByRole("alert")).toHaveTextContent("Espera 25 minutos");
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
    expect(api.count("POST", "/api/v1/games/5/details")).toBe(1);
  });

  it.each([502, 503])("con %i avisa y deja la ficha como está", async (status) => {
    signIn();
    mockApi({
      "GET /api/v1/games/5": () => json(200, fullGame(5)),
      "POST /api/v1/games/5/details": () => json(status, { detail: "fallo" }),
    });
    open("#/juegos/5");
    expect(await screen.findByRole("alert")).toHaveTextContent("La ficha queda como está");
    expect(screen.getByRole("heading", { name: "Pokémon Rojo" })).toBeInTheDocument();
  });

  it("un 404 dice que el juego no existe y enlaza a la búsqueda", async () => {
    mockApi({ "GET /api/v1/games/99": () => json(404, { detail: "El juego no existe." }) });
    open("#/juegos/99");
    expect(await screen.findByText("Este juego no existe.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /búsqueda de juegos/ })).toHaveAttribute("href", "#/juegos");
  });

  it("agrega el juego al registro con estado y fecha, y lleva a su detalle", async () => {
    signIn();
    const api = mockApi({
      "GET /api/v1/games/5": () => json(200, fullGame(5, { has_details: true })),
      "POST /api/v1/me/games": () => json(201, ADDED),
      "GET /api/v1/me/games/9": () => json(200, ADDED),
    });
    open("#/juegos/5");
    await screen.findByRole("heading", { name: "Agregar a mi registro" });
    fireEvent.change(screen.getByLabelText("Estado"), { target: { value: "playing" } });
    fireEvent.change(screen.getByLabelText("Fecha (opcional)"), { target: { value: "2026-11-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar a mi registro" }));
    await waitFor(() => expect(window.location.hash).toBe("#/mi-registro/9"));
    expect(api.last("POST", "/api/v1/me/games")!.body).toEqual({
      game_id: 5,
      status: "playing",
      status_date: "2026-11-01",
    });
    // El encabezado se vuelve a crear al terminar de cargar el detalle: se espera a que esté estable.
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Mi juego" })).toBeInTheDocument(),
    );
  });

  it("sin fecha no envía status_date", async () => {
    signIn();
    const api = mockApi({
      "GET /api/v1/games/5": () => json(200, fullGame(5, { has_details: true })),
      "POST /api/v1/me/games": () => json(201, ADDED),
      "GET /api/v1/me/games/9": () => json(200, ADDED),
    });
    open("#/juegos/5");
    await screen.findByRole("heading", { name: "Agregar a mi registro" });
    fireEvent.click(screen.getByRole("button", { name: "Agregar a mi registro" }));
    await waitFor(() => expect(window.location.hash).toBe("#/mi-registro/9"));
    expect(api.last("POST", "/api/v1/me/games")!.body).toEqual({ game_id: 5, status: "backlog" });
  });

  it("un 409 dice que ya está en el registro y enlaza a él", async () => {
    signIn();
    mockApi({
      "GET /api/v1/games/5": () => json(200, fullGame(5, { has_details: true })),
      "POST /api/v1/me/games": () => json(409, { detail: "El juego ya está en tu registro." }),
    });
    open("#/juegos/5");
    await screen.findByRole("heading", { name: "Agregar a mi registro" });
    fireEvent.click(screen.getByRole("button", { name: "Agregar a mi registro" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Este juego ya está en tu registro");
    expect(within(alert).getByRole("link", { name: "Ir a Mi registro" })).toHaveAttribute("href", "#/mi-registro");
  });

  it("un 422 de la fecha se muestra junto al campo", async () => {
    signIn();
    mockApi({
      "GET /api/v1/games/5": () => json(200, fullGame(5, { has_details: true })),
      "POST /api/v1/me/games": () =>
        unprocessable(
          ["body", "status_date"],
          "value_error",
          "Value error, La fecha no puede estar más de un día en el futuro.",
        ),
    });
    open("#/juegos/5");
    await screen.findByRole("heading", { name: "Agregar a mi registro" });
    fireEvent.change(screen.getByLabelText("Fecha (opcional)"), { target: { value: "2030-01-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar a mi registro" }));
    const field = screen.getByLabelText("Fecha (opcional)");
    await waitFor(() => expect(field).toHaveAttribute("aria-invalid", "true"));
    expect(field).toHaveAccessibleDescription(/más de un día en el futuro/);
  });

  it("un 401 al agregar borra el token y lleva a iniciar sesión", async () => {
    signIn();
    mockApi({
      "GET /api/v1/games/5": () => json(200, fullGame(5, { has_details: true })),
      "POST /api/v1/me/games": () => unauthorizedResponse(),
    });
    open("#/juegos/5");
    await screen.findByRole("heading", { name: "Agregar a mi registro" });
    fireEvent.click(screen.getByRole("button", { name: "Agregar a mi registro" }));
    await waitFor(() => expect(window.location.hash).toBe("#/entrar"));
    expect(window.sessionStorage.getItem("rgl.token")).toBeNull();
  });
});
