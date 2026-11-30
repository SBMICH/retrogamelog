import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { json, mockApi, noContent, open, page, signIn, unauthorizedResponse } from "./test/api";
import { device } from "./test/olab";

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.location.hash = "";
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Datos reales: `name` ya incluye la marca ("Analogue Pocket"), no se repite.
const POCKET = { id: 7, brand: "Analogue", name: "Analogue Pocket" };
const RG = { id: 8, brand: "Anbernic", name: "Anbernic RG28XX" };

function twoDevices(extra: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({
    "GET /api/v1/me/devices": () => json(200, page([device(1, POCKET, "La de viaje"), device(2, RG)])),
    "GET /api/v1/device-models": () => json(200, page([POCKET, RG])),
    ...extra,
  });
}

describe("Mis dispositivos: correcciones de la revisión", () => {
  it("muestra solo el nombre del modelo, sin repetir la marca, en la lista y en los selectores", async () => {
    signIn();
    const api = twoDevices();
    open("#/dispositivos");
    const list = within(await screen.findByRole("list", { name: "Mis dispositivos" }));
    expect(list.getByText("Analogue Pocket")).toBeInTheDocument();
    expect(list.getByText("Anbernic RG28XX")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Analogue Analogue|Anbernic Anbernic/);
    const options = within(screen.getByLabelText("Modelo")).getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["Elige un modelo", "Analogue Pocket", "Anbernic RG28XX"]);
    expect(api.unhandled).toEqual([]);
  });

  it("cada botón de fila dice a qué dispositivo se refiere", async () => {
    signIn();
    twoDevices();
    open("#/dispositivos");
    await screen.findByRole("list", { name: "Mis dispositivos" });
    expect(screen.getByRole("button", { name: "Cambiar Analogue Pocket · La de viaje" })).toHaveTextContent("Cambiar");
    expect(screen.getByRole("button", { name: "Cambiar Anbernic RG28XX" })).toHaveTextContent("Cambiar");
    expect(screen.getByRole("button", { name: "Borrar Analogue Pocket · La de viaje" })).toHaveTextContent(
      "Borrar dispositivo",
    );
    expect(screen.getByRole("button", { name: "Borrar Anbernic RG28XX" })).toBeInTheDocument();
  });

  it("un 401 al agregar un dispositivo lleva a iniciar sesión", async () => {
    signIn();
    twoDevices({ "POST /api/v1/me/devices": () => unauthorizedResponse() });
    open("#/dispositivos");
    await screen.findByRole("list", { name: "Mis dispositivos" });
    fireEvent.change(screen.getByLabelText("Modelo"), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar dispositivo" }));
    await waitFor(() => expect(window.location.hash).toBe("#/entrar"));
    expect(window.sessionStorage.getItem("rgl.token")).toBeNull();
  });

  it("un 401 al cambiar un dispositivo lleva a iniciar sesión", async () => {
    signIn();
    twoDevices({ "PATCH /api/v1/me/devices/2": () => unauthorizedResponse() });
    open("#/dispositivos");
    fireEvent.click(await screen.findByRole("button", { name: "Cambiar Anbernic RG28XX" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() => expect(window.location.hash).toBe("#/entrar"));
    expect(window.sessionStorage.getItem("rgl.token")).toBeNull();
  });

  it("cancelar la edición borra el error que había", async () => {
    signIn();
    twoDevices({ "PATCH /api/v1/me/devices/2": () => json(400, { detail: "El modelo de dispositivo no existe." }) });
    open("#/dispositivos");
    fireEvent.click(await screen.findByRole("button", { name: "Cambiar Anbernic RG28XX" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("no existe");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("al editar no ofrece 'Elige un modelo' y el modelo actual queda elegido", async () => {
    signIn();
    twoDevices();
    open("#/dispositivos");
    fireEvent.click(await screen.findByRole("button", { name: "Cambiar Anbernic RG28XX" }));
    const form = within(screen.getByRole("form", { name: /^Cambiar/ }));
    const select = form.getByLabelText("Modelo");
    expect(within(select).queryByRole("option", { name: "Elige un modelo" })).toBeNull();
    expect(select).toHaveValue("8");
  });

  it("el aviso 'Elige un modelo.' desaparece al elegir uno", async () => {
    signIn();
    twoDevices();
    open("#/dispositivos");
    await screen.findByRole("list", { name: "Mis dispositivos" });
    fireEvent.click(screen.getByRole("button", { name: "Agregar dispositivo" }));
    expect(await screen.findByText("Elige un modelo.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Modelo"), { target: { value: "7" } });
    expect(screen.queryByText("Elige un modelo.")).toBeNull();
    expect(screen.getByLabelText("Modelo")).not.toHaveAttribute("aria-invalid");
  });

  it("el foco va al primer campo al editar, vuelve al botón al cancelar o guardar y pasa al título al borrar", async () => {
    signIn();
    twoDevices({
      "PATCH /api/v1/me/devices/2": () => json(200, device(2, RG, "Nuevo")),
      "DELETE /api/v1/me/devices/1": () => noContent(),
    });
    open("#/dispositivos");
    fireEvent.click(await screen.findByRole("button", { name: "Cambiar Anbernic RG28XX" }));
    expect(document.activeElement).toBe(document.getElementById("device-model-2"));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cambiar Anbernic RG28XX" }));

    fireEvent.click(screen.getByRole("button", { name: "Cambiar Anbernic RG28XX" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() => expect(screen.queryByRole("form")).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /^Cambiar Anbernic RG28XX/ }));

    fireEvent.click(screen.getByRole("button", { name: "Borrar Analogue Pocket · La de viaje" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, borrar" }));
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Mis dispositivos" })).queryByText("Analogue Pocket")).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "Mis dispositivos" }));
  });

  it("un 404 al borrar un dispositivo que ya no existe lo quita de la lista", async () => {
    signIn();
    twoDevices({ "DELETE /api/v1/me/devices/1": () => json(404, { detail: "No existe el dispositivo." }) });
    open("#/dispositivos");
    fireEvent.click(await screen.findByRole("button", { name: "Borrar Analogue Pocket · La de viaje" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, borrar" }));
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Mis dispositivos" })).queryByText("Analogue Pocket")).toBeNull());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(within(screen.getByRole("list", { name: "Mis dispositivos" })).getByText("Anbernic RG28XX")).toBeInTheDocument();
  });
});
