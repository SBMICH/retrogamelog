import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fullGame,
  gameItem,
  json,
  mockApi,
  networkDown,
  open,
  page,
  signIn,
  unauthorizedResponse,
} from "./test/api";

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.location.hash = "";
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const PLATFORMS = page([{ id: 4, name: "Game Boy", short_name: "GB", manufacturer: "Nintendo" }]);

describe("ficha: casos que faltaban", () => {
  it("pide los detalles exactamente una vez aunque la API siga diciendo has_details false, también en StrictMode", async () => {
    signIn();
    // Un juego que no viene de RetroAchievements: la API responde con la ficha tal como está.
    const api = mockApi({
      "GET /api/v1/games/5": () => json(200, fullGame(5)),
      "POST /api/v1/games/5/details": () => json(200, fullGame(5)),
    });
    open("#/juegos/5", { strict: true });
    await screen.findByRole("heading", { name: "Pokémon Rojo" });
    await waitFor(() =>
      expect(api.count("POST", "/api/v1/games/5/details")).toBeGreaterThanOrEqual(1),
    );
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(api.count("POST", "/api/v1/games/5/details")).toBe(1);
  });

  it("un 401 al pedir los detalles borra el token y la ficha sigue", async () => {
    signIn();
    mockApi({
      "GET /api/v1/games/5": () => json(200, fullGame(5)),
      "POST /api/v1/games/5/details": () => unauthorizedResponse(),
    });
    open("#/juegos/5");
    await waitFor(() => expect(window.sessionStorage.getItem("rgl.token")).toBeNull());
    expect(screen.getByRole("heading", { name: "Pokémon Rojo" })).toBeInTheDocument();
    expect(window.location.hash).toBe("#/juegos/5");
    expect(await screen.findAllByRole("link", { name: "Inicia sesión" })).not.toHaveLength(0);
  });

  it("un 429 sin Retry-After usa el texto de respaldo", async () => {
    signIn();
    mockApi({
      "GET /api/v1/games/5": () => json(200, fullGame(5)),
      "POST /api/v1/games/5/details": () => json(429, { detail: "Demasiadas descargas" }),
    });
    open("#/juegos/5");
    expect(await screen.findByRole("alert")).toHaveTextContent("Inténtalo más tarde");
  });

  it("un fallo de red al cargar la ficha permite reintentar", async () => {
    let calls = 0;
    mockApi({
      "GET /api/v1/games/5": () => (++calls === 1 ? networkDown() : json(200, fullGame(5))),
    });
    open("#/juegos/5");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No se pudo contactar con el servidor",
    );
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("heading", { name: "Pokémon Rojo" })).toBeInTheDocument();
  });

  it("un fallo de red al pedir detalles o al agregar avisa y deja la ficha", async () => {
    signIn();
    mockApi({
      "GET /api/v1/games/5": () => json(200, fullGame(5)),
      "POST /api/v1/games/5/details": () => networkDown(),
      "POST /api/v1/me/games": () => networkDown(),
    });
    open("#/juegos/5");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No se pudo contactar con el servidor",
    );
    fireEvent.click(screen.getByRole("button", { name: "Agregar a mi registro" }));
    await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(2));
    expect(screen.getByRole("heading", { name: "Pokémon Rojo" })).toBeInTheDocument();
  });
});

describe("búsqueda: casos que faltaban", () => {
  it("un fallo de red se avisa y se puede reintentar", async () => {
    let calls = 0;
    mockApi({
      "GET /api/v1/platforms": () => json(200, PLATFORMS),
      "GET /api/v1/genres": () => json(200, page([])),
      "GET /api/v1/games": () =>
        ++calls === 1 ? networkDown() : json(200, page([gameItem(1, "Tetris")])),
    });
    open("#/juegos");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No se pudo contactar con el servidor",
    );
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("Tetris")).toBeInTheDocument();
  });

  it("si fallan las consolas o los géneros avisa junto a los filtros", async () => {
    mockApi({
      "GET /api/v1/platforms": () => json(500, { detail: "fallo" }),
      "GET /api/v1/genres": () => json(500, { detail: "fallo" }),
      "GET /api/v1/games": () => json(200, page([])),
    });
    open("#/juegos");
    expect(
      await screen.findByText(/No se pudieron cargar las listas de consolas y géneros/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Buscar" })).toBeInTheDocument();
  });
});

describe("carátulas", () => {
  it("una carátula rota cae al icono y un icono roto al mando, siempre dentro del marco", async () => {
    mockApi({
      "GET /api/v1/games/5": () =>
        json(
          200,
          fullGame(5, {
            has_details: true,
            cover_url: "https://media.retroachievements.org/Images/rota.png",
          }),
        ),
    });
    const { container } = open("#/juegos/5");
    const cover = await screen.findByRole("img", { name: "Carátula de Pokémon Rojo" });
    expect(cover.closest(".frame")).not.toBeNull();
    fireEvent.error(cover);
    await waitFor(() =>
      expect(screen.queryByRole("img", { name: "Carátula de Pokémon Rojo" })).toBeNull(),
    );
    const icon = container.querySelector(".lcd .frame.icon img");
    expect(icon).toHaveAttribute("src", expect.stringContaining("005.png"));
    fireEvent.error(icon!);
    await waitFor(() =>
      expect(container.querySelector(".lcd .frame.icon svg")).not.toBeNull(),
    );
  });

  it("solo acepta direcciones https:", async () => {
    mockApi({
      "GET /api/v1/games/5": () =>
        json(
          200,
          fullGame(5, {
            has_details: true,
            cover_url: "javascript:alert(1)",
            icon_url: "http://ejemplo.test/icono.png",
          }),
        ),
    });
    const { container } = open("#/juegos/5");
    await screen.findByRole("heading", { name: "Pokémon Rojo" });
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector(".lcd .frame.icon svg")).not.toBeNull();
  });
});
