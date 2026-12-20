/**
 * Gestion cryptographique du code d'accès candidat configuré par l'administrateur d'épreuve.
 * - Aucun code n'est jamais stocké en clair (CWE-798 & CWE-312).
 * - Sel aléatoire CSPRNG 128 bits (CWE-338).
 * - Comparaison en temps constant XOR (CWE-208).
 */

const PREFIX = "sha256-salted:";

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await window.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Génère un hash salé non réversible pour le code d'accès à l'épreuve.
 */
export async function hashExamAccessCode(rawCode: string): Promise<string> {
  const clean = rawCode.trim();
  if (clean.length < 4) {
    throw new Error("Le code d'accès doit contenir au moins 4 caractères.");
  }
  const saltBytes = window.crypto.getRandomValues(new Uint8Array(16));
  const saltHex = Array.from(saltBytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const digest = await sha256Hex(`${saltHex}:${clean}`);
  return `${PREFIX}${saltHex}:${digest}`;
}

/**
 * Vérifie un code saisi par l'étudiant contre le hash salé configuré par l'administrateur.
 */
export async function verifyExamAccessCode(
  candidateInput: string,
  expectedSaltedHash: string
): Promise<boolean> {
  const clean = candidateInput.trim();
  const target = expectedSaltedHash.trim();
  if (!clean || !target.startsWith(PREFIX)) return false;

  const rest = target.slice(PREFIX.length);
  const parts = rest.split(":");
  if (parts.length !== 2) return false;

  const [saltHex, expectedDigest] = parts;
  if (!/^[a-f0-9]{16,64}$/i.test(saltHex) || !/^[a-f0-9]{64}$/i.test(expectedDigest)) {
    return false;
  }

  const computedDigest = await sha256Hex(`${saltHex}:${clean}`);
  return constantTimeEqual(computedDigest.toLowerCase(), expectedDigest.toLowerCase());
}

/**
 * Valide syntaxiquement un hash salé de code d'accès (ex: provenant de l'URL ou d'un fichier .agoraexam).
 */
export function isValidAccessCodeHash(value: string | null | undefined): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed.startsWith(PREFIX)) return false;
  const parts = trimmed.slice(PREFIX.length).split(":");
  return (
    parts.length === 2 &&
    /^[a-f0-9]{16,64}$/i.test(parts[0]) &&
    /^[a-f0-9]{64}$/i.test(parts[1])
  );
}
