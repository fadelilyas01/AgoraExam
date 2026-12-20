import { describe, it, expect } from "vitest";
import {
  hashExamAccessCode,
  verifyExamAccessCode,
  isValidAccessCodeHash,
} from "../accessCode";

describe("accessCode (verrou code d'accès administrateur)", () => {
  it("génère un hash salé valide et vérifie le bon code en temps constant", async () => {
    const hash = await hashExamAccessCode("ALG4-2026");
    expect(isValidAccessCodeHash(hash)).toBe(true);
    expect(hash).not.toContain("ALG4-2026");

    expect(await verifyExamAccessCode("ALG4-2026", hash)).toBe(true);
    expect(await verifyExamAccessCode("  ALG4-2026  ", hash)).toBe(true);
    expect(await verifyExamAccessCode("ALG4-2025", hash)).toBe(false);
    expect(await verifyExamAccessCode("", hash)).toBe(false);
  });

  it("refuse un code trop court (< 4 caractères)", async () => {
    await expect(hashExamAccessCode("123")).rejects.toThrow();
  });

  it("rejette les formats de hash invalides", () => {
    expect(isValidAccessCodeHash(null)).toBe(false);
    expect(isValidAccessCodeHash("plain-code")).toBe(false);
    expect(isValidAccessCodeHash("sha256-salted:short:123")).toBe(false);
  });
});
