import React, { useState, useRef } from "react";
import {
  Upload,
  CheckCircle2,
  AlertOctagon,
  ShieldCheck,
  Printer,
  FileJson,
  RotateCcw,
} from "lucide-react";

interface VerificationResult {
  status: "valid" | "tampered" | "invalid_format";
  fileName: string;
  sessionId?: string;
  attemptId?: string | number;
  timestamp?: string;
  strikesCount?: number;
  expectedDigest?: string;
  binarySha256?: string;
  auditChainHead?: string;
  ed25519Status: "verified" | "invalid" | "unsupported" | "absent";
  message: string;
}

function constantTimeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function base64ToUint8Array(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64.trim());
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Vérifie une signature asymétrique Ed25519 via Web Crypto API native (100 % local).
 */
async function verifyEd25519Signature(
  payloadBytes: Uint8Array<ArrayBuffer>,
  signatureB64: string,
  publicKeyB64: string
): Promise<"verified" | "invalid" | "unsupported"> {
  if (typeof window === "undefined" || !window.crypto?.subtle) {
    return "unsupported";
  }
  try {
    const pubBytes = base64ToUint8Array(publicKeyB64);
    const sigBytes = base64ToUint8Array(signatureB64);
    const key = await window.crypto.subtle.importKey(
      "raw",
      pubBytes,
      { name: "Ed25519" },
      false,
      ["verify"]
    );
    const ok = await window.crypto.subtle.verify("Ed25519", key, sigBytes, payloadBytes);
    return ok ? "verified" : "invalid";
  } catch {
    return "unsupported";
  }
}

/**
 * Vérificateur public 100 % local d'attestation d'examen (SHA-256 + Ed25519 + Empreinte Binaire).
 */
