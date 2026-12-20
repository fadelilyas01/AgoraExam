import React, { useState } from "react";
import { Copy, Check, Shield, BookOpen } from "lucide-react";
import { MoodleLogo } from "../../components/Logos";

/**
 * Documentation Enseignants & Intégration Moodle directe (modèle SEB sans serveur intermédiaire).
 */
export const DocsSection: React.FC = () => {
  const [moodleHost, setMoodleHost] = useState("moodle.universite.fr");
  const [quizId, setQuizId] = useState("48291");
  const [policy, setPolicy] = useState<"hybrid" | "audit" | "strict">("hybrid");
  const [copied, setCopied] = useState(false);

  const safeHost = moodleHost.replace(/[^a-zA-Z0-9.-]/g, "") || "moodle.universite.fr";
  const safeQuiz = quizId.replace(/[^0-9]/g, "") || "48291";

  const moodleHtmlSnippet = `<!-- Bouton de lancement direct AgoraExam (Sans serveur tiers) -->
<div style="padding:16px;border:1px solid #d4d4d8;border-radius:8px;font-family:sans-serif;">
  <strong>Examen surveillé via AgoraExam</strong>
  <p style="margin:8px 0 12px;font-size:14px;color:#52525b;">
    Débranchez tout écran secondaire puis lancez l'épreuve dans l'application AgoraExam.
  </p>
  <a href="agoraexam://launch?host=${safeHost}&quizid=${safeQuiz}&policy=${policy}"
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

  return (
    <section className="bg-background">
      <div className="mx-auto max-w-5xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20 space-y-12">
        <div className="space-y-2 border-b border-border pb-6">
          <p className="font-mono text-xs uppercase tracking-wider text-primary">
            Intégration directe Moodle • Zéro infrastructure serveur
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            Déployer une épreuve en 2 minutes
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed max-w-2xl">
            Comme Safe Exam Browser, AgoraExam communique directement entre le poste candidat et
            votre instance Moodle existante. Aucun serveur relais ni plugin propriétaire n'est requis.
          </p>
        </div>

        {/* Générateur de bloc Moodle */}
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="lg:col-span-5 space-y-4 rounded-xl border border-border bg-card p-6">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <MoodleLogo size={18} />
              <span>Paramètres de l'épreuve</span>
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
          </div>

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
                Au lancement, le lien ouvre automatiquement le navigateur sécurisé local, verrouille
                le poste et protège la session sans jamais transiter par un serveur tiers.
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
