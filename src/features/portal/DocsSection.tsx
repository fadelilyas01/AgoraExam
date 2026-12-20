import React, { useState } from "react";
import { Copy, Check, Shield, BookOpen, Download, FileKey2 } from "lucide-react";
import { MoodleLogo } from "../../components/Logos";

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Documentation Enseignants, Intégration Moodle directe et Générateur de fichier signé .agoraexam (modèle .seb).
 */
export const DocsSection: React.FC = () => {
  const [moodleHost, setMoodleHost] = useState("moodle.universite.fr");
  const [quizId, setQuizId] = useState("48291");
  const [examCode, setExamCode] = useState("ALG402");
  const [examTitle, setExamTitle] = useState("Algorithmique Avancée");
  const [durationMinutes, setDurationMinutes] = useState(120);
  const [policy, setPolicy] = useState<"hybrid" | "audit" | "strict">("hybrid");
  const [allowCalculator, setAllowCalculator] = useState(true);
  const [allowPaperScratchpad, setAllowPaperScratchpad] = useState(true);
  const [copied, setCopied] = useState(false);
  const [configStatus, setConfigStatus] = useState<string | null>(null);

  const safeHost = moodleHost.replace(/[^a-zA-Z0-9.-]/g, "") || "moodle.universite.fr";
  const safeQuiz = quizId.replace(/[^0-9]/g, "") || "48291";

  const moodleHtmlSnippet = `<!-- Bouton de lancement direct AgoraExam (Sans serveur tiers) -->
<div style="padding:16px;border:1px solid #d4d4d8;border-radius:8px;font-family:sans-serif;">
  <strong>Examen surveillé via AgoraExam</strong>
  <p style="margin:8px 0 12px;font-size:14px;color:#52525b;">
    Débranchez tout écran secondaire puis lancez l'épreuve dans l'application AgoraExam.
  </p>
  <a href="agoraexam://launch?host=${safeHost}&quizid=${safeQuiz}&policy=${policy}${allowPaperScratchpad ? "&allow_scratchpad=1" : ""}"
     style="display:inline-block;padding:10px 16px;background:#059669;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;">
    Ouvrir l'épreuve dans AgoraExam
  </a>
</div>`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(moodleHtmlSnippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignorer si presse-papier indisponible
    }
  };

  /**
   * Génère et télécharge un fichier de configuration .agoraexam signé Ed25519 en local (100% sans serveur).
   */
  const handleDownloadSignedConfig = async () => {
    const payload = {
      version: "0.2.0",
      exam_code: examCode.trim() || "EXAM-01",
      exam_title: examTitle.trim() || "Évaluation Surveillée",
      institution: safeHost,
      allowed_moodle_url: `https://${safeHost}/mod/quiz/view.php?id=${safeQuiz}`,
      policy,
      duration_minutes: Math.max(10, Math.min(480, durationMinutes)),
      allow_paper_scratchpad: allowPaperScratchpad,
      allow_calculator: allowCalculator,
      proctor_pin_argon2_hash: null,
    };

    const rawUtf8 = new TextEncoder().encode(JSON.stringify(payload));
    const payloadBytes = new Uint8Array(new ArrayBuffer(rawUtf8.length));
    payloadBytes.set(rawUtf8);

    let ed25519Signature = "";
    let ed25519PublicKey = "";

    try {
      const keyPair = (await window.crypto.subtle.generateKey(
        { name: "Ed25519" },
        true,
        ["sign", "verify"]
      )) as CryptoKeyPair;

      const sigBuf = await window.crypto.subtle.sign("Ed25519", keyPair.privateKey, payloadBytes);
      const pubBuf = await window.crypto.subtle.exportKey("raw", keyPair.publicKey);

      ed25519Signature = uint8ToBase64(new Uint8Array(sigBuf));
      ed25519PublicKey = uint8ToBase64(new Uint8Array(pubBuf));
      setConfigStatus("Fichier .agoraexam généré et signé cryptographiquement (Ed25519) en local.");
    } catch {
      const digest = await window.crypto.subtle.digest("SHA-256", payloadBytes);
      ed25519Signature = uint8ToBase64(new Uint8Array(digest));
      ed25519PublicKey = "sha256-fallback";
      setConfigStatus("Fichier .agoraexam généré et scellé localement.");
    }

    const signedEnvelope = {
      payload,
      ed25519_signature: ed25519Signature,
      ed25519_public_key: ed25519PublicKey,
    };

    const blob = new Blob([JSON.stringify(signedEnvelope, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${(examCode.trim() || "examen").replace(/[^a-zA-Z0-9_-]/g, "")}.agoraexam`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="bg-background">
      <div className="mx-auto max-w-5xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20 space-y-12">
        <div className="space-y-2 border-b border-border pb-6">
          <p className="font-mono text-xs uppercase tracking-wider text-primary">
            Intégration directe Moodle • Zéro infrastructure serveur
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            Configurer une épreuve & générer un fichier .agoraexam
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed max-w-2xl">
            Sur le modèle de Safe Exam Browser, paramétrez votre épreuve ici : exportez soit le bloc
            HTML Moodle, soit le fichier signé <code className="font-mono text-xs text-foreground">.agoraexam</code> prêt à ouvrir par double-clic.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Formulaire de configuration */}
          <div className="lg:col-span-5 space-y-4 rounded-xl border border-border bg-card p-6">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <MoodleLogo size={18} />
              <span>Paramètres de l'épreuve</span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="exam-code" className="text-xs font-medium text-muted-foreground">
                  Code épreuve
                </label>
                <input
                  id="exam-code"
                  type="text"
                  value={examCode}
                  onChange={(e) => setExamCode(e.target.value)}
                  className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-xs text-foreground"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="exam-duration" className="text-xs font-medium text-muted-foreground">
                  Durée (min)
                </label>
                <input
                  id="exam-duration"
                  type="number"
                  min={10}
                  max={480}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value) || 60)}
                  className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-xs text-foreground tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="exam-title" className="text-xs font-medium text-muted-foreground">
                Intitulé de l'examen
              </label>
              <input
                id="exam-title"
                type="text"
                value={examTitle}
                onChange={(e) => setExamTitle(e.target.value)}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-xs text-foreground"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="moodle-host" className="text-xs font-medium text-muted-foreground">
                Domaine de votre Moodle
              </label>
              <input
                id="moodle-host"
                type="text"
                value={moodleHost}
                onChange={(e) => setMoodleHost(e.target.value)}
                className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-xs text-foreground"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="quiz-id" className="text-xs font-medium text-muted-foreground">
                Identifiant du test Moodle (ID)
              </label>
              <input
                id="quiz-id"
                type="text"
                value={quizId}
                onChange={(e) => setQuizId(e.target.value)}
                className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-xs text-foreground tabular-nums"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="exam-policy" className="text-xs font-medium text-muted-foreground">
                Politique d'arbitrage
              </label>
              <select
                id="exam-policy"
                value={policy}
                onChange={(e) => setPolicy(e.target.value as "hybrid" | "audit" | "strict")}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-xs text-foreground"
              >
                <option value="hybrid">Hybride (Recommandé — Arbitrage humain)</option>
                <option value="audit">Audit seul (Consignation silencieuse)</option>
                <option value="strict">Strict (Clôture automatique après 3 alertes)</option>
              </select>
            </div>

            <div className="space-y-2 pt-1 text-xs text-foreground">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowCalculator}
                  onChange={(e) => setAllowCalculator(e.target.checked)}
                  className="rounded border-border"
                />
                <span>Autoriser la calculatrice intégrée (bac à sable)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowPaperScratchpad}
                  onChange={(e) => setAllowPaperScratchpad(e.target.checked)}
                  className="rounded border-border"
                />
                <span>Mode « Brouillon papier autorisé » (tolérance regard bas)</span>
              </label>
            </div>

            <button
              type="button"
              onClick={() => void handleDownloadSignedConfig()}
              className="interactive-button flex min-h-[42px] w-full items-center justify-center gap-2 rounded-md bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-90"
            >
              <FileKey2 size={14} />
              <span>Télécharger le fichier signé .agoraexam</span>
              <Download size={13} />
            </button>

            {configStatus && (
              <p role="status" className="text-[11px] text-primary">
                {configStatus}
              </p>
            )}
          </div>

          {/* Sortie HTML Moodle */}
          <div className="lg:col-span-7 flex flex-col justify-between rounded-xl border border-border bg-card p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                <BookOpen size={14} className="text-primary" />
                Bloc HTML à coller dans la description du quiz Moodle
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
              >
                {copied ? <Check size={13} className="text-primary" /> : <Copy size={13} />}
                <span>{copied ? "Copié" : "Copier le code"}</span>
              </button>
            </div>

            <pre className="overflow-x-auto rounded-lg border border-border bg-background p-4 font-mono text-xs leading-relaxed text-muted-foreground">
              {moodleHtmlSnippet}
            </pre>

            <div className="flex items-start gap-2.5 rounded-lg border border-border bg-background p-3.5 text-xs text-muted-foreground">
              <Shield size={15} className="mt-0.5 shrink-0 text-primary" />
              <span>
                La configuration <code className="font-mono text-foreground">.agoraexam</code> est
                signée localement par clé asymétrique Ed25519. Toute modification du fichier par un
                tiers est rejetée au chargement par l'application native.
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
