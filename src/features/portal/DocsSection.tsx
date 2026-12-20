import React, { useState, useEffect } from "react";
import { Copy, Check, Shield, BookOpen, Download, FileKey2, KeyRound, Globe, Lock, Building2 } from "lucide-react";
import { hashExamAccessCode } from "../../domain/accessCode";
import { isValidHexColor } from "../../domain/themeBranding";

type LmsType = "moodle" | "canvas" | "brightspace" | "blackboard" | "custom";

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

async function sha256Hex(text: string): Promise<string> {
  if (typeof window === "undefined" || !window.crypto?.subtle) return "";
  const bytes = new TextEncoder().encode(text);
  const digest = await window.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Configurateur Administrateur d'épreuve (équivalent SEB Config Tool, 100 % autonome sans serveur distant).
 * Permet d'initier un examen : domaine Moodle, whitelist URLs, PIN surveillant, ConfigKey et export .agoraexam signé Ed25519.
 */
export const DocsSection: React.FC = () => {
  const [institutionName, setInstitutionName] = useState("Mon Établissement Universitaire");
  const [institutionAccentHex, setInstitutionAccentHex] = useState("#005F85");
  const [lmsType, setLmsType] = useState<LmsType>("moodle");
  const [moodleHost, setMoodleHost] = useState("moodle.universite.edu");
  const [quizId, setQuizId] = useState("48291");
  const [customExamUrl, setCustomExamUrl] = useState("https://canvas.universite.edu/courses/101/quizzes/42");
  const [examCode, setExamCode] = useState("EXAM-101");
  const [examTitle, setExamTitle] = useState("Évaluation Surveillée");
  const [durationMinutes, setDurationMinutes] = useState(120);
  const [policy, setPolicy] = useState<"hybrid" | "audit" | "strict">("hybrid");
  const [allowCalculator, setAllowCalculator] = useState(true);
  const [allowPaperScratchpad, setAllowPaperScratchpad] = useState(true);
  const [allowedExtraUrls, setAllowedExtraUrls] = useState("");
  const [validFromLocal, setValidFromLocal] = useState("");
  const [validUntilLocal, setValidUntilLocal] = useState("");
  const [examAccessCode, setExamAccessCode] = useState("");
  const [examAccessHash, setExamAccessHash] = useState<string>("");
  const [proctorPinInput, setProctorPinInput] = useState("");
  const [configKey, setConfigKey] = useState<string>("");
  const [copiedHtml, setCopiedHtml] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [configStatus, setConfigStatus] = useState<string | null>(null);

  const safeHost = moodleHost.replace(/[^a-zA-Z0-9.-]/g, "") || "moodle.universite.edu";
  const safeQuiz = quizId.replace(/[^0-9]/g, "") || "48291";
  const resolvedExamUrl =
    lmsType === "moodle"
      ? `https://${safeHost}/mod/quiz/view.php?id=${safeQuiz}`
      : customExamUrl.trim().startsWith("https://")
        ? customExamUrl.trim()
        : `https://${safeHost}`;
  const safeAccent = isValidHexColor(institutionAccentHex) ? institutionAccentHex : "#005F85";
  const parsedWhitelist = allowedExtraUrls
    .split("\n")
    .map((u) => u.trim())
    .filter((u) => u.startsWith("https://"));

  useEffect(() => {
    let cancelled = false;
    if (examAccessCode.trim().length >= 4) {
      void hashExamAccessCode(examAccessCode).then((h) => {
        if (!cancelled) setExamAccessHash(h);
      });
    } else {
      setExamAccessHash("");
    }
    return () => {
      cancelled = true;
    };
  }, [examAccessCode]);

  const generateRandomAccessCode = () => {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = window.crypto.getRandomValues(new Uint8Array(8));
    const code = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
    setExamAccessCode(`${code.slice(0, 4)}-${code.slice(4)}`);
  };

  useEffect(() => {
    const canonical = JSON.stringify({
      host: safeHost,
      quizId: safeQuiz,
      examCode: examCode.trim(),
      policy,
      durationMinutes,
      allowCalculator,
      allowPaperScratchpad,
      allowedExtraUrls: parsedWhitelist,
      requiresAccessCode: examAccessHash.length > 0,
    });
    void sha256Hex(canonical).then(setConfigKey);
  }, [
    safeHost,
    safeQuiz,
    examCode,
    policy,
    durationMinutes,
    allowCalculator,
    allowPaperScratchpad,
    allowedExtraUrls,
    examAccessHash,
  ]);

  const moodleHtmlSnippet = `<!-- Bouton de lancement direct AgoraExam (Sans serveur tiers — Compatible tout LMS) -->
<div style="padding:16px;border:1px solid #d4d4d8;border-radius:8px;font-family:sans-serif;">
  <strong>Examen surveillé via AgoraExam — ${institutionName.replace(/[<>]/g, "")}</strong>
  <p style="margin:8px 0 12px;font-size:14px;color:#52525b;">
    Débranchez tout écran secondaire${examAccessHash ? ", préparez le code d'accès communiqué par votre enseignant" : ""} puis lancez l'épreuve dans AgoraExam.
  </p>
  <a href="agoraexam://launch?url=${encodeURIComponent(resolvedExamUrl)}&policy=${policy}${allowPaperScratchpad ? "&allow_scratchpad=1" : ""}${examAccessHash ? `&access_hash=${encodeURIComponent(examAccessHash)}` : ""}"
     style="display:inline-block;padding:10px 16px;background:${safeAccent};color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;">
    Ouvrir l'épreuve dans AgoraExam
  </a>
</div>`;

  const copyText = async (text: string, setter: (v: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(text);
      setter(true);
      setTimeout(() => setter(false), 2000);
    } catch {
      // Ignorer si presse-papier indisponible
    }
  };

  const handleDownloadSignedConfig = async () => {
    let proctorPinHash: string | null = null;
    if (proctorPinInput.trim().length >= 6) {
      if (proctorPinInput.trim().startsWith("$argon2id$")) {
        proctorPinHash = proctorPinInput.trim();
      } else {
        // Sel aléatoire CSPRNG pour ne jamais écrire le PIN en clair dans le fichier .agoraexam
        const saltBytes = window.crypto.getRandomValues(new Uint8Array(16));
        const saltHex = Array.from(saltBytes, (b) => b.toString(16).padStart(2, "0")).join("");
        const digest = await sha256Hex(`${saltHex}:${proctorPinInput.trim()}`);
        proctorPinHash = `sha256-salted:${saltHex}:${digest}`;
      }
    }

    const payload = {
      version: "0.2.0",
      exam_code: examCode.trim() || "EXAM-101",
      exam_title: examTitle.trim() || "Évaluation Surveillée",
      institution: institutionName.trim() || "Établissement Universitaire",
      institution_accent_hex: safeAccent,
      lms_type: lmsType,
      allowed_moodle_url: resolvedExamUrl,
      allowed_extra_urls: parsedWhitelist,
      policy,
      duration_minutes: Math.max(10, Math.min(480, durationMinutes)),
      allow_paper_scratchpad: allowPaperScratchpad,
      allow_calculator: allowCalculator,
      proctor_pin_argon2_hash: proctorPinHash,
      access_code_hash: examAccessHash || null,
      valid_from_iso: validFromLocal ? new Date(validFromLocal).toISOString() : null,
      valid_until_iso: validUntilLocal ? new Date(validUntilLocal).toISOString() : null,
      config_key_sha256: configKey,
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
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20 space-y-10">
        <div className="space-y-2 border-b border-border pb-6">
          <p className="font-sans text-xs font-bold uppercase tracking-wider text-primary">
            Console Administrateur / Enseignant • Modèle SEB sans serveur
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Initier un examen & générer une configuration signée .agoraexam
          </h1>
          <p className="text-base text-muted-foreground leading-relaxed max-w-2xl">
            Paramétrez l'épreuve, définissez le code surveillant de salle, la liste blanche d'URLs et
            exportez votre fichier <code className="font-mono text-xs text-foreground">.agoraexam</code> signé Ed25519 ainsi que la <code className="font-mono text-xs text-foreground">ConfigKey</code> Moodle.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Colonne gauche : Configurateur Administrateur complet */}
          <div className="lg:col-span-6 space-y-4 rounded-xl border border-border bg-card p-6">
            <div className="flex items-center gap-2 text-sm font-bold text-foreground">
              <Building2 size={17} className="text-primary" />
              <span>Identité de l'établissement & plateforme LMS</span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2 space-y-1.5">
                <label htmlFor="inst-name" className="text-xs font-medium text-muted-foreground">
                  Nom de l'établissement
                </label>
                <input
                  id="inst-name"
                  type="text"
                  value={institutionName}
                  onChange={(e) => setInstitutionName(e.target.value)}
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-xs text-foreground"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="inst-color" className="text-xs font-medium text-muted-foreground">
                  Couleur d'accent
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="inst-color"
                    type="color"
                    value={safeAccent}
                    onChange={(e) => setInstitutionAccentHex(e.target.value)}
                    className="h-8 w-10 cursor-pointer rounded border border-border bg-background p-0.5"
                  />
                  <input
                    type="text"
                    aria-label="Code hexadécimal couleur d'accent"
                    value={institutionAccentHex}
                    onChange={(e) => setInstitutionAccentHex(e.target.value)}
                    className="w-full rounded-md border border-border bg-background px-2 py-1.5 font-mono text-xs text-foreground"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="lms-type" className="text-xs font-medium text-muted-foreground">
                Plateforme d'examen (LMS)
              </label>
              <select
                id="lms-type"
                value={lmsType}
                onChange={(e) => setLmsType(e.target.value as LmsType)}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-xs text-foreground"
              >
                <option value="moodle">Moodle</option>
                <option value="canvas">Canvas LMS</option>
                <option value="brightspace">Brightspace (D2L)</option>
                <option value="blackboard">Blackboard</option>
                <option value="custom">Autre plateforme HTTPS (Sakai, Exam.net…)</option>
              </select>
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

            {lmsType === "moodle" ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2 space-y-1.5">
                  <label htmlFor="moodle-host" className="text-xs font-medium text-muted-foreground">
                    Domaine Moodle autorisé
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
                    ID Quiz Moodle
                  </label>
                  <input
                    id="quiz-id"
                    type="text"
                    value={quizId}
                    onChange={(e) => setQuizId(e.target.value)}
                    className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-xs text-foreground tabular-nums"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <label htmlFor="custom-lms-url" className="text-xs font-medium text-muted-foreground">
                  URL HTTPS directe de l'épreuve ({lmsType})
                </label>
                <input
                  id="custom-lms-url"
                  type="url"
                  value={customExamUrl}
                  onChange={(e) => setCustomExamUrl(e.target.value)}
                  placeholder="https://lms.mon-universite.edu/examen/42"
                  className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-xs text-foreground"
                />
              </div>
            )}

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

            {/* Fenêtre horaire d'accès (anti-démarrage anticipé, sans serveur) */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="valid-from" className="text-xs font-medium text-muted-foreground">
                  Ouverture d'accès (optionnel)
                </label>
                <input
                  id="valid-from"
                  type="datetime-local"
                  value={validFromLocal}
                  onChange={(e) => setValidFromLocal(e.target.value)}
                  className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-xs text-foreground tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="valid-until" className="text-xs font-medium text-muted-foreground">
                  Fermeture d'accès (optionnel)
                </label>
                <input
                  id="valid-until"
                  type="datetime-local"
                  value={validUntilLocal}
                  onChange={(e) => setValidUntilLocal(e.target.value)}
                  className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-xs text-foreground tabular-nums"
                />
              </div>
            </div>

            {/* Code d'accès candidat obligatoire (porte d'entrée de l'examen) */}
            <div className="space-y-1.5 rounded-lg border border-primary/30 bg-primary/5 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="exam-access-code"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground"
                >
                  <Lock size={12} className="text-primary" />
                  <span>Code d'accès candidat obligatoire (min. 4 car.)</span>
                </label>
                <button
                  type="button"
                  onClick={generateRandomAccessCode}
                  className="rounded border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-muted"
                >
                  Générer
                </button>
              </div>
              <input
                id="exam-access-code"
                type="text"
                value={examAccessCode}
                onChange={(e) => setExamAccessCode(e.target.value)}
                placeholder="ex: ALG4-2026 (à communiquer en salle)"
                className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-xs text-foreground"
              />
              <p className="text-[11px] text-muted-foreground">
                {examAccessHash
                  ? "Verrou actif : le code est haché (SHA-256 salé) dans le fichier .agoraexam et le lien Moodle. Aucun étudiant ne peut démarrer sans ce code."
                  : "Saisissez un code pour bloquer l'accès à l'épreuve aux candidats qui ne le possèdent pas."}
              </p>
            </div>

            {/* Mot de passe surveillant de salle */}
            <div className="space-y-1.5">
              <label
                htmlFor="proctor-pin"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
              >
                <KeyRound size={12} className="text-primary" />
                <span>Code surveillant de sortie / acquittement (min. 6 car. ou hash Argon2id)</span>
              </label>
              <input
                id="proctor-pin"
                type="password"
                value={proctorPinInput}
                onChange={(e) => setProctorPinInput(e.target.value)}
                placeholder="Haché localement — jamais stocké en clair"
                className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-xs text-foreground"
              />
            </div>

            {/* Whitelist d'URLs secondaires */}
            <div className="space-y-1.5">
              <label
                htmlFor="extra-urls"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
              >
                <Globe size={12} className="text-primary" />
                <span>URLs de documentation autorisées (optionnel, 1 URL HTTPS par ligne)</span>
              </label>
              <textarea
                id="extra-urls"
                rows={2}
                value={allowedExtraUrls}
                onChange={(e) => setAllowedExtraUrls(e.target.value)}
                placeholder="https://docs.python.org/3/"
                className="w-full resize-none rounded-md border border-border bg-background px-3 py-2 font-mono text-xs text-foreground"
              />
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

          {/* Colonne droite : ConfigKey + Bloc HTML Moodle */}
          <div className="lg:col-span-6 flex flex-col gap-6">
            {/* Clé d'intégrité ConfigKey */}
            <div className="rounded-xl border border-border bg-card p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Shield size={14} className="text-primary" />
                  ConfigKey Moodle (Empreinte de configuration)
                </span>
                <button
                  type="button"
                  onClick={() => void copyText(configKey, setCopiedKey)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted"
                >
                  {copiedKey ? <Check size={12} className="text-primary" /> : <Copy size={12} />}
                  <span>{copiedKey ? "Copié" : "Copier"}</span>
                </button>
              </div>
              <p className="break-all rounded-md border border-border bg-background p-3 font-mono text-[11px] text-primary">
                {configKey || "Calcul en cours..."}
              </p>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Cette clé identifie de manière unique vos paramètres d'épreuve. Elle garantit que tous
                les candidats composent avec exactement les mêmes règles.
              </p>
            </div>

            {/* Bloc HTML Moodle */}
            <div className="flex flex-1 flex-col justify-between rounded-xl border border-border bg-card p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                  <BookOpen size={14} className="text-primary" />
                  Bloc HTML pour la description du quiz Moodle
                </span>
                <button
                  type="button"
                  onClick={() => void copyText(moodleHtmlSnippet, setCopiedHtml)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
                >
                  {copiedHtml ? <Check size={13} className="text-primary" /> : <Copy size={13} />}
                  <span>{copiedHtml ? "Copié" : "Copier le code"}</span>
                </button>
              </div>

              <pre className="overflow-x-auto rounded-lg border border-border bg-background p-4 font-mono text-xs leading-relaxed text-muted-foreground">
                {moodleHtmlSnippet}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
