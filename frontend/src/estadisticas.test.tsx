import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { averageRatingView } from "./lib/format";
import {
  PLATFORM,
  json,
  mockApi,
  networkDown,
  open,
  page,
  signIn,
  unauthorizedResponse,
  userGameItem,
} from "./test/api";
import { completedGame, emptyStats, stats } from "./test/olab";

const SNES = { id: 9, name: "Super Nintendo", short_name: "SNES" };
const PLATFORMS = page([
  { id: 4, name: "Game Boy", short_name: "GB", manufacturer: "Nintendo" },
  { id: 9, name: "Super Nintendo", short_name: "SNES", manufacturer: "Nintendo" },
]);

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.location.hash = "";
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("calificación media en estrellas exactas", () => {
  it.each([
    [7.3, 73, "3,7 de 5"],
    [7.2, 72, "3,6 de 5"],
    [7.5, 75, "3,8 de 5"], // 3,75 sube
    [7.0, 70, "3,5 de 5"],
    [1.0, 10, "0,5 de 5"],
    [1.1, 11, "0,6 de 5"], // 0,55 sube
    [10, 100, "5,0 de 5"],
    [9.9, 99, "5,0 de 5"], // 4,95 sube
  ])("%s: rellena %s por ciento y dice %s", (average, percent, text) => {
    expect(averageRatingView(average)).toEqual({ percent, text });
  });

  it("sin calificaciones dice 'Sin calificar' y no rellena nada", () => {
    expect(averageRatingView(null)).toEqual({ percent: 0, text: "Sin calificar" });
  });
});

