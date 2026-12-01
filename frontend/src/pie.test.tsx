import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { json, mockApi, open, signIn } from "./test/api";

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.location.hash = "";
  mockApi({ "GET /health": () => json(200, { status: "ok" }) });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function pie() {
  return screen.getByRole("contentinfo");
}

function comprobarPie() {
  const footer = pie();
  expect(footer).toHaveTextContent("Datos e imágenes de juegos:");
  expect(footer).toHaveTextContent(
    "Las carátulas e iconos pertenecen a sus dueños y se muestran solo para identificar cada juego",
  );

  const fuente = within(footer).getByRole("link", { name: "RetroAchievements" });
  expect(fuente).toHaveAttribute("href", "https://retroachievements.org");

  const retirada = within(footer).getByRole("link", { name: "Pedir la retirada de una imagen" });
  expect(retirada).toHaveAttribute("href", "https://github.com/SBMICH/retrogamelog/issues");

  // Enlaces externos: se abren en la misma pestaña, sin acceso a la página de origen ni envío de la dirección.
  for (const enlace of within(footer).getAllByRole("link")) {
    expect(enlace).not.toHaveAttribute("target");
    const rel = (enlace.getAttribute("rel") ?? "").split(/\s+/);
    expect(rel).toContain("noopener");
    expect(rel).toContain("noreferrer");
  }
  // Sin correos personales.
  expect(footer.innerHTML).not.toMatch(/mailto:|@/);
}

describe("pie del sitio", () => {
  it("aparece sin sesión, con la fuente y la vía de retirada", () => {
    open("#/");

    comprobarPie();
  });

  it("aparece con sesión iniciada", () => {
    signIn();
    open("#/");

    expect(screen.getByRole("button", { name: "Cerrar sesión" })).toBeInTheDocument();
    comprobarPie();
  });

  it.each(["#/entrar", "#/registro", "#/juegos", "#/ruta-que-no-existe"])(
    "aparece en la pantalla %s",
    (hash) => {
      open(hash);

      comprobarPie();
    },
  );

  it("es un solo pie, fuera del contenido principal", () => {
    open("#/");

    expect(screen.getAllByRole("contentinfo")).toHaveLength(1);
    expect(within(screen.getByRole("main")).queryByRole("contentinfo")).toBeNull();
  });
});
