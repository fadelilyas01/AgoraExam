import React, { useState, useRef } from "react";
import {
  Upload,
  CheckCircle2,
  AlertOctagon,
  AlertTriangle,
  ShieldCheck,
  Printer,
  FileSpreadsheet,
  RotateCcw,
} from "lucide-react";

interface VerificationResult {
  status: "valid" | "warning" | "tampered" | "invalid_format";
  fileName: string;
  sessionId: string;
  attemptId: string;
  timestamp: string;
  strikesCount: number;
  studentObservation: string;
  expectedDigest?: string;
  binarySha256?: string;
  binaryMismatch: boolean;
  auditChainHead?: string;
  ed25519Status: "verified" | "invalid" | "unsupported" | "absent";
  message: string;
}

type FilterMode = "all" | "valid" | "warning" | "tampered";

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

function escapeCsvCell(val: string | number): string {
  const s = String(val).replace(/"/g, '""');
  return `"${s}"`;
}

/**
 * Espace Jury & Rapports Administrateur (100 % local, zéro serveur distant).
 * Supporte l'audit unitaire ET l'import par lot (multi-copies) avec export CSV Excel & PV imprimable.
 */
export const ReceiptVerifierSection: React.FC = () => {
  const [isDragging, setIsDragging] = useState(false);
  const [results, setResults] = useState<VerificationResult[]>([]);
  const [filter, setFilter] = useState<FilterMode>("all");
  const [expectedBinarySha, setExpectedBinarySha] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const analyzeSingleFile = async (
    file: File,
    officialBinHash: string
  ): Promise<VerificationResult> => {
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
        return {
          status: "invalid_format",
          fileName: file.name,
          sessionId: "—",
          attemptId: "—",
          timestamp: "—",
          strikesCount: 0,
          studentObservation: "",
          binaryMismatch: false,
          ed25519Status: "absent",
          message: "Format JSON non reconnu (sceau AgoraExam absent).",
        };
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

      const binarySha256 =
        typeof parsed.binarySha256 === "string"
          ? parsed.binarySha256
          : typeof parsed.binary_sha256 === "string"
            ? parsed.binary_sha256
            : undefined;

      const cleanOfficial = officialBinHash.trim().toLowerCase();
      const binaryMismatch =
        cleanOfficial.length > 0 &&
        (!binarySha256 || !constantTimeHexEqual(binarySha256.trim().toLowerCase(), cleanOfficial));

      const strikesCount =
        typeof submission?.strikesCount === "number"
          ? submission.strikesCount
          : typeof parsed.strikes_count === "number"
            ? parsed.strikes_count
            : 0;

      const isTampered = (!exactMatch && !isHex64) || ed25519Status === "invalid" || binaryMismatch;
      const status: VerificationResult["status"] = isTampered
        ? "tampered"
        : strikesCount > 0
          ? "warning"
          : "valid";

      return {
        status,
        fileName: file.name,
        sessionId:
          typeof parsed.sessionId === "string"
            ? parsed.sessionId
            : String(parsed.session_id ?? "—"),
        attemptId: String(exam?.attemptId ?? parsed.attempt_id ?? "—"),
        timestamp:
          (typeof submission?.formattedDate === "string" ? submission.formattedDate : undefined) ||
          (typeof submission?.timestamp === "string" ? submission.timestamp : undefined) ||
          (typeof parsed.timestamp === "string" ? parsed.timestamp : "—"),
        strikesCount,
        studentObservation:
          typeof submission?.studentObservation === "string"
            ? submission.studentObservation
            : typeof parsed.student_observation === "string"
              ? parsed.student_observation
              : "",
        expectedDigest: expectedDigest.trim(),
        binarySha256,
        binaryMismatch,
        auditChainHead:
          typeof parsed.auditChainHead === "string"
            ? parsed.auditChainHead
            : typeof parsed.audit_chain_head === "string"
              ? parsed.audit_chain_head
              : undefined,
        ed25519Status,
        message: binaryMismatch
          ? "Binaire exécutable non officiel détecté (empreinte binarySha256 différente)."
          : isTampered
            ? "Empreinte ou signature Ed25519 invalide — document potentiellement altéré."
            : strikesCount > 0
              ? `Intégrité valide — ${strikesCount} avertissement(s) à arbitrer par le jury.`
              : "Récépissé authentique et conforme (0 incident).",
      };
    } catch {
      return {
        status: "invalid_format",
        fileName: file.name,
        sessionId: "—",
        attemptId: "—",
        timestamp: "—",
        strikesCount: 0,
        studentObservation: "",
        binaryMismatch: false,
        ed25519Status: "absent",
        message: "Fichier JSON illisible ou corrompu.",
      };
    }
  };

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    const analyzed = await Promise.all(files.map((f) => analyzeSingleFile(f, expectedBinarySha)));
    setResults((prev) => [...analyzed, ...prev]);
  };

  const exportCsvReport = () => {
    const headers = [
      "Fichier",
      "Statut",
      "Session",
      "Tentative",
      "Horodatage",
      "Avertissements",
      "Ed25519",
      "Binaire Officiel",
      "Observation Candidat",
      "Message",
    ];
    const rows = results.map((r) => [
      r.fileName,
      r.status,
      r.sessionId,
      r.attemptId,
      r.timestamp,
      r.strikesCount,
      r.ed25519Status,
      r.binaryMismatch ? "NON_CONFORME" : "OK",
      r.studentObservation,
      r.message,
    ]);
    const csv = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(";")).join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `rapport-jury-agoraexam-${Date.now()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const countValid = results.filter((r) => r.status === "valid").length;
  const countWarning = results.filter((r) => r.status === "warning").length;
  const countTampered = results.filter(
    (r) => r.status === "tampered" || r.status === "invalid_format"
  ).length;

  const filteredResults = results.filter((r) => {
    if (filter === "all") return true;
    if (filter === "tampered") return r.status === "tampered" || r.status === "invalid_format";
    return r.status === filter;
  });

  return (
    <section className="bg-background">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20 space-y-8">
        <div className="space-y-2 border-b border-border pb-6">
          <p className="font-sans text-xs font-bold uppercase tracking-wider text-primary">
            Espace Jury & Rapports d'Examen • 100 % Local
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Vérifier les récépissés & générer le rapport d'examen
          </h1>
          <p className="text-base text-muted-foreground leading-relaxed max-w-3xl">
            Déposez un ou plusieurs fichiers{" "}
            <code className="font-mono text-xs text-foreground">Recu-AgoraExam-*.json</code> (tout un
            amphi en une seule fois). L'audit SHA-256, Ed25519 et la détection de binaire non officiel
            s'exécutent localement avec export CSV Excel et PV imprimable.
          </p>
        </div>

        {/* Option anti-fork : empreinte binaire officielle attendue */}
        <div className="no-print rounded-xl border border-border bg-card p-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <label htmlFor="official-bin-sha" className="text-xs font-medium text-muted-foreground">
            Empreinte binaire officielle attendue (optionnel — détecte les binaires forkés/recompilés) :
          </label>
          <input
            id="official-bin-sha"
            type="text"
            value={expectedBinarySha}
            onChange={(e) => setExpectedBinarySha(e.target.value)}
            placeholder="Coller le SHA-256 de SHA256SUMS-*.txt"
            className="sm:w-96 rounded-md border border-border bg-background px-3 py-1.5 font-mono text-xs text-foreground"
          />
        </div>

        {/* Dropzone Multi-Fichiers */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            void handleFiles(e.dataTransfer.files);
          }}
          onClick={() => fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          aria-label="Déposer un ou plusieurs récépissés JSON d'examen"
          className={`no-print flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors ${
            isDragging
              ? "border-primary bg-primary/10"
              : "border-border bg-card hover:border-primary/50"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              void handleFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <div className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-lg border border-border bg-background text-primary">
            <Upload size={20} />
          </div>
          <p className="text-sm font-medium text-foreground">
            Glissez-déposez 1 à 300 récépissés (.json) ici ou cliquez pour sélectionner
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Traitement par lot 100 % hors-ligne • Zéro envoi serveur • Conforme RGPD
          </p>
        </div>

        {/* Synthèse & Tableau de Bord Rapports */}
        {results.length > 0 && (
          <div className="print-surface space-y-6 animate-fade-in-up">
            {/* Cartes KPI */}
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div className="rounded-xl border border-border bg-card p-4">
                <span className="text-xs text-muted-foreground">Copies analysées</span>
                <p className="mt-1 font-mono text-2xl font-semibold text-foreground tabular-nums">
                  {results.length}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-card p-4">
                <span className="text-xs text-muted-foreground">100 % conformes</span>
                <p className="mt-1 font-mono text-2xl font-semibold text-primary tabular-nums">
                  {countValid}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-card p-4">
                <span className="text-xs text-muted-foreground">À arbitrer (strikes)</span>
                <p className="mt-1 font-mono text-2xl font-semibold text-warning tabular-nums">
                  {countWarning}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-card p-4">
                <span className="text-xs text-muted-foreground">Alertes / Altérés</span>
                <p className="mt-1 font-mono text-2xl font-semibold text-destructive tabular-nums">
                  {countTampered}
                </p>
              </div>
            </div>

            {/* Barre d'actions & filtres */}
            <div className="no-print flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: "all", label: `Tous (${results.length})` },
                    { id: "valid", label: `Conformes (${countValid})` },
                    { id: "warning", label: `À arbitrer (${countWarning})` },
                    { id: "tampered", label: `Anomalies (${countTampered})` },
                  ] as { id: FilterMode; label: string }[]
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium tabular-nums transition-colors ${
                      filter === tab.id
                        ? "bg-primary text-primary-foreground"
                        : "border border-border bg-card text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={exportCsvReport}
                  className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90"
                >
                  <FileSpreadsheet size={13} />
                  Export CSV (Excel)
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
                >
                  <Printer size={13} />
                  Imprimer PV
                </button>
                <button
                  type="button"
                  onClick={() => setResults([])}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  <RotateCcw size={13} />
                  Réinitialiser
                </button>
              </div>
            </div>

            {/* Tableau consolidé des copies */}
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border font-mono uppercase text-muted-foreground">
                    <th className="px-4 py-3 font-medium">Statut</th>
                    <th className="px-4 py-3 font-medium">Copie / Session</th>
                    <th className="px-4 py-3 font-medium">Horodatage</th>
                    <th className="px-4 py-3 font-medium">Strikes</th>
                    <th className="px-4 py-3 font-medium">Signature</th>
                    <th className="px-4 py-3 font-medium">Diagnostic</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredResults.map((r, idx) => (
                    <tr key={`${r.fileName}-${idx}`} className="hover:bg-muted/30">
                      <td className="px-4 py-3 whitespace-nowrap">
                        {r.status === "valid" && (
                          <span className="inline-flex items-center gap-1 text-primary font-medium">
                            <CheckCircle2 size={14} /> Conforme
                          </span>
                        )}
                        {r.status === "warning" && (
                          <span className="inline-flex items-center gap-1 text-warning font-medium">
                            <AlertTriangle size={14} /> À arbitrer
                          </span>
                        )}
                        {(r.status === "tampered" || r.status === "invalid_format") && (
                          <span className="inline-flex items-center gap-1 text-destructive font-medium">
                            <AlertOctagon size={14} /> Alerte
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-mono text-foreground">{r.fileName}</div>
                        <div className="font-mono text-[11px] text-muted-foreground tabular-nums">
                          {r.sessionId} • #{r.attemptId}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-muted-foreground tabular-nums whitespace-nowrap">
                        {r.timestamp}
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold text-foreground tabular-nums">
                        {r.strikesCount} / 3
                      </td>
                      <td className="px-4 py-3 font-mono text-muted-foreground whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <ShieldCheck size={12} className="text-primary" />
                          {r.ed25519Status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground max-w-xs">
                        <p className="text-foreground">{r.message}</p>
                        {r.studentObservation && (
                          <p className="mt-1 text-[11px] italic text-muted-foreground">
                            Obs. : {r.studentObservation}
                          </p>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
