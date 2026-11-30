import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  json,
  mockApi,
  networkDown,
  noContent,
  open,
  page,
  signIn,
  unauthorizedResponse,
  unprocessable,
} from "./test/api";
import { MODELS, MODEL_GBC, MODEL_SWITCH, device } from "./test/olab";

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.location.hash = "";
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function deviceRoutes(
  state: { devices: Record<string, unknown>[] },
  extra: Parameters<typeof mockApi>[0] = {},
) {
  return {
    "GET /api/v1/me/devices": () => json(200, page(state.devices)),
    "GET /api/v1/device-models": () => json(200, page(MODELS)),
    ...extra,
  };
}

describe("navegación con iconos laterales", () => {
  it("sin sesión solo muestra Inicio y Buscar, y la barra solo Entrar", async () => {
    mockApi({});
    open("#/");
    const main = screen.getByRole("navigation", { name: "Principal" });
    expect(within(main).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "#/",
      "#/juegos",
    ]);
    expect(within(main).getByRole("link", { name: "Inicio" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Mis herramientas" })).toBeNull();
    const links = screen.getAllByRole("link").map((link) => link.textContent);
    expect(links).toContain("Entrar");
    expect(links).not.toContain("Registrarse");
    expect(screen.queryByRole("button", { name: "Cerrar sesión" })).toBeNull();
  });

  it("con sesión muestra los ocho iconos con su etiqueta y 'Cerrar sesión' en la barra", () => {
    signIn();
    mockApi({});
    open("#/");
    const left = within(screen.getByRole("navigation", { name: "Principal" }));
    const right = within(screen.getByRole("navigation", { name: "Mis herramientas" }));
    const expected: [typeof left, string, string][] = [
      [left, "Inicio", "#/"],
      [left, "Buscar", "#/juegos"],
      [left, "Mi registro", "#/mi-registro"],
      [left, "Diario", "#/historial"],
      [right, "Dispositivos", "#/dispositivos"],
      [right, "Números", "#/estadisticas"],
      [right, "Sugerencia", "#/sugerencia"],
      [right, "Cuenta", "#/cuenta"],
    ];
    for (const [nav, name, href] of expected) {
      expect(nav.getByRole("link", { name })).toHaveAttribute("href", href);
    }
    expect(screen.getByRole("button", { name: "Cerrar sesión" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Entrar" })).toBeNull();
  });

  it("marca la página actual con aria-current, también en las hijas", async () => {
    signIn();
    mockApi({
      "GET /api/v1/me/devices": () => json(200, page([])),
      "GET /api/v1/device-models": () => json(200, page(MODELS)),
    });
    const { unmount } = open("#/dispositivos");
    await screen.findByText(/Todavía no tienes dispositivos/);
    expect(screen.getByRole("link", { name: "Dispositivos" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Inicio" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("link", { name: "Buscar" })).not.toHaveAttribute("aria-current");
    unmount();

    mockApi({ "GET /api/v1/games/5": () => json(404, { detail: "Juego no encontrado." }) });
    open("#/juegos/5");
    await waitFor(() =>
      expect(screen.getByRole("link", { name: "Buscar" })).toHaveAttribute("aria-current", "page"),
    );
    expect(screen.getByRole("link", { name: "Inicio" })).not.toHaveAttribute("aria-current");
  });

  it("las pantallas nuevas ponen su título en la pestaña", async () => {
    signIn();
    mockApi({
      "GET /api/v1/me/devices": () => json(200, page([])),
      "GET /api/v1/device-models": () => json(200, page(MODELS)),
    });
    open("#/dispositivos");
    await waitFor(() => expect(document.title).toBe("Mis dispositivos · RetroGameLog"));
    window.location.hash = "#/estadisticas";
    await waitFor(() => expect(document.title).toBe("Mis estadísticas · RetroGameLog"));
    window.location.hash = "#/sugerencia";
    await waitFor(() => expect(document.title).toBe("¿Qué juego ahora? · RetroGameLog"));
  });
});

describe("Mis dispositivos (#/dispositivos)", () => {
  it("sin sesión lleva a iniciar sesión y no pide nada", async () => {
    const api = mockApi({});
    open("#/dispositivos");
    await waitFor(() => expect(window.location.hash).toBe("#/entrar"));
    expect(api.calls).toHaveLength(0);
  });

  it("con un token caducado (401) lo borra y lleva a iniciar sesión", async () => {
    signIn();
    mockApi({
      "GET /api/v1/me/devices": () => unauthorizedResponse(),
      "GET /api/v1/device-models": () => json(200, page(MODELS)),
    });
    open("#/dispositivos");
    await waitFor(() => expect(window.location.hash).toBe("#/entrar"));
    expect(window.sessionStorage.getItem("rgl.token")).toBeNull();
    expect(await screen.findByText(/Tu sesión caducó/)).toBeInTheDocument();
  });

  it("lista cada dispositivo con su modelo y su apodo", async () => {
    signIn();
    const api = mockApi(
      deviceRoutes({
        devices: [device(1, MODEL_GBC, "Mi portátil"), device(2, MODEL_SWITCH, null)],
      }),
    );
    open("#/dispositivos");
    const list = within(await screen.findByRole("list", { name: "Mis dispositivos" }));
    expect(list.getByText("Nintendo Game Boy Color")).toBeInTheDocument();
    expect(list.getByText("Apodo: Mi portátil")).toBeInTheDocument();
    expect(list.getByText("Nintendo Switch")).toBeInTheDocument();
    expect(list.getByText("Sin apodo")).toBeInTheDocument();
    expect(api.last("GET", "/api/v1/me/devices")!.auth).toMatch(/^Bearer /);
    expect(api.unhandled).toEqual([]);
    expect(screen.getByRole("heading", { level: 1, name: "Mis dispositivos" })).toBeInTheDocument();
  });

  it("sin dispositivos lo dice e invita a agregar uno", async () => {
    signIn();
    mockApi(deviceRoutes({ devices: [] }));
    open("#/dispositivos");
    expect(await screen.findByText(/Todavía no tienes dispositivos/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Agregar dispositivo" })).toBeInTheDocument();
  });

  it("agrega un dispositivo con modelo y apodo, y aparece en la lista", async () => {
    signIn();
    const state = { devices: [] as Record<string, unknown>[] };
    const api = mockApi(
      deviceRoutes(state, {
        "POST /api/v1/me/devices": ({ body }) => {
          const created = device(5, MODEL_SWITCH, body!.nickname as string);
          state.devices.push(created);
          return json(201, created);
        },
      }),
    );
    open("#/dispositivos");
    await screen.findByText(/Todavía no tienes dispositivos/);
    fireEvent.change(screen.getByLabelText("Modelo"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Apodo (opcional)"), { target: { value: "  Sofá  " } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar dispositivo" }));

    const created = within(await screen.findByRole("list", { name: "Mis dispositivos" }));
    expect(created.getByText("Nintendo Switch")).toBeInTheDocument();
    expect(api.last("POST", "/api/v1/me/devices")!.body).toEqual({
      device_model_id: 2,
      nickname: "Sofá",
    });
    expect(screen.getByLabelText("Apodo (opcional)")).toHaveValue("");
    expect(screen.getByLabelText("Modelo")).toHaveValue("");
    expect(api.unhandled).toEqual([]);
  });

  it("sin apodo no envía el campo", async () => {
    signIn();
    const api = mockApi(
      deviceRoutes(
        { devices: [] },
        { "POST /api/v1/me/devices": () => json(201, device(5, MODEL_GBC, null)) },
      ),
    );
    open("#/dispositivos");
    await screen.findByText(/Todavía no tienes dispositivos/);
    fireEvent.change(screen.getByLabelText("Modelo"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar dispositivo" }));
    await screen.findByText("Sin apodo");
    expect(api.last("POST", "/api/v1/me/devices")!.body).toEqual({ device_model_id: 1 });
  });

  it("sin elegir modelo avisa en el campo y no envía nada", async () => {
    signIn();
    const api = mockApi(deviceRoutes({ devices: [] }));
    open("#/dispositivos");
    await screen.findByText(/Todavía no tienes dispositivos/);
    fireEvent.click(screen.getByRole("button", { name: "Agregar dispositivo" }));
    expect(await screen.findByText("Elige un modelo.")).toBeInTheDocument();
    expect(screen.getByLabelText("Modelo")).toHaveAttribute("aria-invalid", "true");
    expect(api.count("POST", "/api/v1/me/devices")).toBe(0);
  });

  it("un 400 (el modelo no existe) y un 422 del apodo se muestran sin perder lo escrito", async () => {
    signIn();
    let answer: "400" | "422" = "400";
    mockApi(
      deviceRoutes(
        { devices: [] },
        {
          "POST /api/v1/me/devices": () =>
            answer === "400"
              ? json(400, { detail: "El modelo de dispositivo no existe." })
              : unprocessable(["body", "nickname"], "string_too_long", "String should have at most 100 characters"),
        },
      ),
    );
    open("#/dispositivos");
    await screen.findByText(/Todavía no tienes dispositivos/);
    fireEvent.change(screen.getByLabelText("Modelo"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Apodo (opcional)"), { target: { value: "mi apodo" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar dispositivo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("El modelo de dispositivo no existe.");

    answer = "422";
    fireEvent.click(screen.getByRole("button", { name: "Agregar dispositivo" }));
    expect(await screen.findByText("No puede tener más de 100 caracteres.")).toBeInTheDocument();
    expect(screen.getByLabelText("Apodo (opcional)")).toHaveValue("mi apodo");
  });

  it("cambia el modelo y el apodo de un dispositivo", async () => {
    signIn();
    const state = { devices: [device(1, MODEL_GBC, "Mi portátil")] };
    const api = mockApi(
      deviceRoutes(state, {
        "PATCH /api/v1/me/devices/1": ({ body }) =>
          json(200, device(1, MODEL_SWITCH, (body!.nickname as string | null) ?? null)),
      }),
    );
    open("#/dispositivos");
    fireEvent.click(await screen.findByRole("button", { name: /^Cambiar / }));
    const form = within(screen.getByRole("form", { name: "Cambiar Nintendo Game Boy Color" }));
    expect(form.getByLabelText("Apodo")).toHaveValue("Mi portátil");
    fireEvent.change(form.getByLabelText("Modelo"), { target: { value: "2" } });
    fireEvent.change(form.getByLabelText("Apodo"), { target: { value: "Sala" } });
    fireEvent.click(form.getByRole("button", { name: "Guardar cambios" }));

    const list = within(await screen.findByRole("list", { name: "Mis dispositivos" }));
    await waitFor(() => expect(list.getByText("Nintendo Switch")).toBeInTheDocument());
    expect(list.getByText("Apodo: Sala")).toBeInTheDocument();
    expect(api.last("PATCH", "/api/v1/me/devices/1")!.body).toEqual({
      device_model_id: 2,
      nickname: "Sala",
    });
    expect(screen.queryByRole("form")).toBeNull();
    expect(api.unhandled).toEqual([]);
  });

  it("vaciar el apodo envía null, y un error al guardar deja el formulario abierto", async () => {
    signIn();
    let fail = true;
    const api = mockApi(
      deviceRoutes(
        { devices: [device(1, MODEL_GBC, "Mi portátil")] },
        {
          "PATCH /api/v1/me/devices/1": () =>
            fail ? json(400, { detail: "El modelo de dispositivo no existe." }) : json(200, device(1)),
        },
      ),
    );
    open("#/dispositivos");
    fireEvent.click(await screen.findByRole("button", { name: /^Cambiar / }));
    fireEvent.change(screen.getByLabelText("Apodo"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("El modelo de dispositivo no existe.");
    expect(screen.getByLabelText("Apodo")).toBeInTheDocument();

    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await screen.findByText("Sin apodo");
    expect(api.last("PATCH", "/api/v1/me/devices/1")!.body).toEqual({
      device_model_id: 1,
      nickname: null,
    });
  });

  it("borra con confirmación; cancelar no borra", async () => {
    signIn();
    const state = { devices: [device(1, MODEL_GBC, "Mi portátil"), device(2, MODEL_SWITCH)] };
    const api = mockApi(
      deviceRoutes(state, {
        "DELETE /api/v1/me/devices/1": () => noContent(),
      }),
    );
    open("#/dispositivos");
    const list = within(await screen.findByRole("list", { name: "Mis dispositivos" }));
    fireEvent.click(screen.getAllByRole("button", { name: /^Borrar / })[0]);
    expect(screen.getByText(/¿Borrar Nintendo Game Boy Color \(Mi portátil\)\?/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(api.count("DELETE", "/api/v1/me/devices/1")).toBe(0);

    fireEvent.click(screen.getAllByRole("button", { name: /^Borrar / })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Sí, borrar" }));
    await waitFor(() => expect(list.queryByText("Nintendo Game Boy Color")).toBeNull());
    expect(api.count("DELETE", "/api/v1/me/devices/1")).toBe(1);
    expect(list.getByText("Nintendo Switch")).toBeInTheDocument();
  });

  it("un 409 al borrar explica que tiene configuraciones y lo deja en la lista", async () => {
    signIn();
    mockApi(
      deviceRoutes(
        { devices: [device(1, MODEL_GBC, "Mi portátil")] },
        {
          "DELETE /api/v1/me/devices/1": () =>
            json(409, { detail: "El dispositivo tiene configuraciones asociadas." }),
        },
      ),
    );
    open("#/dispositivos");
    fireEvent.click(await screen.findByRole("button", { name: /^Borrar / }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, borrar" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("tiene configuraciones");
    expect(alert).toHaveTextContent("Quítalas");
    expect(screen.getByText("Apodo: Mi portátil")).toBeInTheDocument();
  });

  it("un fallo de red al cargar avisa y permite reintentar; otro al agregar no pierde lo escrito", async () => {
    signIn();
    let down = true;
    mockApi(
      deviceRoutes(
        { devices: [] },
        {
          "GET /api/v1/me/devices": () => (down ? (networkDown() as never) : json(200, page([]))),
          "POST /api/v1/me/devices": () => networkDown() as never,
        },
      ),
    );
    open("#/dispositivos");
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo contactar con el servidor");
    down = false;
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    await screen.findByText(/Todavía no tienes dispositivos/);

    fireEvent.change(screen.getByLabelText("Modelo"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Apodo (opcional)"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar dispositivo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo contactar con el servidor");
    expect(screen.getByLabelText("Apodo (opcional)")).toHaveValue("x");
  });

  it("un 401 al agregar o borrar lleva a iniciar sesión", async () => {
    signIn();
    mockApi(
      deviceRoutes(
        { devices: [device(1)] },
        { "DELETE /api/v1/me/devices/1": () => unauthorizedResponse() },
      ),
    );
    open("#/dispositivos");
    fireEvent.click(await screen.findByRole("button", { name: /^Borrar / }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, borrar" }));
    await waitFor(() => expect(window.location.hash).toBe("#/entrar"));
    expect(window.sessionStorage.getItem("rgl.token")).toBeNull();
  });
});
