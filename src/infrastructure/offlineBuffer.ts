/**
 * Tampon hors-ligne chiffré AES-256-GCM (Web Crypto API native) avec clés d'idempotence CSPRNG.
 * Stocke uniquement dans sessionStorage (jamais localStorage) pour prévenir les fuites post-session.
 */

const BUFFER_STORAGE_KEY = "agora_encrypted_draft_v2";

export interface OfflineExamSnapshot {
  idempotencyKey: string;
  updatedAt: string;
  answers: Record<string, string>;
  flaggedQuestions: number[];
  scratchpadText: string;
  pendingSync: boolean;
}

class EncryptedOfflineBuffer {
  private sessionKey: CryptoKey | null = null;

  private async ensureKey(): Promise<CryptoKey | null> {
    if (typeof window === "undefined" || !window.crypto?.subtle) {
      return null;
    }
    if (!this.sessionKey) {
      this.sessionKey = await window.crypto.subtle.generateKey(
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"]
      );
    }
    return this.sessionKey;
  }

  public generateIdempotencyKey(): string {
    if (typeof window !== "undefined" && window.crypto?.randomUUID) {
      return window.crypto.randomUUID();
    }
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  public async saveSnapshot(snapshot: Omit<OfflineExamSnapshot, "idempotencyKey" | "updatedAt">): Promise<OfflineExamSnapshot | null> {
    const key = await this.ensureKey();
    if (!key) return null;

    const fullSnapshot: OfflineExamSnapshot = {
      ...snapshot,
      idempotencyKey: this.generateIdempotencyKey(),
      updatedAt: new Date().toISOString(),
    };

    try {
      const iv = window.crypto.getRandomValues(new Uint8Array(12));
      const encoded = new TextEncoder().encode(JSON.stringify(fullSnapshot));
      const cipherBuffer = await window.crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        key,
        encoded
      );

      const payload = {
        iv: Array.from(iv),
        data: Array.from(new Uint8Array(cipherBuffer)),
      };
      window.sessionStorage.setItem(BUFFER_STORAGE_KEY, JSON.stringify(payload));
      return fullSnapshot;
    } catch {
      return null;
    }
  }

  public async loadSnapshot(): Promise<OfflineExamSnapshot | null> {
    if (typeof window === "undefined" || !this.sessionKey) return null;
    const raw = window.sessionStorage.getItem(BUFFER_STORAGE_KEY);
    if (!raw) return null;

    try {
      const parsed = JSON.parse(raw) as { iv: number[]; data: number[] };
      const iv = new Uint8Array(parsed.iv);
      const data = new Uint8Array(parsed.data);
      const decrypted = await window.crypto.subtle.decrypt(
        { name: "AES-GCM", iv },
        this.sessionKey,
        data
      );
      return JSON.parse(new TextDecoder().decode(decrypted)) as OfflineExamSnapshot;
    } catch {
      return null;
    }
  }

  public clear(): void {
    if (typeof window !== "undefined") {
      window.sessionStorage.removeItem(BUFFER_STORAGE_KEY);
    }
    this.sessionKey = null;
  }
}

export const offlineExamBuffer = new EncryptedOfflineBuffer();
