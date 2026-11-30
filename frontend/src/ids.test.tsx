import { screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchGameDetails, getGame } from "./api/catalog";
import { MAX_ID, idSegment, isValidId } from "./api/ids";
import {
  addLogEntry,
  deleteLogEntry,
  deleteMyGame,
  getMyGame,
  updateLogEntry,
  updateMyGame,
} from "./api/tracker";
import { TOKEN, fullGame, json, mockApi, open, signIn } from "./test/api";

// Valores que no deben llegar nunca a una dirección de la API.
const BAD_IDS: unknown[] = [
  "1/../../me",
  "5",
  Number.NaN,
  Number.POSITIVE_INFINITY,
  0,
  -3,
  1.5,
  MAX_ID + 1,
  null,
  undefined,
];

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.location.hash = "";
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("isValidId e idSegment", () => {
  it("aceptan enteros de 1 a MAX_ID", () => {
    for (const id of [1, 42, MAX_ID]) {
      expect(isValidId(id)).toBe(true);
      expect(idSegment(id)).toBe(String(id));
    }
  });

  it.each(BAD_IDS.map((id) => [String(id), id]))("rechazan %s", (_name, id) => {
    expect(isValidId(id)).toBe(false);
    expect(() => idSegment(id)).toThrow("Identificador no válido.");
  });
});

describe("las funciones de la API no llaman a fetch con un ID no válido", () => {
  const calls: [string, (id: number) => Promise<unknown>][] = [
    ["getGame", (id) => getGame(id)],
    ["fetchGameDetails", (id) => fetchGameDetails(TOKEN, id)],
    ["getMyGame", (id) => getMyGame(TOKEN, id)],
    ["updateMyGame", (id) => updateMyGame(TOKEN, id, { rating: 8 })],
    ["deleteMyGame", (id) => deleteMyGame(TOKEN, id)],
    ["addLogEntry", (id) => addLogEntry(TOKEN, id, { kind: "note" })],
    ["updateLogEntry", (id) => updateLogEntry(TOKEN, id, { note: "x" })],
    ["deleteLogEntry", (id) => deleteLogEntry(TOKEN, id)],
  ];

  it.each(calls)("%s", async (_name, call) => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    for (const id of BAD_IDS) {
      await expect(call(id as number)).rejects.toThrow("Identificador no válido.");
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("ficha del juego con un ID raro en la respuesta", () => {
  it("no pide los detalles a una dirección construida con ese ID", async () => {
    signIn();
    // La API (o algo entre medias) devuelve un id que intentaría salir de /games.
    const api = mockApi({
      "GET /api/v1/games/5": () => json(200, fullGame(5, { id: "1/../../me" })),
    });
    open("#/juegos/5");
    expect(await screen.findByRole("heading", { name: "Pokémon Rojo" })).toBeInTheDocument();
    await waitFor(() => expect(api.calls.length).toBeGreaterThanOrEqual(1));
    // Solo la carga de la ficha llegó a fetch; la descarga de detalles se cortó antes.
    expect(api.calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      "GET /api/v1/games/5",
    ]);
    expect(api.unhandled).toEqual([]);
  });
});
