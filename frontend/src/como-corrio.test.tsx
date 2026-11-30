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
  unprocessable,
  userGameDetail,
} from "./test/api";
import { EMULATORS, MODEL_GBC, MODEL_SWITCH, device, setup } from "./test/olab";

const DEVICES = [device(1, MODEL_GBC, "Mi portátil"), device(2, MODEL_SWITCH)];

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.location.hash = "";
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** El detalle del juego 7 con un estado vivo, más mis dispositivos y los emuladores. */
function setupApi(
  state: { setups: Record<string, unknown>[]; devices?: Record<string, unknown>[] },
  extra: Parameters<typeof mockApi>[0] = {},
) {
  return mockApi({
    "GET /api/v1/me/games/7": () => json(200, userGameDetail(7, { setups: state.setups })),
    "GET /api/v1/me/devices": () => json(200, page(state.devices ?? DEVICES)),
    "GET /api/v1/emulators": () => json(200, page(EMULATORS)),
    ...extra,
  });
}

describe("Cómo corrió (detalle de mi juego)", () => {
  it("muestra los cuatro rendimientos en español, con dispositivo, emulador y comentario", async () => {
    signIn();
    const api = setupApi({
      setups: [
        setup(1, { performance: "perfect", emulator: EMULATORS[0], comment: "Sin un solo fallo." }),
        setup(2, { performance: "playable" }),
        setup(3, { performance: "issues", device: DEVICES[1] }),
        setup(4, { performance: "unplayable" }),
      ],
    });
    open("#/mi-registro/7");
    const list = await screen.findByRole("list", { name: "Configuraciones" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(4);
    expect(items[0]).toHaveTextContent("Nintendo Game Boy Color · Mi portátil");
    expect(items[0]).toHaveTextContent("Perfecto");
    expect(items[0]).toHaveTextContent("Emulador: mGBA");
    expect(items[0]).toHaveTextContent("Sin un solo fallo.");
    expect(items[1]).toHaveTextContent("Jugable");
    expect(items[1]).toHaveTextContent("Sin emulador");
    expect(items[2]).toHaveTextContent("Nintendo Switch");
    expect(items[2]).toHaveTextContent("Con fallos");
    expect(items[3]).toHaveTextContent("Injugable");
    expect(screen.getByRole("heading", { name: "Cómo corrió" })).toBeInTheDocument();
    expect(api.unhandled).toEqual([]);
  });

  it("sin configuraciones lo dice y deja agregar la primera", async () => {
    signIn();
    setupApi({ setups: [] });
    open("#/mi-registro/7");
    expect(await screen.findByText(/Todavía no anotaste cómo corrió/)).toBeInTheDocument();
    const select = await screen.findByLabelText("Dispositivo");
    expect(within(select).getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Nintendo Game Boy Color · Mi portátil",
      "Nintendo Switch",
    ]);
    expect(
      within(screen.getByLabelText("Emulador (opcional)")).getAllByRole("option").map((o) => o.textContent),
    ).toEqual(["Sin emulador", "mGBA", "RetroArch"]);
    expect(
      within(screen.getByLabelText("Rendimiento")).getAllByRole("option").map((o) => o.textContent),
    ).toEqual(["Perfecto", "Jugable", "Con fallos", "Injugable"]);
  });

  it("sin dispositivos invita a registrar uno y no ofrece el formulario", async () => {
    signIn();
    setupApi({ setups: [], devices: [] });
    open("#/mi-registro/7");
    const link = await screen.findByRole("link", { name: "Ir a Mis dispositivos" });
    expect(link).toHaveAttribute("href", "#/dispositivos");
    expect(screen.queryByRole("button", { name: "Agregar configuración" })).toBeNull();
  });

  it("agrega una configuración con emulador y comentario, y la lista se actualiza", async () => {
    signIn();
    const state = { setups: [] as Record<string, unknown>[] };
    const api = setupApi(state, {
      "POST /api/v1/me/games/7/setups": ({ body }) => {
        const created = setup(9, {
          device: DEVICES[1],
          emulator: EMULATORS[1],
          performance: body!.performance as string,
          comment: body!.comment as string,
        });
        state.setups.push(created);
        return json(201, created);
      },
    });
    open("#/mi-registro/7");
    await screen.findByText(/Todavía no anotaste cómo corrió/);
    fireEvent.change(await screen.findByLabelText("Dispositivo"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Emulador (opcional)"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Rendimiento"), { target: { value: "perfect" } });
    fireEvent.change(screen.getByLabelText("Comentario (opcional)"), { target: { value: "Fluido" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar configuración" }));

    const list = await screen.findByRole("list", { name: "Configuraciones" });
    expect(list).toHaveTextContent("Nintendo Switch");
    expect(list).toHaveTextContent("Emulador: RetroArch");
    expect(list).toHaveTextContent("Perfecto");
    expect(list).toHaveTextContent("Fluido");
    expect(api.last("POST", "/api/v1/me/games/7/setups")!.body).toEqual({
      device_id: 2,
      performance: "perfect",
      emulator_id: 2,
      comment: "Fluido",
    });
    expect(screen.getByLabelText("Comentario (opcional)")).toHaveValue("");
    expect(api.unhandled).toEqual([]);
  });

  it("sin emulador ni comentario solo envía dispositivo y rendimiento", async () => {
    signIn();
    const api = setupApi(
      { setups: [] },
      { "POST /api/v1/me/games/7/setups": () => json(201, setup(9)) },
    );
    open("#/mi-registro/7");
    await screen.findByLabelText("Dispositivo");
    fireEvent.click(screen.getByRole("button", { name: "Agregar configuración" }));
    await waitFor(() => expect(api.count("POST", "/api/v1/me/games/7/setups")).toBe(1));
    expect(api.last("POST", "/api/v1/me/games/7/setups")!.body).toEqual({
      device_id: 1,
      performance: "playable",
    });
  });

  it("un 400 (dispositivo ajeno) y un 422 del comentario se muestran y conservan lo escrito", async () => {
    signIn();
    let answer: "400" | "422" = "400";
    setupApi(
      { setups: [] },
      {
        "POST /api/v1/me/games/7/setups": () =>
          answer === "400"
            ? json(400, { detail: "El dispositivo no existe." })
            : unprocessable(["body", "comment"], "string_too_long", "String should have at most 5000 characters"),
      },
    );
    open("#/mi-registro/7");
    fireEvent.change(await screen.findByLabelText("Comentario (opcional)"), { target: { value: "hola" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar configuración" }));
    expect(await screen.findByText("El dispositivo no existe.")).toBeInTheDocument();
    answer = "422";
    fireEvent.click(screen.getByRole("button", { name: "Agregar configuración" }));
    expect(await screen.findByText("No puede tener más de 5000 caracteres.")).toBeInTheDocument();
    expect(screen.getByLabelText("Comentario (opcional)")).toHaveValue("hola");
  });

  it("corrige una configuración y envía todos los campos, con null para lo vacío", async () => {
    signIn();
    const state = {
      setups: [setup(3, { emulator: EMULATORS[0], performance: "issues", comment: "Se traba" })],
    };
    const api = setupApi(state, {
      "PATCH /api/v1/me/setups/3": ({ body }) => {
        state.setups = [
          setup(3, { device: DEVICES[1], performance: body!.performance as string, emulator: null }),
        ];
        return json(200, state.setups[0]);
      },
    });
    open("#/mi-registro/7");
    const list = await screen.findByRole("list", { name: "Configuraciones" });
    fireEvent.click(await within(list).findByRole("button", { name: /^Corregir / }));
    const form = within(screen.getByRole("form", { name: /Corregir Nintendo Game Boy Color/ }));
    expect(form.getByLabelText("Emulador (opcional)")).toHaveValue("1");
    expect(form.getByLabelText("Rendimiento")).toHaveValue("issues");
    expect(form.getByLabelText("Comentario (opcional)")).toHaveValue("Se traba");
    fireEvent.change(form.getByLabelText("Dispositivo"), { target: { value: "2" } });
    fireEvent.change(form.getByLabelText("Emulador (opcional)"), { target: { value: "" } });
    fireEvent.change(form.getByLabelText("Rendimiento"), { target: { value: "playable" } });
    fireEvent.change(form.getByLabelText("Comentario (opcional)"), { target: { value: "" } });
    fireEvent.click(form.getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() => expect(screen.getByRole("list", { name: "Configuraciones" })).toHaveTextContent("Jugable"));
    expect(api.last("PATCH", "/api/v1/me/setups/3")!.body).toEqual({
      device_id: 2,
      performance: "playable",
      emulator_id: null,
      comment: null,
    });
    expect(screen.queryByRole("form", { name: /Corregir/ })).toBeNull();
    expect(api.unhandled).toEqual([]);
  });

  it("borra una configuración con confirmación; cancelar no la borra", async () => {
    signIn();
    const state = { setups: [setup(3), setup(4, { performance: "perfect" })] };
    const api = setupApi(state, {
      "DELETE /api/v1/me/setups/3": () => {
        state.setups = [state.setups[1]];
        return noContent();
      },
    });
    open("#/mi-registro/7");
    await screen.findByRole("list", { name: "Configuraciones" });
    fireEvent.click(screen.getAllByRole("button", { name: /^Borrar configuración de / })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(api.count("DELETE", "/api/v1/me/setups/3")).toBe(0);

    fireEvent.click(screen.getAllByRole("button", { name: /^Borrar configuración de / })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Sí, borrar" }));
    await waitFor(() =>
      expect(screen.getByRole("list", { name: "Configuraciones" })).not.toHaveTextContent("Jugable"),
    );
    expect(screen.getByRole("list", { name: "Configuraciones" })).toHaveTextContent("Perfecto");
    expect(api.count("DELETE", "/api/v1/me/setups/3")).toBe(1);
  });

  it("un fallo al cargar dispositivos y emuladores avisa y permite reintentar", async () => {
    signIn();
    let fail = true;
    setupApi(
      { setups: [] },
      { "GET /api/v1/emulators": () => (fail ? json(500, { detail: "x" }) : json(200, page(EMULATORS))) },
    );
    open("#/mi-registro/7");
    const alert = await screen.findByText(/No se pudieron cargar tus dispositivos y emuladores/);
    expect(screen.queryByRole("button", { name: "Agregar configuración" })).toBeNull();
    fail = false;
    fireEvent.click(within(alert.closest("[role=alert]") as HTMLElement).getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("button", { name: "Agregar configuración" })).toBeInTheDocument();
  });

  it("un 401 al agregar, corregir o cargar los dispositivos lleva a iniciar sesión", async () => {
    signIn();
    setupApi(
      { setups: [] },
      { "GET /api/v1/me/devices": () => unauthorizedResponse() },
    );
    open("#/mi-registro/7");
    await waitFor(() => expect(window.location.hash).toBe("#/entrar"));
    expect(window.sessionStorage.getItem("rgl.token")).toBeNull();
  });

  it("un 401 al borrar una configuración lleva a iniciar sesión", async () => {
    signIn();
    setupApi(
      { setups: [setup(3)] },
      { "DELETE /api/v1/me/setups/3": () => unauthorizedResponse() },
    );
    open("#/mi-registro/7");
    fireEvent.click(await screen.findByRole("button", { name: /^Borrar configuración de / }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, borrar" }));
    await waitFor(() => expect(window.location.hash).toBe("#/entrar"));
  });
});
