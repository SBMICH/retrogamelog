import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createSetup,
  deleteDevice,
  deleteSetup,
  updateDevice,
  updateSetup,
} from "./api/devices";
import { MAX_ID } from "./api/ids";
import { getSuggestion } from "./api/stats";
import { TOKEN, json, mockApi, open, page, signIn, userGameDetail } from "./test/api";
import { MODELS, device, setup } from "./test/olab";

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
  vi.restoreAllMocks();
});

describe("dispositivos, configuraciones y sugerencia no llaman a fetch con un ID no válido", () => {
  const calls: [string, (id: number) => Promise<unknown>][] = [
    ["updateDevice", (id) => updateDevice(TOKEN, id, { nickname: "x" })],
    ["deleteDevice", (id) => deleteDevice(TOKEN, id)],
    ["createSetup", (id) => createSetup(TOKEN, id, { device_id: 1, performance: "perfect" })],
    ["updateSetup", (id) => updateSetup(TOKEN, id, { performance: "perfect" })],
    ["deleteSetup", (id) => deleteSetup(TOKEN, id)],
    // null es "sin filtro" y es válido; aquí se prueba solo lo que no lo es.
    ["getSuggestion (consola)", (id) => getSuggestion(TOKEN, id ?? Number.NaN)],
  ];

  it.each(calls)("%s", async (_name, call) => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    for (const id of BAD_IDS) {
      await expect(call(id as number)).rejects.toThrow("Identificador no válido.");
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sin filtro (null) sí pide la sugerencia, sin platform_id", async () => {
    const api = mockApi({
      "GET /api/v1/me/suggestion": () => json(404, { detail: "No tienes juegos en el backlog." }),
    });
    await expect(getSuggestion(TOKEN, null)).rejects.toThrow();
    expect(api.last("GET", "/api/v1/me/suggestion")!.params.has("platform_id")).toBe(false);
  });
});

describe("pantallas con un ID raro en la respuesta", () => {
  it("un dispositivo con un id que intentaría salir de /devices no llega a fetch al borrarlo", async () => {
    signIn();
    const api = mockApi({
      "GET /api/v1/me/devices": () => json(200, page([{ ...device(1), id: "1/../../me" }])),
      "GET /api/v1/device-models": () => json(200, page(MODELS)),
    });
    open("#/dispositivos");
    fireEvent.click(await screen.findByRole("button", { name: /^Borrar / }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, borrar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Ocurrió un error inesperado.");
    expect(api.calls.filter((call) => call.method === "DELETE")).toHaveLength(0);
    expect(api.calls.every((call) => !call.path.includes(".."))).toBe(true);
  });

  it("una configuración con un id raro no llega a fetch al borrarla", async () => {
    signIn();
    const api = mockApi({
      "GET /api/v1/me/games/7": () =>
        json(200, userGameDetail(7, { setups: [{ ...setup(3), id: "3/../../me" }] })),
      "GET /api/v1/me/devices": () => json(200, page([device(1)])),
      "GET /api/v1/emulators": () => json(200, page([])),
    });
    open("#/mi-registro/7");
    fireEvent.click(await screen.findByRole("button", { name: /^Borrar configuración de / }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, borrar" }));
    await waitFor(() => expect(screen.getAllByRole("alert").length).toBeGreaterThan(0));
    expect(api.calls.filter((call) => call.method === "DELETE")).toHaveLength(0);
  });
});