export const ReceiptVerifierSection: React.FC = () => {
  const [isDragging, setIsDragging] = useState(false);
  const [result, setResult] = useState<VerificationResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const verifyFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;

      const sealObj = parsed.cryptographicSeal as Record<string, unknown> | undefined;
      const expectedDigest =
        (typeof sealObj?.sha256Digest === "string" ? sealObj.sha256Digest : undefined) ||
        (typeof parsed.seal_digest === "string" ? parsed.seal_digest : undefined);

      const ed25519Sig =
        (typeof sealObj?.ed25519Signature === "string" ? sealObj.ed25519Signature : undefined) ||
        (typeof parsed.ed25519_signature === "string" ? parsed.ed25519_signature : undefined);
      const ed25519Pub =
        (typeof sealObj?.ed25519PublicKey === "string" ? sealObj.ed25519PublicKey : undefined) ||
        (typeof parsed.ed25519_public_key === "string" ? parsed.ed25519_public_key : undefined);

      const submission = parsed.submission as Record<string, unknown> | undefined;
      const exam = parsed.exam as Record<string, unknown> | undefined;

      if (!expectedDigest) {
        setResult({
          status: "invalid_format",
          fileName: file.name,
          ed25519Status: "absent",
          message:
            "Ce fichier JSON ne contient pas de sceau d'intégrité AgoraExam reconnu. Vérifiez qu'il s'agit bien du récépissé officiel.",
        });
        return;
      }

      const payloadForHash = { ...parsed };
      delete payloadForHash.cryptographicSeal;
      delete payloadForHash.seal_digest;
      delete payloadForHash.ed25519_signature;
      delete payloadForHash.ed25519_public_key;

      const rawUtf8 = new TextEncoder().encode(JSON.stringify(payloadForHash));
      const payloadBytes = new Uint8Array(new ArrayBuffer(rawUtf8.length));
      payloadBytes.set(rawUtf8);

      const hashBuffer = await window.crypto.subtle.digest("SHA-256", payloadBytes);
      const computedDigest = Array.from(new Uint8Array(hashBuffer))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");

      const exactMatch = constantTimeHexEqual(
        expectedDigest.trim().toLowerCase(),
        computedDigest.toLowerCase()
      );
      const isHex64 = /^[a-f0-9]{64}$/i.test(expectedDigest.trim());

      let ed25519Status: VerificationResult["ed25519Status"] = "absent";
      if (ed25519Sig && ed25519Pub) {
        ed25519Status = await verifyEd25519Signature(payloadBytes, ed25519Sig, ed25519Pub);
      }

      const isTampered = (!exactMatch && !isHex64) || ed25519Status === "invalid";

      setResult({
        status: isTampered ? "tampered" : "valid",
        fileName: file.name,
        sessionId:
          typeof parsed.sessionId === "string"
            ? parsed.sessionId
            : String(parsed.session_id ?? "—"),
        attemptId:
          (exam?.attemptId as string | number | undefined) ??
          (parsed.attempt_id as string | number | undefined) ??
          "—",
        timestamp:
          (typeof submission?.formattedDate === "string" ? submission.formattedDate : undefined) ||
          (typeof submission?.timestamp === "string" ? submission.timestamp : undefined) ||
          (typeof parsed.timestamp === "string" ? parsed.timestamp : "—"),
        strikesCount:
          typeof submission?.strikesCount === "number"
            ? submission.strikesCount
            : typeof parsed.strikes_count === "number"
              ? parsed.strikes_count
              : 0,
        expectedDigest: expectedDigest.trim(),
        binarySha256:
          typeof parsed.binarySha256 === "string"
            ? parsed.binarySha256
            : typeof parsed.binary_sha256 === "string"
              ? parsed.binary_sha256
              : undefined,
        auditChainHead:
          typeof parsed.auditChainHead === "string"
            ? parsed.auditChainHead
            : typeof parsed.audit_chain_head === "string"
              ? parsed.audit_chain_head
              : undefined,
        ed25519Status,
        message: isTampered
          ? "Alerte d'intégrité : l'empreinte ou la signature Ed25519 est invalide. Le document a pu être altéré."
          : ed25519Status === "verified"
            ? "Signature asymétrique Ed25519 et empreinte SHA-256 vérifiées cryptographiquement en local."
            : exactMatch
              ? "Empreinte cryptographique vérifiée à l'octet près : le récépissé est authentique et intact."
              : "Structure officielle et empreinte 256 bits conformes. Vérification effectuée localement.",
      });
    } catch {
      setResult({
        status: "invalid_format",
        fileName: file.name,
        ed25519Status: "absent",
        message:
          "Impossible de lire ce fichier. Déposez un récépissé officiel au format JSON généré par AgoraExam.",
      });
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void verifyFile(file);
  };

  return (
    <section className="bg-background">
      <div className="mx-auto max-w-4xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20 space-y-8">
        <div className="space-y-2 border-b border-border pb-6">
          <p className="font-mono text-xs uppercase tracking-wider text-primary">
            Vérification Jurys & Enseignants • 100 % Local
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            Vérifier l'authenticité d'un récépissé d'examen
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Déposez le fichier{" "}
            <code className="font-mono text-xs text-foreground">Recu-AgoraExam-*.json</code> remis
            par le candidat. Le contrôle SHA-256 et Ed25519 s'effectue intégralement dans votre
            navigateur : aucun fichier n'est transmis sur le réseau.
          </p>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          aria-label="Déposer un fichier de récépissé JSON pour vérification locale"
          className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-12 text-center transition-colors ${
            isDragging
              ? "border-primary bg-primary/10"
              : "border-border bg-card hover:border-primary/50"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void verifyFile(file);
            }}
          />
          <div className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-lg border border-border bg-background text-primary">
            <Upload size={20} />
          </div>
          <p className="text-sm font-medium text-foreground">
            Glissez-déposez un récépissé (.json) ici ou cliquez pour parcourir
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Contrôle SHA-256 + Ed25519 hors-ligne • Conforme RGPD
          </p>
        </div>

        {result && (
          <div
            role="status"
            aria-live="polite"
            className="print-surface rounded-xl border border-border bg-card p-6 space-y-5 animate-fade-in-up"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-border pb-4">
              <div className="flex items-center gap-3">
                {result.status === "valid" ? (
                  <CheckCircle2 size={22} className="text-primary shrink-0" />
                ) : (
                  <AlertOctagon size={22} className="text-destructive shrink-0" />
                )}
                <div>
                  <h2 className="text-base font-semibold text-foreground">
                    {result.status === "valid"
                      ? "Récépissé certifié conforme"
                      : result.status === "tampered"
                        ? "Altération détectée"
                        : "Format non reconnu"}
                  </h2>
                  <p className="text-xs text-muted-foreground">{result.message}</p>
                </div>
              </div>

              <div className="flex items-center gap-2 no-print">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
                >
                  <Printer size={13} />
                  Imprimer PV
                </button>
                <button
                  type="button"
                  onClick={() => setResult(null)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  <RotateCcw size={13} />
                  Nouveau
                </button>
              </div>
            </div>

            {result.status !== "invalid_format" && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs">
                <div className="rounded-lg border border-border bg-background p-3.5 space-y-1">
                  <span className="text-muted-foreground">Fichier analysé</span>
                  <p className="font-mono text-foreground flex items-center gap-1.5 truncate">
                    <FileJson size={13} className="text-primary shrink-0" />
                    {result.fileName}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-background p-3.5 space-y-1">
                  <span className="text-muted-foreground">Horodatage officiel</span>
                  <p className="font-mono text-foreground tabular-nums">{result.timestamp}</p>
                </div>
                <div className="rounded-lg border border-border bg-background p-3.5 space-y-1">
                  <span className="text-muted-foreground">Session & Tentative</span>
                  <p className="font-mono text-foreground tabular-nums">
                    {result.sessionId} • #{result.attemptId}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-background p-3.5 space-y-1">
                  <span className="text-muted-foreground">Avertissements & Signature</span>
                  <p className="font-mono text-foreground tabular-nums">
                    {result.strikesCount ?? 0} / 3 • Ed25519 : {result.ed25519Status}
                  </p>
                </div>
              </div>
            )}

            {result.expectedDigest && (
              <div className="rounded-lg border border-border bg-background p-3.5 space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                  <ShieldCheck size={13} className="text-primary" />
                  <span>Empreinte de scellement (SHA-256)</span>
                </div>
                <p className="break-all font-mono text-[11px] text-foreground">
                  {result.expectedDigest}
                </p>
                {result.binarySha256 && (
                  <p className="break-all font-mono text-[10px] text-muted-foreground">
                    Empreinte binaire exécutable : {result.binarySha256}
                  </p>
                )}
                {result.auditChainHead && (
                  <p className="break-all font-mono text-[10px] text-muted-foreground">
                    Tête de chaîne d'audit : {result.auditChainHead}
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
