import { describe, it, expect } from "vitest";
import { evaluateSafeMath } from "../safeCalculator";

describe("evaluateSafeMath (calculatrice scientifique sans eval)", () => {
  it("calcule les opérations arithmétiques de base avec priorité opératoire", () => {
    expect(evaluateSafeMath("2 + 3 * 4")).toBe(14);
    expect(evaluateSafeMath("(2 + 3) * 4")).toBe(20);
    expect(evaluateSafeMath("2^10")).toBe(1024);
    expect(evaluateSafeMath("-5 + 12 / 3")).toBe(-1);
  });

  it("prend en charge les fonctions scientifiques et constantes", () => {
    expect(evaluateSafeMath("sqrt(144)")).toBe(12);
    expect(evaluateSafeMath("log(1000)")).toBe(3);
    expect(evaluateSafeMath("abs(-42)")).toBe(42);
    expect(evaluateSafeMath("cos(0)")).toBe(1);
    expect(evaluateSafeMath("pi")).toBeCloseTo(Math.PI, 6);
  });

  it("rejette la division par zéro et les domaines invalides", () => {
    expect(() => evaluateSafeMath("10 / 0")).toThrow("Division par zéro");
    expect(() => evaluateSafeMath("sqrt(-4)")).toThrow("Racine d'un nombre négatif");
    expect(() => evaluateSafeMath("log(0)")).toThrow("Logarithme invalide");
  });

  it("bloque toute tentative d'injection de code JavaScript (CWE-95)", () => {
    expect(() => evaluateSafeMath("window.alert(1)")).toThrow();
    expect(() => evaluateSafeMath("eval('1+1')")).toThrow();
    expect(() => evaluateSafeMath("constructor")).toThrow();
  });
});
