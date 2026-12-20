import { describe, it, expect } from "vitest";
import {
  HardwareCheckResultSchema,
  ProcessAuditResultSchema,
  SealedReceiptResultSchema,
  AccessibilitySettingsSchema,
  getSafeErrorMessage,
} from "../exam";

describe("Schémas Zod AgoraExam (validation runtime CWE-843)", () => {
  it("valide un résultat matériel conforme", () => {
    const res = HardwareCheckResultSchema.safeParse({
      is_valid: true,
      monitor_count: 1,
      primary_monitor_name: "Écran principal",
      message: "OK",
    });
    expect(res.success).toBe(true);
  });

  it("valide un audit de processus système", () => {
    const res = ProcessAuditResultSchema.safeParse({
      is_clean: false,
      detected_apps: ["AnyDesk (Contrôle à distance)"],
      vm_suspected: false,
      message: "Fermez AnyDesk",
    });
    expect(res.success).toBe(true);
  });

  it("valide un reçu scellé SHA-256 + Ed25519", () => {
    const res = SealedReceiptResultSchema.safeParse({
      seal_digest: "abcdef123456",
      ed25519_signature: "base64sig==",
      ed25519_public_key: "base64pub==",
      session_id: "AGORA-1234",
      attempt_id: 42,
      timestamp: "2026-12-17T18:00:00Z",
      strikes_count: 0,
      policy_applied: "hybrid",
      total_questions: 8,
      answers_summary: { "1": "b" },
      student_observation: "RAS",
      confinement_status: "Confinement natif vérifié",
      receipt_file_path: "evidence/42/official_receipt_42.json",
    });
    expect(res.success).toBe(true);
  });

  it("rejette des paramètres d'accessibilité invalides", () => {
    const res = AccessibilitySettingsSchema.safeParse({
      theme: "neon-purple",
      fontScale: "normal",
      dyslexiaFriendly: false,
      extraTimePercent: 99,
    });
    expect(res.success).toBe(false);
  });

  it("extrait un message d'erreur sûr sans fuite de stack", () => {
    expect(getSafeErrorMessage(new Error("Caméra occupée"), "Fallback")).toBe("Caméra occupée");
    expect(getSafeErrorMessage(null, "Fallback")).toBe("Fallback");
  });
});
