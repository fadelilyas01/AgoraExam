import { z } from "zod";

export const SurveillancePolicySchema = z.enum(["hybrid", "audit", "strict"]);
export type SurveillancePolicy = z.infer<typeof SurveillancePolicySchema>;

export const HardwareCheckResultSchema = z.object({
  is_valid: z.boolean(),
  monitor_count: z.number().int().nonnegative(),
  primary_monitor_name: z.string(),
  message: z.string(),
});
export type HardwareCheckResult = z.infer<typeof HardwareCheckResultSchema>;

export const ProcessAuditResultSchema = z.object({
  is_clean: z.boolean(),
  detected_apps: z.array(z.string()),
  vm_suspected: z.boolean(),
  message: z.string(),
});
export type ProcessAuditResult = z.infer<typeof ProcessAuditResultSchema>;

export const StrikeNotificationSchema = z.object({
  strike_number: z.number().int().nonnegative(),
  max_strikes: z.number().int().positive(),
  reason: z.string(),
  timestamp: z.string(),
});
export type StrikeNotification = z.infer<typeof StrikeNotificationSchema>;

export const InfractionResultSchema = z.object({
  strike_number: z.number().int().nonnegative(),
  max_strikes: z.number().int().positive(),
  reason: z.string(),
  is_expelled: z.boolean(),
  is_proctor_alert: z.boolean(),
  evidence_path: z.string().nullable().optional(),
  timestamp: z.string(),
});
export type InfractionResult = z.infer<typeof InfractionResultSchema>;

export const SealedReceiptResultSchema = z.object({
  seal_digest: z.string(),
  ed25519_signature: z.string().optional(),
  ed25519_public_key: z.string().optional(),
  session_id: z.string(),
  attempt_id: z.number().int().nonnegative(),
  timestamp: z.string(),
  strikes_count: z.number().int().nonnegative(),
  policy_applied: z.string(),
  total_questions: z.number().int().positive(),
  answers_summary: z.record(z.string(), z.string()),
  student_observation: z.string(),
  confinement_status: z.string(),
  receipt_file_path: z.string().nullable().optional(),
});
export type SealedReceiptResult = z.infer<typeof SealedReceiptResultSchema>;

export const ThemeModeSchema = z.enum(["dark", "light", "high-contrast"]);
export type ThemeMode = z.infer<typeof ThemeModeSchema>;

export const AccessibilitySettingsSchema = z.object({
  theme: ThemeModeSchema,
  fontScale: z.enum(["normal", "large", "xlarge"]),
  dyslexiaFriendly: z.boolean(),
  extraTimePercent: z.union([z.literal(0), z.literal(25), z.literal(33), z.literal(50)]),
});
export type AccessibilitySettings = z.infer<typeof AccessibilitySettingsSchema>;

/**
 * Extrait un message utilisateur sûr depuis une erreur inconnue sans exposer de stack trace (CWE-209).
 */
export function getSafeErrorMessage(err: unknown, fallback: string): string {
  if (typeof err === "string" && err.trim().length > 0) {
    return err;
  }
  if (err && typeof err === "object") {
    if ("message" in err && typeof (err as { message: unknown }).message === "string") {
      return (err as { message: string }).message;
    }
  }
  return fallback;
}
