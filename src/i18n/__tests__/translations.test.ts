import { describe, it, expect } from "vitest";
import { TRANSLATIONS } from "../translations";

describe("i18n translations (FR / EN)", () => {
  it("contient toutes les clés françaises et anglaises non vides", () => {
    for (const locale of ["fr", "en"] as const) {
      const t = TRANSLATIONS[locale];
      expect(t.nav.home.length).toBeGreaterThan(0);
      expect(t.nav.download.length).toBeGreaterThan(0);
      expect(t.nav.verify.length).toBeGreaterThan(0);
      expect(t.nav.docs.length).toBeGreaterThan(0);
      expect(t.hero.title.length).toBeGreaterThan(0);
      expect(t.hero.metrics).toHaveLength(4);
    }
  });
});
