import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { AuthProvider } from "./auth/AuthContext";

const TOKEN = "token-de-prueba-123";
const USER = {
  id: 7,
  email: "ana@example.com",
  username: "ana_retro",
  is_public: false,
  created_at: "2026-11-01T10:00:00Z",
};

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function mockApi(handler: Handler) {
  const fetchMock = vi.fn((url: string, init?: RequestInit) =>
    Promise.resolve(handler(String(url), init)),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function open(hash: string) {
  window.location.hash = hash;
  return render(
    <AuthProvider>
      <App />
    </AuthProvider>,
  );
}

function type(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function silenceConsole() {
  return (["log", "info", "warn", "error", "debug"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => {}),
  );
}

function submit(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

describe("sesión", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    window.location.hash = "";
    delete document.documentElement.dataset.theme;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe("registro", () => {
    function fillRegister() {
      type("Email", "ana@example.com");
      type("Nombre de usuario", "ana_retro");
      type("Contraseña", "Clave-segura-2026");
    }

    it("crea la cuenta y lleva a iniciar sesión con un aviso", async () => {
      const fetchMock = mockApi(() => json(201, USER));
      open("#/registro");
      fillRegister();
      submit("Crear cuenta");

      expect(await screen.findByText(/Cuenta creada/)).toBeInTheDocument();
      expect(window.location.hash).toBe("#/entrar");
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toMatch(/\/api\/v1\/auth\/register$/);
      expect(JSON.parse(String(init?.body))).toEqual({
        email: "ana@example.com",
        username: "ana_retro",
        password: "Clave-segura-2026",
      });
    });

    it("muestra el 409 de email repetido junto al campo del email", async () => {
      mockApi(() => json(409, { detail: "El email ya está registrado." }));
      open("#/registro");
      fillRegister();
      submit("Crear cuenta");

      const message = await screen.findByText("El email ya está registrado.");
      expect(message.closest(".field")).toContainElement(
        screen.getByLabelText("Email"),
      );
      expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
    });

    it("muestra el 409 de usuario repetido junto al campo del usuario", async () => {
      mockApi(() => json(409, { detail: "El nombre de usuario ya está en uso." }));
      open("#/registro");
      fillRegister();
      submit("Crear cuenta");

      const message = await screen.findByText("El nombre de usuario ya está en uso.");
      expect(message.closest(".field")).toContainElement(
        screen.getByLabelText("Nombre de usuario"),
      );
    });

    it("muestra los 422 campo a campo, con las reglas de contraseña", async () => {
      mockApi(() =>
        json(422, {
          detail: [
            {
              type: "value_error",
              loc: ["body", "password"],
              msg: "Value error, La contraseña es demasiado común: elige otra.",
            },
            {
              type: "string_too_short",
              loc: ["body", "username"],
              msg: "String should have at least 3 characters",
            },
            {
              type: "value_error",
              loc: ["body", "email"],
              msg: "Value error, El correo electrónico no es válido.",
            },
          ],
        }),
      );
      open("#/registro");
      fillRegister();
      submit("Crear cuenta");

      const password = await screen.findByText(
        "La contraseña es demasiado común: elige otra.",
      );
      expect(password.closest(".field")).toContainElement(
        screen.getByLabelText("Contraseña"),
      );
      expect(screen.getByText("Debe tener al menos 3 caracteres.")).toBeInTheDocument();
      expect(screen.getByText("El correo electrónico no es válido.")).toBeInTheDocument();
      // Nunca se repite lo escrito en la contraseña.
      expect(screen.queryByText(/Clave-segura-2026/)).not.toBeInTheDocument();
    });

    // Contrato real del backend (app/api/errors.py): solo type, loc y msg; sin ctx ni input.
    it("saca los límites de longitud del texto de Pydantic", async () => {
      mockApi(() =>
        json(422, {
          detail: [
            {
              type: "string_too_short",
              loc: ["body", "password"],
              msg: "String should have at least 8 characters",
            },
            {
              type: "string_too_long",
              loc: ["body", "username"],
              msg: "String should have at most 30 characters",
            },
          ],
        }),
      );
      open("#/registro");
      fillRegister();
      submit("Crear cuenta");

      expect(await screen.findByText("Debe tener al menos 8 caracteres.")).toBeInTheDocument();
      expect(screen.getByText("No puede tener más de 30 caracteres.")).toBeInTheDocument();
      expect(screen.queryByText(/más caracteres\./)).not.toBeInTheDocument();
    });

    it("un 422 sin campo va al resumen de arriba", async () => {
      mockApi(() =>
        json(422, {
          detail: [
            { type: "value_error", loc: ["body"], msg: "Value error, Cuerpo no válido." },
          ],
        }),
      );
      open("#/registro");
      fillRegister();
      submit("Crear cuenta");

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent("Cuerpo no válido.");
      expect(alert).not.toHaveTextContent("Revisa los campos marcados");
      expect(screen.getByLabelText("Email")).not.toHaveAttribute("aria-invalid");
    });

    it("deshabilita el botón mientras espera y no envía dos veces", async () => {
      let resolve!: (r: Response) => void;
      const fetchMock = mockApi(() => new Promise<Response>((r) => (resolve = r)));
      open("#/registro");
      fillRegister();
      const button = screen.getByRole("button", { name: "Crear cuenta" });
      fireEvent.click(button);

      const waiting = await screen.findByRole("button", { name: "Creando..." });
      expect(waiting).toBeDisabled();
      expect(waiting).toHaveAttribute("aria-busy", "true");
      fireEvent.submit(waiting.closest("form")!);
      fireEvent.click(waiting);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      resolve(json(201, USER));
      await screen.findByText(/Cuenta creada/);
    });

    it("una respuesta tardía no navega si ya se salió de la pantalla", async () => {
      let resolve!: (r: Response) => void;
      mockApi(() => new Promise<Response>((r) => (resolve = r)));
      open("#/registro");
      fillRegister();
      submit("Crear cuenta");
      window.location.hash = "#/";
      await screen.findByRole("heading", { level: 1, name: "Bienvenido" });

      resolve(json(201, USER));
      await new Promise((r) => setTimeout(r, 20));
      expect(window.location.hash).toBe("#/");
      expect(screen.queryByText(/Cuenta creada/)).not.toBeInTheDocument();
    });

    it("el formulario se envía con method post y no escribe en la consola", async () => {
      const spies = silenceConsole();
      mockApi(() => json(201, USER));
      open("#/registro");
      expect(screen.getByLabelText("Email").closest("form")).toHaveAttribute(
        "method",
        "post",
      );
      fillRegister();
      submit("Crear cuenta");
      await screen.findByText(/Cuenta creada/);
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    });

    it("avisa si no hay conexión con el servidor", async () => {
      vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("net"))));
      open("#/registro");
      fillRegister();
      submit("Crear cuenta");
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "No se pudo contactar con el servidor",
      );
    });
  });

  describe("inicio de sesión", () => {
    function fillLogin() {
      type("Email", "ana@example.com");
      type("Contraseña", "Clave-segura-2026");
    }

    it("envía un formulario OAuth2 y guarda el token solo en sessionStorage", async () => {
      const spies = silenceConsole();
      const fetchMock = mockApi((url) =>
        url.endsWith("/auth/login")
          ? json(200, { access_token: TOKEN, token_type: "bearer" })
          : json(200, USER),
      );
      open("#/entrar");
      fillLogin();
      submit("Iniciar sesión");

      expect(await screen.findByText("ana_retro")).toBeInTheDocument();
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toMatch(/\/api\/v1\/auth\/login$/);
      expect((init?.headers as Record<string, string>)["Content-Type"]).toBe(
        "application/x-www-form-urlencoded",
      );
      const body = init?.body as URLSearchParams;
      expect(body.get("username")).toBe("ana@example.com");
      expect(body.get("password")).toBe("Clave-segura-2026");

      expect(window.sessionStorage.getItem("rgl.token")).toBe(TOKEN);
      expect(JSON.stringify({ ...window.localStorage })).not.toContain(TOKEN);
      expect(window.location.href).not.toContain(TOKEN);
      expect(window.location.href).not.toContain("Clave-segura");
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    });

    it("muestra el mensaje del 401", async () => {
      mockApi(() => json(401, { detail: "Email o contraseña incorrectos." }));
      open("#/entrar");
      fillLogin();
      submit("Iniciar sesión");

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Email o contraseña incorrectos.",
      );
      expect(window.sessionStorage.getItem("rgl.token")).toBeNull();
    });

    it("muestra el bloqueo del 429 con los 15 minutos de Retry-After", async () => {
      mockApi(() =>
        json(429, { detail: "Demasiados intentos." }, { "Retry-After": "900" }),
      );
      open("#/entrar");
      fillLogin();
      submit("Iniciar sesión");

      expect(await screen.findByRole("alert")).toHaveTextContent(
        /bloqueado durante 15 minutos/,
      );
    });

    it("redondea hacia arriba los minutos que quedan de bloqueo", async () => {
      mockApi(() =>
        json(429, { detail: "Demasiados intentos." }, { "Retry-After": "61" }),
      );
      open("#/entrar");
      fillLogin();
      submit("Iniciar sesión");
      expect(await screen.findByRole("alert")).toHaveTextContent(/2 minutos/);
    });

    // Este es el caso real hoy: el backend no expone Retry-After por CORS, así que en el
    // navegador la cabecera llega como null y solo se sabe el máximo del bloqueo.
    it("sin Retry-After (lo real hoy por CORS) dice hasta 15 minutos", async () => {
      mockApi(() => json(429, { detail: "Demasiados intentos." }));
      open("#/entrar");
      fillLogin();
      submit("Iniciar sesión");
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(/bloqueado hasta 15 minutos/);
      expect(alert).not.toHaveTextContent(/durante/);
    });

    it("una respuesta tardía del login no inicia sesión si ya se salió de la pantalla", async () => {
      let resolve!: (r: Response) => void;
      mockApi(() => new Promise<Response>((r) => (resolve = r)));
      open("#/entrar");
      fillLogin();
      submit("Iniciar sesión");
      const waiting = await screen.findByRole("button", { name: "Entrando..." });
      expect(waiting).toBeDisabled();
      fireEvent.submit(waiting.closest("form")!);
      window.location.hash = "#/";
      await screen.findByRole("heading", { level: 1, name: "Bienvenido" });

      resolve(json(200, { access_token: TOKEN, token_type: "bearer" }));
      await new Promise((r) => setTimeout(r, 20));
      expect(window.location.hash).toBe("#/");
      expect(window.sessionStorage.getItem("rgl.token")).toBeNull();
    });

    it("el formulario es method post y un doble envío no repite la petición", async () => {
      const fetchMock = mockApi(() => new Promise<Response>(() => {}));
      open("#/entrar");
      fillLogin();
      const form = screen.getByLabelText("Email").closest("form")!;
      expect(form).toHaveAttribute("method", "post");
      fireEvent.submit(form);
      fireEvent.submit(form);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("no llama a la API si faltan datos", () => {
      const fetchMock = mockApi(() => json(200, {}));
      open("#/entrar");
      submit("Iniciar sesión");
      expect(screen.getByRole("alert")).toHaveTextContent("Escribe tu email");
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe("Mi cuenta y cierre de sesión", () => {
    it("sin token vuelve a iniciar sesión sin llamar a la API", async () => {
      const fetchMock = mockApi(() => json(200, USER));
      open("#/cuenta");
      await waitFor(() => expect(window.location.hash).toBe("#/entrar"));
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("con token pide /me con la cabecera Authorization y muestra los datos", async () => {
      window.sessionStorage.setItem("rgl.token", TOKEN);
      const fetchMock = mockApi(() => json(200, USER));
      open("#/cuenta");

      expect(await screen.findByText("ana@example.com")).toBeInTheDocument();
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toMatch(/\/api\/v1\/me$/);
      expect((init?.headers as Record<string, string>).Authorization).toBe(
        `Bearer ${TOKEN}`,
      );
    });

    it("si el token caduca (401) lo borra y vuelve a iniciar sesión con aviso", async () => {
      const spies = silenceConsole();
      window.sessionStorage.setItem("rgl.token", TOKEN);
      mockApi(() => json(401, { detail: "Not authenticated" }));
      open("#/cuenta");

      expect(await screen.findByText(/Tu sesión caducó/)).toBeInTheDocument();
      expect(window.sessionStorage.getItem("rgl.token")).toBeNull();
      expect(window.location.hash).toBe("#/entrar");
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    });

    describe("cerrar sesión con /me pendiente", () => {
      async function logOutWhilePending() {
        window.sessionStorage.setItem("rgl.token", TOKEN);
        let resolve!: (r: Response) => void;
        mockApi(() => new Promise<Response>((r) => (resolve = r)));
        open("#/cuenta");
        fireEvent.click(await screen.findByRole("button", { name: "Cerrar sesión" }));
        await screen.findByLabelText("Email");
        return resolve;
      }

      it("una respuesta 200 tardía no muestra datos ni reescribe el token", async () => {
        const resolve = await logOutWhilePending();
        resolve(json(200, USER));
        await new Promise((r) => setTimeout(r, 20));
        expect(screen.queryByText("ana_retro")).not.toBeInTheDocument();
        expect(window.sessionStorage.getItem("rgl.token")).toBeNull();
        expect(window.location.hash).toBe("#/entrar");
      });

      it("una respuesta 401 tardía no pone el aviso de sesión caducada", async () => {
        const resolve = await logOutWhilePending();
        resolve(json(401, { detail: "Not authenticated" }));
        await new Promise((r) => setTimeout(r, 20));
        expect(screen.queryByText(/Tu sesión caducó/)).not.toBeInTheDocument();
        expect(window.sessionStorage.getItem("rgl.token")).toBeNull();
      });
    });

    it("ante un error del servidor conserva el token y permite reintentar", async () => {
      window.sessionStorage.setItem("rgl.token", TOKEN);
      let calls = 0;
      mockApi(() => (++calls === 1 ? json(500, {}) : json(200, USER)));
      open("#/cuenta");

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "No se pudo cargar tu cuenta",
      );
      expect(window.sessionStorage.getItem("rgl.token")).toBe(TOKEN);
      fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
      expect(await screen.findByText("ana_retro")).toBeInTheDocument();
    });

    it("cerrar sesión borra el token y no deja entrar a Mi cuenta", async () => {
      window.sessionStorage.setItem("rgl.token", TOKEN);
      const fetchMock = mockApi(() => json(200, USER));
      open("#/cuenta");
      await screen.findByText("ana_retro");
      expect(fetchMock).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }));

      expect(window.sessionStorage.getItem("rgl.token")).toBeNull();
      expect(await screen.findByLabelText("Email")).toBeInTheDocument();
      expect(window.location.hash).toBe("#/entrar");

      // Volver a abrir Mi cuenta de verdad: no entra y no pide /me.
      window.location.hash = "#/cuenta";
      await waitFor(() => expect(window.location.hash).toBe("#/entrar"));
      expect(screen.queryByText("ana_retro")).not.toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  describe("tema", () => {
    it("el interruptor cambia el tema y guarda solo la preferencia", () => {
      mockApi(() => json(200, { status: "ok" }));
      open("#/");
      const toggle = screen.getByRole("switch", { name: "Modo oscuro" });
      expect(toggle).toHaveAttribute("aria-checked", "false");

      fireEvent.click(toggle);

      expect(toggle).toHaveAttribute("aria-checked", "true");
      expect(document.documentElement.dataset.theme).toBe("dark");
      expect(window.localStorage.getItem("rgl.theme")).toBe("dark");
      fireEvent.click(toggle);
      expect(document.documentElement.dataset.theme).toBe("light");
    });

    it("sin elección sigue al sistema (oscuro simulado) y no fija data-theme", () => {
      vi.stubGlobal("matchMedia", (query: string) => ({
        matches: query.includes("dark"),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }));
      mockApi(() => json(200, { status: "ok" }));
      open("#/");
      const toggle = screen.getByRole("switch", { name: "Modo oscuro" });
      expect(toggle).toHaveAttribute("aria-checked", "true");
      expect(document.documentElement.dataset.theme).toBeUndefined();
      expect(window.localStorage.getItem("rgl.theme")).toBeNull();

      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute("aria-checked", "false");
      expect(document.documentElement.dataset.theme).toBe("light");
    });

    it("las ventanas llevan los símbolos decorativos ocultos a lectores", () => {
      mockApi(() => json(200, { status: "ok" }));
      open("#/entrar");
      const symbols = document.querySelector(".window-symbols");
      expect(symbols).toHaveAttribute("aria-hidden", "true");
      expect(symbols).toHaveTextContent("_×");
    });
  });

  describe("estructura de las pantallas", () => {
    it.each([
      ["#/", "Bienvenido"],
      ["#/registro", "Crear cuenta"],
      ["#/entrar", "Iniciar sesión"],
      ["#/no-existe", "Página no encontrada"],
    ])("%s tiene un único h1", (hash, title) => {
      mockApi(() => json(200, { status: "ok" }));
      open(hash);
      const headings = screen.getAllByRole("heading", { level: 1 });
      expect(headings).toHaveLength(1);
      expect(headings[0]).toHaveTextContent(title);
      expect(document.querySelector(".window")).not.toBeNull();
    });

    it("Mi cuenta tiene un único h1", async () => {
      window.sessionStorage.setItem("rgl.token", TOKEN);
      mockApi(() => json(200, USER));
      open("#/cuenta");
      await screen.findByText("ana_retro");
      expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    });

    it("al cambiar de ruta actualiza el título y mueve el foco al h1", async () => {
      mockApi(() => json(200, { status: "ok" }));
      open("#/");
      expect(document.title).toBe("Bienvenido · RetroGameLog");

      window.location.hash = "#/entrar";
      const heading = await screen.findByRole("heading", {
        level: 1,
        name: "Iniciar sesión",
      });
      await waitFor(() => expect(document.activeElement).toBe(heading));
      expect(document.title).toBe("Iniciar sesión · RetroGameLog");
    });
  });
});