describe("Mis estadísticas (#/estadisticas)", () => {
  it("sin sesión lleva a iniciar sesión y no pide nada", async () => {
    const api = mockApi({});
    open("#/estadisticas");
    await waitFor(() => expect(window.location.hash).toBe("#/entrar"));
    expect(api.calls).toHaveLength(0);
  });

  it("con un token caducado (401) lo borra y lleva a iniciar sesión", async () => {
    signIn();
    mockApi({ "GET /api/v1/me/stats": () => unauthorizedResponse() });
    open("#/estadisticas");
    await waitFor(() => expect(window.location.hash).toBe("#/entrar"));
    expect(window.sessionStorage.getItem("rgl.token")).toBeNull();
    expect(await screen.findByText(/Tu sesión caducó/)).toBeInTheDocument();
  });

  it("muestra los totales por estado y los juegos por consola", async () => {
    signIn();
    const api = mockApi({
      "GET /api/v1/me/stats": () =>
        json(
          200,
          stats({
            total: 7,
            by_status: { playing: 1, backlog: 2, completed: 3, dropped: 1 },
            by_platform: [
              { platform: PLATFORM, count: 5 },
              { platform: SNES, count: 2 },
            ],
          }),
        ),
    });
    const { container } = open("#/estadisticas");
    expect(await screen.findByText("Terminado")).toBeInTheDocument();
    const statuses = within(container.querySelectorAll<HTMLElement>(".stat-list")[0]);
    for (const [name, count] of [["Jugando", "1"], ["Próximo", "2"], ["Terminado", "3"], ["Abandonado", "1"]]) {
      expect(statuses.getByText(name).closest("li")).toHaveTextContent(count);
    }
    const platforms = within(container.querySelectorAll<HTMLElement>(".stat-list")[1]);
    expect(platforms.getByText("Game Boy").closest("li")).toHaveTextContent("5");
    expect(platforms.getByText("Super Nintendo").closest("li")).toHaveTextContent("2");
    // Barras simples: la consola con más juegos llena el 100 % y la otra, su parte (2 de 5).
    const width = (name: string) =>
      platforms.getByText(name).closest("li")!.querySelector<HTMLElement>(".bar-fill")!.style.width;
    expect(width("Game Boy")).toBe("100%");
    expect(width("Super Nintendo")).toBe("40%");
    expect(statuses.getByText("Terminado").closest("li")!.querySelector<HTMLElement>(".bar-fill")!.style.width).toBe(
      "43%",
    );
    expect(api.last("GET", "/api/v1/me/stats")!.auth).toMatch(/^Bearer /);
    expect(api.unhandled).toEqual([]);
    expect(screen.getByRole("heading", { level: 1, name: "Mis estadísticas" })).toBeInTheDocument();
  });

  it("la calificación media se dibuja en estrellas exactas con texto accesible", async () => {
    signIn();
    mockApi({ "GET /api/v1/me/stats": () => json(200, stats({ average_rating: 7.3, rated_count: 4 })) });
    const { container } = open("#/estadisticas");
    const stars = await screen.findByRole("img", { name: "3,7 de 5 estrellas" });
    expect(stars.querySelector<HTMLElement>(".fill")!.style.width).toBe("73%");
    expect(screen.getByText("3,7 de 5")).toBeInTheDocument();
    expect(screen.getByText("Sobre 4 juegos calificados.")).toBeInTheDocument();
    expect(container.querySelectorAll(".stars5 svg")).toHaveLength(10);
  });

  it("sin calificaciones dice 'Sin calificar'", async () => {
    signIn();
    mockApi({ "GET /api/v1/me/stats": () => json(200, stats({ average_rating: null, rated_count: 0 })) });
    open("#/estadisticas");
    const stars = await screen.findByRole("img", { name: "Sin calificar" });
    expect(stars.querySelector<HTMLElement>(".fill")!.style.width).toBe("0%");
  });

  it("terminados por año: del más reciente al más antiguo, con el total y cada juego una vez", async () => {
    signIn();
    mockApi({
      "GET /api/v1/me/stats": () =>
        json(
          200,
          stats({
            completed_by_year: [
              {
                year: 2026,
                total: 3,
                games: [completedGame(1, "Pokémon Rojo", 2), completedGame(2, "Tetris", 1)],
              },
              { year: 2024, total: 1, games: [completedGame(3, "Metroid", 1)] },
            ],
          }),
        ),
    });
    const { container } = open("#/estadisticas");
    await screen.findByRole("heading", { level: 3, name: /2026/ });
    const headings = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual(["2026", "2024"]);

    const y2026 = within(screen.getByRole("region", { name: /2026/ }));
    const links = y2026.getAllByRole("link");
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute("href", "#/mi-registro/1");
    // Dos veces: número pequeño dentro del marco de la carátula, con texto para lectores.
    expect(links[0]).toHaveTextContent("Pokémon Rojo");
    expect(within(links[0]).getByText("terminado 2 veces")).toBeInTheDocument();
    expect(links[0].querySelector(".times")).toHaveTextContent("2");
    expect(links[0].querySelector(".times [aria-hidden='true']")).toHaveTextContent("2");
    // Una sola vez: sin número.
    expect(links[1]).toHaveTextContent("Tetris");
    expect(links[1].querySelector(".times")).toBeNull();
    expect(within(links[1]).queryByText(/terminado/)).toBeNull();
    // Todo juego va dentro de su marco.
    expect(container.querySelectorAll(".year-game .frame")).toHaveLength(3);
  });

  it("aunque la respuesta venga desordenada, los años salen del más reciente al más antiguo", async () => {
    signIn();
    mockApi({
      "GET /api/v1/me/stats": () =>
        json(
          200,
          stats({
            completed_by_year: [
              { year: 2022, total: 1, games: [completedGame(3, "Metroid")] },
              { year: 2025, total: 1, games: [completedGame(4, "Zelda")] },
            ],
          }),
        ),
    });
    open("#/estadisticas");
    await screen.findByRole("heading", { level: 3, name: /2025/ });
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "2025",
      "2022",
    ]);
  });

  it("usa la carátula si la hay y el icono si no, siempre dentro del marco", async () => {
    signIn();
    mockApi({
      "GET /api/v1/me/stats": () =>
        json(
          200,
          stats({
            completed_by_year: [
              {
                year: 2026,
                total: 2,
                games: [
                  completedGame(1, "Con carátula", 1, "https://media.retroachievements.org/Images/cover1.png"),
                  completedGame(2, "Con icono", 1),
                ],
              },
            ],
          }),
        ),
    });
    const { container } = open("#/estadisticas");
    await screen.findByText("Con carátula");
    const frames = container.querySelectorAll(".year-game .frame");
    expect(frames).toHaveLength(2);
    expect(frames[0].querySelector("img")).toHaveAttribute("src", "https://media.retroachievements.org/Images/cover1.png");
    expect(frames[1]).toHaveClass("icon");
    expect(frames[1].querySelector("img")).toHaveAttribute("src", expect.stringContaining("/Images/00102.png"));
  });

  it("sin juegos terminados lo dice", async () => {
    signIn();
    mockApi({ "GET /api/v1/me/stats": () => json(200, stats()) });
    open("#/estadisticas");
    expect(await screen.findByText("Todavía no terminaste ningún juego.")).toBeInTheDocument();
  });

  it("un usuario sin juegos ve un mensaje que invita a buscar, no un panel vacío", async () => {
    signIn();
    mockApi({ "GET /api/v1/me/stats": () => json(200, emptyStats()) });
    open("#/estadisticas");
    const notice = await screen.findByRole("status");
    expect(notice).toHaveTextContent("Aún no tienes juegos");
    expect(within(notice).getByRole("link", { name: "Busca un juego" })).toHaveAttribute("href", "#/juegos");
    expect(screen.queryByText("Por estado")).toBeNull();
    expect(screen.queryByText("Calificación media")).toBeNull();
  });

  it("un fallo avisa y permite reintentar", async () => {
    signIn();
    let down = true;
    mockApi({
      "GET /api/v1/me/stats": () => (down ? networkDown() : json(200, stats())),
    });
    open("#/estadisticas");
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo contactar con el servidor");
    down = false;
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("Por estado")).toBeInTheDocument();
  });

  it("un error del servidor (500) muestra un aviso general", async () => {
    signIn();
    mockApi({ "GET /api/v1/me/stats": () => json(500, { detail: "boom" }) });
    open("#/estadisticas");
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudieron cargar tus estadísticas");
  });
});

