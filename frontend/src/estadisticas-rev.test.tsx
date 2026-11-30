import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deferred, json, mockApi, open, page, signIn, userGameItem } from "./test/api";
import { completedGame, stats } from "./test/olab";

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

describe("Estadísticas: correcciones de la revisión", () => {
  it("el encabezado del año se lee solo ('2026') y el total va aparte", async () => {
    signIn();
    const api = mockApi({
      "GET /api/v1/me/stats": () =>
        json(200, stats({ completed_by_year: [{ year: 2026, total: 3, games: [completedGame(1, "Tetris", 3)] }] })),
    });
    open("#/estadisticas");
    const heading = await screen.findByRole("heading", { level: 3, name: "2026" });
    expect(heading).toHaveTextContent(/^2026$/);
    expect(within(screen.getByRole("region", { name: "2026" })).getByText("Total: 3")).toBeInTheDocument();
    expect(api.unhandled).toEqual([]);
  });

  it("un juego terminado con un id no válido sale sin enlace", async () => {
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
                games: [{ ...completedGame(1, "Raro"), user_game_id: "1/../../me" }, completedGame(2, "Normal")],
              },
            ],
          }),
        ),
    });
    open("#/estadisticas");
    expect(await screen.findByText("Raro")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Raro/ })).toBeNull();
    expect(screen.getByRole("link", { name: /Normal/ })).toHaveAttribute("href", "#/mi-registro/2");
  });
});

describe("Sugerencia: correcciones de la revisión", () => {
  const first = userGameItem(12, "Pokémon Rojo", { status: "backlog" });
  const second = userGameItem(13, "Tetris", { status: "backlog" });

  it("una sugerencia con un id no válido sale sin enlace", async () => {
    signIn();
    mockApi({
      "GET /api/v1/platforms": () => json(200, PLATFORMS),
      "GET /api/v1/me/suggestion": () => json(200, { ...first, id: "12/../x" }),
    });
    open("#/sugerencia");
    fireEvent.click(await screen.findByRole("button", { name: "¿Qué juego ahora?" }));
    expect(await screen.findByText("Pokémon Rojo")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Pokémon Rojo" })).toBeNull();
  });

  it("una respuesta que llega tras cambiar de consola no se muestra", async () => {
    signIn();
    const late = deferred();
    const api = mockApi({
      "GET /api/v1/platforms": () => json(200, PLATFORMS),
      "GET /api/v1/me/suggestion": () => late.promise,
    });
    open("#/sugerencia");
    await screen.findByRole("option", { name: "Super Nintendo" });
    fireEvent.click(screen.getByRole("button", { name: "¿Qué juego ahora?" }));
    await waitFor(() => expect(api.count("GET", "/api/v1/me/suggestion")).toBe(1));
    fireEvent.change(screen.getByLabelText("Consola (opcional)"), { target: { value: "9" } });
    await act(async () => {
      late.resolve(json(200, first));
      await late.promise;
    });
    expect(screen.queryByRole("link", { name: "Pokémon Rojo" })).toBeNull();
    expect(screen.getByRole("button", { name: "¿Qué juego ahora?" })).toBeInTheDocument();
    expect(screen.queryByText("Buscando un juego...")).toBeNull();
  });

  it("con dos peticiones que responden en orden inverso se queda la última", async () => {
    signIn();
    const one = deferred();
    const two = deferred();
    const queue = [one, two];
    const api = mockApi({
      "GET /api/v1/platforms": () => json(200, PLATFORMS),
      "GET /api/v1/me/suggestion": () => queue.shift()!.promise,
    });
    open("#/sugerencia");
    await screen.findByRole("option", { name: "Super Nintendo" });
    fireEvent.click(screen.getByRole("button", { name: "¿Qué juego ahora?" }));
    await waitFor(() => expect(api.count("GET", "/api/v1/me/suggestion")).toBe(1));
    fireEvent.change(screen.getByLabelText("Consola (opcional)"), { target: { value: "9" } });
    fireEvent.click(screen.getByRole("button", { name: "¿Qué juego ahora?" }));
    await waitFor(() => expect(api.count("GET", "/api/v1/me/suggestion")).toBe(2));
    await act(async () => {
      two.resolve(json(200, second));
      await two.promise;
    });
    expect(await screen.findByRole("link", { name: "Tetris" })).toBeInTheDocument();
    await act(async () => {
      one.resolve(json(200, first));
      await one.promise;
    });
    expect(screen.getByRole("link", { name: "Tetris" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Pokémon Rojo" })).toBeNull();
  });
});
