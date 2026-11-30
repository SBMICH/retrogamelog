import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { json, logEntry, mockApi, noContent, open, page, signIn, userGameDetail } from "./test/api";

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.location.hash = "";
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ENTRIES = [logEntry(2, "completed", "2026-11-20", "Qué final"), logEntry(1, "started", "2026-11-01")];

function historyApi(state: { log: unknown[] }, extra: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({
    "GET /api/v1/me/games/7": () => json(200, userGameDetail(7, { log: state.log })),
    "GET /api/v1/me/devices": () => json(200, page([])),
    "GET /api/v1/emulators": () => json(200, page([])),
    ...extra,
  });
}

/** Las acciones de una entrada concreta del historial (0 es la primera de la lista). */
async function entryRow(index: number) {
  await screen.findByRole("heading", { name: "Historial del juego" });
  const items = await screen.findAllByRole("listitem");
  const rows = items.filter((item) => within(item).queryByRole("button", { name: "Corregir" }));
  if (!rows[index]) throw new Error(`No hay entrada ${index} en el historial`);
  return within(rows[index]);
}

describe("Historial del juego: foco al editar y borrar", () => {
  it("al corregir el foco va al primer campo y vuelve al botón Corregir de esa entrada al cancelar o guardar", async () => {
    signIn();
    historyApi(
      { log: ENTRIES },
      { "PATCH /api/v1/me/log/1": () => json(200, logEntry(1, "started", "2026-11-01", "Nueva")) },
    );
    open("#/mi-registro/7");
    fireEvent.click((await entryRow(1)).getByRole("button", { name: "Corregir" }));
    expect(document.activeElement).toBe(document.getElementById("edit-date-1"));

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(document.activeElement).toBe((await entryRow(1)).getByRole("button", { name: "Corregir" }));

    fireEvent.click((await entryRow(1)).getByRole("button", { name: "Corregir" }));
    expect(document.activeElement).toBe(document.getElementById("edit-date-1"));
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Guardar cambios" })).toBeNull());
    expect(document.activeElement).toBe((await entryRow(1)).getByRole("button", { name: "Corregir" }));
  });

  it("al borrar una entrada el foco pasa al título de la ventana del historial", async () => {
    signIn();
    const state = { log: ENTRIES };
    historyApi(state, {
      "DELETE /api/v1/me/log/2": () => {
        state.log = [ENTRIES[1]];
        return noContent();
      },
    });
    open("#/mi-registro/7");
    fireEvent.click((await entryRow(0)).getByRole("button", { name: "Borrar entrada" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, borrar" }));
    await waitFor(() => expect(screen.queryByText("Qué final")).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Historial del juego" }));
  });

  it("si borrar falla el foco queda en la entrada y el error se ve", async () => {
    signIn();
    historyApi(
      { log: ENTRIES },
      { "DELETE /api/v1/me/log/2": () => json(500, { detail: "Error del servidor." }) },
    );
    open("#/mi-registro/7");
    fireEvent.click((await entryRow(0)).getByRole("button", { name: "Borrar entrada" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, borrar" }));
    const row = await entryRow(0);
    expect(await within(row.getByRole("button", { name: "Borrar entrada" }).closest("li")!).findByRole("alert")).toHaveTextContent(
      "El servidor no pudo completar la acción. Inténtalo más tarde.",
    );
    expect(document.activeElement).toBe((await entryRow(0)).getByRole("button", { name: "Borrar entrada" }));
    expect(screen.getByText("Qué final")).toBeInTheDocument();
  });

  it("si borrar falla despacio y el usuario reabrió la confirmación, el foco no se le quita", async () => {
    signIn();
    let fail: () => void = () => {};
    historyApi(
      { log: ENTRIES },
      {
        "DELETE /api/v1/me/log/2": () =>
          new Promise<Response>((resolve) => {
            fail = () => resolve(json(500, { detail: "Error del servidor." }));
          }),
      },
    );
    open("#/mi-registro/7");
    fireEvent.click((await entryRow(0)).getByRole("button", { name: "Borrar entrada" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, borrar" }));
    // Mientras la petición sigue en curso se vuelve a pedir la confirmación.
    fireEvent.click((await entryRow(0)).getByRole("button", { name: "Borrar entrada" }));
    const confirm = await screen.findByRole("button", { name: "Sí, borrar" });
    expect(document.activeElement).toBe(confirm);
    fail();
    await screen.findByText("El servidor no pudo completar la acción. Inténtalo más tarde.");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Sí, borrar" }));
  });
});