describe("Sugerencia (#/sugerencia)", () => {
  const item = userGameItem(12, "Pokémon Rojo", { status: "backlog", priority: 1 });
  const other = userGameItem(13, "Tetris", { status: "backlog" });

  it("sin sesión lleva a iniciar sesión y no pide nada", async () => {
    const api = mockApi({});
    open("#/sugerencia");
    await waitFor(() => expect(window.location.hash).toBe("#/entrar"));
    expect(api.calls).toHaveLength(0);
  });

  it("un 401 al pedir la sugerencia borra el token y lleva a iniciar sesión", async () => {
    signIn();
    mockApi({
      "GET /api/v1/platforms": () => json(200, PLATFORMS),
      "GET /api/v1/me/suggestion": () => unauthorizedResponse(),
    });
    open("#/sugerencia");
    fireEvent.click(await screen.findByRole("button", { name: "¿Qué juego ahora?" }));
    await waitFor(() => expect(window.location.hash).toBe("#/entrar"));
    expect(window.sessionStorage.getItem("rgl.token")).toBeNull();
  });

  it("no pide nada hasta pulsar el botón; luego muestra el juego con enlace a su detalle", async () => {
    signIn();
    const api = mockApi({
      "GET /api/v1/platforms": () => json(200, PLATFORMS),
      "GET /api/v1/me/suggestion": () => json(200, item),
    });
    open("#/sugerencia");
    const button = await screen.findByRole("button", { name: "¿Qué juego ahora?" });
    expect(api.count("GET", "/api/v1/me/suggestion")).toBe(0);
    fireEvent.click(button);
    const link = await screen.findByRole("link", { name: "Pokémon Rojo" });
    expect(link).toHaveAttribute("href", "#/mi-registro/12");
    expect(screen.getByText("Prioridad alta")).toBeInTheDocument();
    const call = api.last("GET", "/api/v1/me/suggestion")!;
    expect(call.params.has("platform_id")).toBe(false);
    expect(call.auth).toMatch(/^Bearer /);
    expect(api.unhandled).toEqual([]);
  });

  it("filtra por consola y 'Pedir otro' vuelve a pedir con el mismo filtro", async () => {
    signIn();
    let next = item;
    const api = mockApi({
      "GET /api/v1/platforms": () => json(200, PLATFORMS),
      "GET /api/v1/me/suggestion": () => json(200, next),
    });
    open("#/sugerencia");
    await screen.findByRole("option", { name: "Super Nintendo" });
    fireEvent.change(screen.getByLabelText("Consola (opcional)"), { target: { value: "9" } });
    fireEvent.click(screen.getByRole("button", { name: "¿Qué juego ahora?" }));
    await screen.findByRole("link", { name: "Pokémon Rojo" });
    expect(api.last("GET", "/api/v1/me/suggestion")!.params.get("platform_id")).toBe("9");

    next = other;
    fireEvent.click(screen.getByRole("button", { name: "Pedir otro" }));
    expect(await screen.findByRole("link", { name: "Tetris" })).toHaveAttribute("href", "#/mi-registro/13");
    expect(screen.queryByRole("link", { name: "Pokémon Rojo" })).toBeNull();
    expect(api.count("GET", "/api/v1/me/suggestion")).toBe(2);
    expect(api.last("GET", "/api/v1/me/suggestion")!.params.get("platform_id")).toBe("9");
  });

  it("un 404 sin filtro dice que no hay juegos en Próximo y enlaza a Buscar juegos", async () => {
    signIn();
    mockApi({
      "GET /api/v1/platforms": () => json(200, PLATFORMS),
      "GET /api/v1/me/suggestion": () => json(404, { detail: "No tienes juegos en el backlog." }),
    });
    open("#/sugerencia");
    fireEvent.click(await screen.findByRole("button", { name: "¿Qué juego ahora?" }));
    const notice = await screen.findByText(/No tienes juegos en Próximo\./);
    expect(notice).not.toHaveTextContent("de esa consola");
    expect(within(notice).getByRole("link", { name: "Buscar juegos" })).toHaveAttribute("href", "#/juegos");
  });

  it("un 404 con filtro lo dice para esa consola", async () => {
    signIn();
    mockApi({
      "GET /api/v1/platforms": () => json(200, PLATFORMS),
      "GET /api/v1/me/suggestion": () =>
        json(404, { detail: "No tienes juegos en el backlog de esa consola." }),
    });
    open("#/sugerencia");
    await screen.findByRole("option", { name: "Super Nintendo" });
    fireEvent.change(screen.getByLabelText("Consola (opcional)"), { target: { value: "9" } });
    fireEvent.click(screen.getByRole("button", { name: "¿Qué juego ahora?" }));
    const notice = await screen.findByText(/No tienes juegos en Próximo de Super Nintendo\./);
    expect(within(notice).getByRole("link", { name: "Buscar juegos" })).toHaveAttribute("href", "#/juegos");
  });

  it("un 404 al pedir otro quita la sugerencia anterior", async () => {
    signIn();
    let empty = false;
    mockApi({
      "GET /api/v1/platforms": () => json(200, PLATFORMS),
      "GET /api/v1/me/suggestion": () =>
        empty ? json(404, { detail: "No tienes juegos en el backlog." }) : json(200, item),
    });
    open("#/sugerencia");
    fireEvent.click(await screen.findByRole("button", { name: "¿Qué juego ahora?" }));
    await screen.findByRole("link", { name: "Pokémon Rojo" });
    empty = true;
    fireEvent.click(screen.getByRole("button", { name: "Pedir otro" }));
    await screen.findByText(/No tienes juegos en Próximo/);
    expect(screen.queryByRole("link", { name: "Pokémon Rojo" })).toBeNull();
  });

  it("cambiar la consola limpia la sugerencia anterior", async () => {
    signIn();
    mockApi({
      "GET /api/v1/platforms": () => json(200, PLATFORMS),
      "GET /api/v1/me/suggestion": () => json(200, item),
    });
    open("#/sugerencia");
    await screen.findByRole("option", { name: "Super Nintendo" });
    fireEvent.click(screen.getByRole("button", { name: "¿Qué juego ahora?" }));
    await screen.findByRole("link", { name: "Pokémon Rojo" });
    fireEvent.change(screen.getByLabelText("Consola (opcional)"), { target: { value: "9" } });
    expect(screen.queryByRole("link", { name: "Pokémon Rojo" })).toBeNull();
    expect(screen.getByRole("button", { name: "¿Qué juego ahora?" })).toBeInTheDocument();
  });

  it("un fallo de red o un 500 avisa y se puede volver a pulsar", async () => {
    signIn();
    let mode: "down" | "ok" = "down";
    mockApi({
      "GET /api/v1/platforms": () => json(200, PLATFORMS),
      "GET /api/v1/me/suggestion": () => (mode === "down" ? networkDown() : json(200, item)),
    });
    open("#/sugerencia");
    fireEvent.click(await screen.findByRole("button", { name: "¿Qué juego ahora?" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo contactar con el servidor");
    mode = "ok";
    fireEvent.click(screen.getByRole("button", { name: "¿Qué juego ahora?" }));
    expect(await screen.findByRole("link", { name: "Pokémon Rojo" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("si no cargan las consolas lo avisa y la sugerencia sigue funcionando", async () => {
    signIn();
    mockApi({
      "GET /api/v1/platforms": () => json(500, { detail: "x" }),
      "GET /api/v1/me/suggestion": () => json(200, item),
    });
    open("#/sugerencia");
    expect(await screen.findByText(/el filtro por consola no está disponible/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "¿Qué juego ahora?" }));
    expect(await screen.findByRole("link", { name: "Pokémon Rojo" })).toBeInTheDocument();
  });
});
