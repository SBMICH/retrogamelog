import { describe, expect, it } from "vitest";
import { quitarBarrasFinales } from "./client";

describe("quitarBarrasFinales", () => {
  it.each([
    ["http://x/", "http://x"],
    ["http://x///", "http://x"],
    ["http://x", "http://x"],
    ["http://x/api/", "http://x/api"],
    ["http://x//api", "http://x//api"],
    ["///", ""],
    ["", ""],
  ])("%j da %j", (entrada, esperado) => {
    expect(quitarBarrasFinales(entrada)).toBe(esperado);
  });

  it("procesa al momento una cadena muy larga de barras seguida de otro carácter", () => {
    const larga = "http://x" + "/".repeat(200_000) + "a";
    const inicio = performance.now();
    expect(quitarBarrasFinales(larga)).toBe(larga);
    expect(performance.now() - inicio).toBeLessThan(200);
  });

  it("procesa al momento una cadena muy larga que termina en barras", () => {
    const inicio = performance.now();
    expect(quitarBarrasFinales("http://x" + "/".repeat(200_000))).toBe("http://x");
    expect(performance.now() - inicio).toBeLessThan(200);
  });
});
