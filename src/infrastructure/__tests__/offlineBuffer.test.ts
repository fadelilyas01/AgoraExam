import { describe, it, expect, beforeEach } from "vitest";
import { offlineExamBuffer } from "../offlineBuffer";

describe("EncryptedOfflineBuffer (AES-256-GCM — Issue #5)", () => {
  beforeEach(() => {
    offlineExamBuffer.clear();
    window.sessionStorage.clear();
  });

  it("génère des clés d'idempotence uniques via CSPRNG", () => {
    const k1 = offlineExamBuffer.generateIdempotencyKey();
    const k2 = offlineExamBuffer.generateIdempotencyKey();
    expect(k1.length).toBeGreaterThanOrEqual(32);
    expect(k1).not.toBe(k2);
  });

  it("chiffre en AES-256-GCM dans sessionStorage et restaure sans perte", async () => {
    const saved = await offlineExamBuffer.saveSnapshot({
      answers: { q1: "Réponse confidentielle", q2: "42" },
      flaggedQuestions: [1],
      scratchpadText: "Brouillon personnel",
      pendingSync: true,
    });
    expect(saved).not.toBeNull();

    // Vérifier que les données stockées dans sessionStorage ne sont pas en clair
    const rawStored = window.sessionStorage.getItem("agora_encrypted_draft_v2");
    expect(rawStored).not.toBeNull();
    expect(rawStored).not.toContain("Réponse confidentielle");
    expect(rawStored).not.toContain("Brouillon personnel");

    const restored = await offlineExamBuffer.loadSnapshot();
    expect(restored).not.toBeNull();
    expect(restored?.answers).toEqual({ q1: "Réponse confidentielle", q2: "42" });
    expect(restored?.flaggedQuestions).toEqual([1]);
    expect(restored?.scratchpadText).toBe("Brouillon personnel");
    expect(restored?.pendingSync).toBe(true);
  });

  it("rejette immédiatement un tampon chiffré altéré (authentification GCM)", async () => {
    await offlineExamBuffer.saveSnapshot({
      answers: { q1: "Intègre" },
      flaggedQuestions: [],
      scratchpadText: "",
      pendingSync: true,
    });

    const raw = window.sessionStorage.getItem("agora_encrypted_draft_v2");
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!) as { iv: number[]; data: number[] };
    parsed.data[0] = (parsed.data[0] + 1) % 256;
    window.sessionStorage.setItem("agora_encrypted_draft_v2", JSON.stringify(parsed));

    const tampered = await offlineExamBuffer.loadSnapshot();
    expect(tampered).toBeNull();
  });
});
