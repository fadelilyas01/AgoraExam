/**
 * Validation de la fenêtre horaire d'accès et de la liste blanche d'URLs d'une configuration .agoraexam.
 */

export interface ExamTimeWindowCheck {
  allowed: boolean;
  reason?: string;
}

export function checkExamTimeWindow(
  validFromIso?: string | null,
  validUntilIso?: string | null,
  now: Date = new Date()
): ExamTimeWindowCheck {
  if (validFromIso && validFromIso.trim().length > 0) {
    const from = new Date(validFromIso);
    if (Number.isNaN(from.getTime())) {
      return { allowed: false, reason: "Date d'ouverture configurée invalide." };
    }
    if (now.getTime() < from.getTime()) {
      return {
        allowed: false,
        reason: `L'accès à cette épreuve ouvrira le ${from.toLocaleString("fr-FR")}.`,
      };
    }
  }

  if (validUntilIso && validUntilIso.trim().length > 0) {
    const until = new Date(validUntilIso);
    if (Number.isNaN(until.getTime())) {
      return { allowed: false, reason: "Date de fermeture configurée invalide." };
    }
    if (now.getTime() > until.getTime()) {
      return {
        allowed: false,
        reason: `La fenêtre d'accès à cette épreuve est fermée depuis le ${until.toLocaleString("fr-FR")}.`,
      };
    }
  }

  return { allowed: true };
}

export function isUrlAllowedForExam(
  candidateUrl: string,
  allowedMoodleUrl: string,
  extraUrls: string[] = []
): boolean {
  try {
    const target = new URL(candidateUrl.trim());
    if (target.protocol !== "https:") return false;

    const base = new URL(allowedMoodleUrl.trim());
    if (target.hostname === base.hostname && target.protocol === base.protocol) {
      return true;
    }

    for (const raw of extraUrls) {
      try {
        const extra = new URL(raw.trim());
        if (target.hostname === extra.hostname && extra.protocol === "https:") {
          return true;
        }
      } catch {
        // Ignorer URL malformée
      }
    }
    return false;
  } catch {
    return false;
  }
}
