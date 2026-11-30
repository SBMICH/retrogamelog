import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  json,
  mockApi,
  noContent,
  open,
  page,
  signIn,
  unauthorizedResponse,
  userGameDetail,
} from "./test/api";
import { EMULATORS, device, setup } from "./test/olab";

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.location.hash = "";
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// `name` ya incluye la marca, como en los datos reales.
const POCKET = { id: 7, brand: "Analogue", name: "Analogue Pocket" };
const POCKET_DEVICE = device(1, POCKET, "La de viaje");

function pocketApi(
  state: { setups: Record<string, unknown>[] },
  extra: Parameters<typeof mockApi>[0] = {},
) {
  return mockApi({
    "GET /api/v1/me/games/7": () => json(200, userGameDetail(7, { setups: state.setups })),
    "GET /api/v1/me/devices": () => json(200, page([POCKET_DEVICE])),
    "GET /api/v1/emulators": () => json(200, page(EMULATORS)),
    ...extra,
  });
}

describe("Cómo corrió: correcciones de la revisión", () => {
  it("muestra el modelo sin repetir la marca y los botones dicen a qué fila se refieren", async () => {
    signIn();
    const api = pocketApi({
      setups: [
        setup(3, { device: POCKET_DEVICE, performance: "perfect" }),
        setup(4, { device: POCKET_DEVICE, performance: "issues" }),
      ],
    });
    open("#/mi-registro/7");
    const list = within(await screen.findByRole("list", { name: "Configuraciones" }));
    expect(list.getAllByText("Analogue Pocket · La de viaje")).toHaveLength(2);
    expect(document.body.textContent).not.toMatch(/Analogue Analogue/);
    expect(
      within(await screen.findByLabelText("Dispositivo")).getAllByRole("option").map((o) => o.textContent),
    ).toEqual(["Analogue Pocket · La de viaje"]);
    expect(
      await list.findByRole("button", { name: "Corregir Analogue Pocket · La de viaje (Perfecto)" }),
    ).toHaveTextContent("Corregir");
    expect(list.getByRole("button", { name: "Corregir Analogue Pocket · La de viaje (Con fallos)" })).toBeInTheDocument();
    expect(
      list.getByRole("button", { name: "Borrar configuración de Analogue Pocket · La de viaje (Perfecto)" }),
    ).toHaveTextContent("Borrar configuración");
    expect(api.unhandled).toEqual([]);
  });

  it("un 401 al agregar una configuración lleva a iniciar sesión", async () => {
    signIn();
    pocketApi({ setups: [] }, { "POST /api/v1/me/games/7/setups": () => unauthorizedResponse() });
    open("#/mi-registro/7");
    await screen.findByLabelText("Dispositivo");
    fireEvent.click(screen.getByRole("button", { name: "Agregar configuración" }));
    await waitFor(() => expect(window.location.hash).toBe("#/entrar"));
    expect(window.sessionStorage.getItem("rgl.token")).toBeNull();
  });

  it("un 401 al corregir una configuración lleva a iniciar sesión", async () => {
    signIn();
    pocketApi(
      { setups: [setup(3, { device: POCKET_DEVICE })] },
      { "PATCH /api/v1/me/setups/3": () => unauthorizedResponse() },
    );
    open("#/mi-registro/7");
    const list = await screen.findByRole("list", { name: "Configuraciones" });
    fireEvent.click(await within(list).findByRole("button", { name: /^Corregir / }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() => expect(window.location.hash).toBe("#/entrar"));
    expect(window.sessionStorage.getItem("rgl.token")).toBeNull();
  });

  it("cancelar la edición borra el error que había", async () => {
    signIn();
    pocketApi(
      { setups: [setup(3, { device: POCKET_DEVICE })] },
      { "PATCH /api/v1/me/setups/3": () => json(400, { detail: "El dispositivo no existe." }) },
    );
    open("#/mi-registro/7");
    const list = await screen.findByRole("list", { name: "Configuraciones" });
    fireEvent.click(await within(list).findByRole("button", { name: /^Corregir / }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    expect(await screen.findByText("El dispositivo no existe.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByText("El dispositivo no existe.")).toBeNull();
  });

  it("el foco va al primer campo al corregir, vuelve al botón al cancelar y pasa al título al borrar", async () => {
    signIn();
    const state = { setups: [setup(3, { device: POCKET_DEVICE })] };
    pocketApi(state, {
      "DELETE /api/v1/me/setups/3": () => {
        state.setups = [];
        return noContent();
      },
    });
    open("#/mi-registro/7");
    const list = await screen.findByRole("list", { name: "Configuraciones" });
    fireEvent.click(await within(list).findByRole("button", { name: /^Corregir / }));
    expect(document.activeElement).toBe(document.getElementById("setup-3-device"));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(document.activeElement).toBe(within(list).getByRole("button", { name: /^Corregir / }));

    fireEvent.click(within(list).getByRole("button", { name: /^Borrar configuración de / }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, borrar" }));
    await waitFor(() => expect(screen.queryByRole("list", { name: "Configuraciones" })).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Cómo corrió" }));
  });

  it("un 404 al borrar una configuración que ya no existe la quita de la lista", async () => {
    signIn();
    const state = { setups: [setup(3, { device: POCKET_DEVICE })] };
    pocketApi(state, {
      "DELETE /api/v1/me/setups/3": () => {
        state.setups = []; // alguien ya la había borrado
        return json(404, { detail: "No existe la configuración." });
      },
    });
    open("#/mi-registro/7");
    const list = await screen.findByRole("list", { name: "Configuraciones" });
    fireEvent.click(await within(list).findByRole("button", { name: /^Borrar configuración de / }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, borrar" }));
    await waitFor(() => expect(screen.queryByRole("list", { name: "Configuraciones" })).toBeNull());
    expect(screen.queryByText(/No existe la configuración/)).toBeNull();
  });
});
