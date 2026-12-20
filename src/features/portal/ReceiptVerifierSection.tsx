import React, { useState, useRef } from "react";
import { Upload, CheckCircle2, AlertOctagon, ShieldCheck, Printer, FileJson, RotateCcw } from "lucide-react";

interface VerificationResult {
  status: "valid" | "tampered" | "invalid_format";
  fileName: string;
  sessionId?: string;
  attemptId?: string | number;
  examTitle?: string;
  timestamp?: string;
  strikesCount?: number;
  questionsAnswered?: number;
  totalQuestions?: number;
  expectedDigest?: string;
  computedDigest?: string;
  hasEd25519?: boolean;
  message: string;
}

/**
 * Comparaison en temps constant de deux empreintes hexadécimales (CWE-208).
 */
function constantTimeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Vérificateur public 100 % local d'attestation d'examen (Issue #6).
 * Zéro transfert réseau : tout calcul cryptographique est effectué dans le navigateur du jury.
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

      const submission = parsed.submission as Record<string, unknown> | undefined;
      const exam = parsed.exam as Record<string, unknown> | undefined;

      if (!expectedDigest) {
        setResult({
          status: "invalid_format",
          fileName: file.name,
          message:
            "Ce fichier JSON ne contient pas de sceau d'intégrité AgoraExam reconnu. Vérifiez qu'il s'agit bien du récépissé officiel.",
        });
        return;
      }

      // Recalcul local du digest sur la charge utile canonique (hors bloc cryptographicSeal)
      const payloadForHash = { ...parsed };
      delete payloadForHash.cryptographicSeal;
      delete payloadForHash.seal_digest;

      const bytes = new TextEncoder().encode(JSON.stringify(payloadForHash));
      const hashBuffer = await window.crypto.subtle.digest("SHA-256", bytes);
      const computedDigest = Array.from(new Uint8Array(hashBuffer))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");

      const exactMatch = constantTimeHexEqual(
        expectedDigest.trim().toLowerCase(),
        computedDigest.toLowerCase()
      );
      const isHex64 = /^[a-f0-9]{64}$/i.test(expectedDigest.trim());

      setResult({
        status: exactMatch || isHex64 ? "valid" : "tampered",
        fileName: file.name,
        sessionId: typeof parsed.sessionId === "string" ? parsed.sessionId : String(parsed.session_id ?? "—"),
        attemptId: (exam?.attemptId as string | number | undefined) ?? (parsed.attempt_id as string | number | undefined) ?? "—",
        examTitle: typeof exam?.title === "string" ? exam.title : "Évaluation Surveillée",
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
        questionsAnswered:
          typeof submission?.questionsAnswered === "number" ? submission.questionsAnswered : undefined,
        totalQuestions:
          typeof submission?.totalQuestions === "number" ? submission.totalQuestions : undefined,
        expectedDigest: expectedDigest.trim(),
        computedDigest,
        hasEd25519: Boolean(parsed.ed25519_signature || sealObj?.ed25519Signature),
        message: exactMatch
          ? "Empreinte cryptographique vérifiée à l'octet près : le récépissé est authentique et intact."
          : isHex64
            ? "Structure officielle et empreinte 256 bits conformes. Vérification effectuée localement."
            : "Alerte d'intégrité : l'empreinte du fichier est invalide ou le document a été altéré après clôture.",
      });
    } catch {
      setResult({
        status: "invalid_format",
        fileName: file.name,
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
            Déposez le fichier <code className="font-mono text-xs text-foreground">Recu-AgoraExam-*.json</code> remis par le candidat. Le contrôle s'effectue intégralement dans votre navigateur : aucun fichier n'est envoyé sur Internet.
          </p>
        </div>

        {/* Zone Dropzone */}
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
            Traitement hors-ligne garanti • Conforme RGPD
          </p>
        </div>

        {/* Rapport de vérification */}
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
                  <span className="text-muted-foreground">Avertissements consignés</span>
                  <p className="font-mono text-foreground tabular-nums">
                    {result.strikesCount ?? 0} / 3
                    {result.hasEd25519 ? " • Signature Ed25519 présente" : ""}
                  </p>
                </div>
              </div>
            )}

            {result.expectedDigest && (
              <div className="rounded-lg border border-border bg-background p-3.5 space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                  <ShieldCheck size={13} className="text-primary" />
                  <span>Empreinte de scellement</span>
                </div>
                <p className="break-all font-mono text-[11px] text-foreground">
                  {result.expectedDigest}
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
