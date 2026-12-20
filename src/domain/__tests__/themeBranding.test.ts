import { describe, it, expect } from "vitest";
import { hexToHslTriplet, isValidHexColor, applyInstitutionAccent } from "../themeBranding";

describe("themeBranding (personnalisation multi-établissements)", () => {
  it("valide les couleurs hexadécimales strictes #RRGGBB et rejette les injections CSS", () => {
    expect(isValidHexColor("#005F85")).toBe(true);
    expect(isValidHexColor("#1a2b3c")).toBe(true);
    expect(isValidHexColor("red")).toBe(false);
    expect(isValidHexColor("#005F85; background: url(evil)")).toBe(false);
    expect(isValidHexColor(null)).toBe(false);
  });

  it("convertit proprement #005F85 en triplet HSL compatible Tailwind", () => {
    expect(hexToHslTriplet("#005F85")).toBe("197 100% 26%");
    expect(hexToHslTriplet("invalid")).toBeNull();
  });

  it("applique la couleur d'accent institutionnelle sur documentElement", () => {
    expect(applyInstitutionAccent("#005F85")).toBe(true);
    expect(document.documentElement.style.getPropertyValue("--primary")).toBe("197 100% 26%");
    expect(applyInstitutionAccent("not-a-color")).toBe(false);
  });
});
