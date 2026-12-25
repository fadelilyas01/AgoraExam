import React, { useRef, useState } from "react";
import { Shield, X, Download, Eye, Mic, AlertTriangle, CheckCircle2, KeyRound, Gavel, FileCheck2 } from "lucide-react";
import { useFocusTrap } from "../../hooks/useFocusTrap";
import { GazeDirection } from "../../services/faceDetection";
import { invoke } from "@tauri-apps/api/core";

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  category: "vision" | "audio" | "hardware" | "kiosk";
  severity: "info" | "warning" | "critical";
  message: string;
}

interface ProctorAuditDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  entries: AuditLogEntry[];
  strikes: number;
  gazeDirection: GazeDirection;
  voiceDetected: boolean;
  policy: "hybrid" | "audit" | "strict";
  attemptId?: number;
  onArbitrationApplied?: (action: "dismiss" | "observe" | "expel", newStrikes: number, note: string) => void;
}

/**
 * Console d'audit surveillant Human-in-the-Loop (RGPD Art. 22) avec Focus Trap WCAG 2.2 AA.
 */
export const ProctorAuditDrawer: React.FC<ProctorAuditDrawerProps> = ({
  isOpen,
  onClose,
  entries,
  strikes,
  gazeDirection,
  voiceDetected,
  policy,
  attemptId,
  onArbitrationApplied,
}) => {
  const drawerRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(drawerRef, isOpen, onClose);
  const [proctorPin, setProctorPin] = useState("");
  const [arbitrationNote, setArbitrationNote] = useState("");
  const [arbitrationBusy, setArbitrationBusy] = useState(false);
  const [arbitrationFeedback, setArbitrationFeedback] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const [integrityBusy, setIntegrityBusy] = useState(false);
  const [integrityStatus, setIntegrityStatus] = useState<{ valid: boolean; message: string } | null>(null);

  if (!isOpen) return null;

  const handleVerifyEvidenceIntegrity = async () => {
    if (integrityBusy) return;
    setIntegrityBusy(true);
    setIntegrityStatus(null);
    try {
      const isTauri = typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__);
      if (!isTauri) {
        setIntegrityStatus({
          valid: false,
          message: "La vérification locale des preuves SHA-256 + Ed25519 requiert l'application de bureau AgoraExam.",
        });
        return;
      }
      const report = await invoke<{ is_valid: boolean; message: string }>("verifier_integrite_preuves", {
        attemptId: attemptId ?? 0,
      });
      setIntegrityStatus({ valid: report.is_valid, message: report.message });
    } catch {
      setIntegrityStatus({
        valid: false,
        message: "Aucun manifeste de preuve scellé trouvé pour cette tentative (aucune capture d'incident enregistrée).",
      });
    } finally {
      setIntegrityBusy(false);
    }
  };

  const handleArbitration = async (action: "dismiss" | "observe" | "expel") => {
    if (arbitrationBusy) return;
    if (proctorPin.trim().length < 4) {
      setArbitrationFeedback({
        type: "error",
        text: "Saisissez le code PIN surveillant pour valider la décision d'arbitrage.",
      });
      return;
    }

    setArbitrationBusy(true);
    setArbitrationFeedback(null);
    try {
      const isTauri = typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__);
      if (isTauri) {
        const [newStrikes] = await invoke<[number, boolean]>("arbitrer_infraction_surveillant", {
          pin: proctorPin.trim(),
          action,
          note: arbitrationNote.trim(),
        });
        onArbitrationApplied?.(action, newStrikes, arbitrationNote.trim());
        setArbitrationFeedback({
          type: "ok",
          text:
            action === "dismiss"
              ? "Avertissements acquittés et consignés dans le coffre-fort chiffré."
              : action === "observe"
                ? "Observation surveillant consignée sans interrompre la composition."
                : "Expulsion validée et scellée par le moteur natif.",
        });
      } else {
        setArbitrationFeedback({
          type: "error",
          text: "L'arbitrage natif authentifié par PIN requiert l'application de bureau AgoraExam.",
        });
      }
      setProctorPin("");
      setArbitrationNote("");
    } catch {
      setArbitrationFeedback({
        type: "error",
        text: "Code PIN refusé ou verrouillage temporaire actif. Vérifiez vos identifiants surveillant.",
      });
    } finally {
      setArbitrationBusy(false);
    }
  };

  const exportAuditJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      policy,
      strikes,
      totalEvents: entries.length,
      events: entries,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `agoraexam-audit-${Date.now()}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const gazeLabel: Record<GazeDirection, string> = {
    center: "Centré sur l'écran",
    left: "Tourné à gauche",
    right: "Tourné à droite",
    down: "Tourné vers le bas",
    unknown: "Non déterminé",
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60"
      role="dialog"
      aria-modal="true"
      aria-label="Journal d'intégrité de session"
    >
      <div
        ref={drawerRef}
        className="flex h-full w-full max-w-md flex-col border-l border-border bg-card text-card-foreground shadow-xl animate-fade-in-up"
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Shield size={18} className="text-primary" />
            <div>
              <h2 className="text-sm font-semibold text-foreground">Journal d'Intégrité</h2>
              <p className="text-xs text-muted-foreground">
                Politique : <span className="font-mono uppercase">{policy}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le journal d'intégrité"
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X size={16} />
          </button>
        </div>

        {/* Télémétrie locale temps réel */}
        <div className="grid grid-cols-2 gap-3 border-b border-border p-4">
          <div className="rounded-lg border border-border bg-background p-3 space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Eye size={13} className="text-primary" />
              <span>Orientation regard</span>
            </div>
            <p className="text-xs font-medium text-foreground">{gazeLabel[gazeDirection]}</p>
          </div>

          <div className="rounded-lg border border-border bg-background p-3 space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Mic size={13} className={voiceDetected ? "text-warning" : "text-primary"} />
              <span>Activité vocale (locale)</span>
            </div>
            <p className="text-xs font-medium text-foreground">
              {voiceDetected ? "Voix détectée" : "Calme ambiant"}
            </p>
          </div>
        </div>

        {/* Liste des événements */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Événements consignés</span>
            <span className="font-mono tabular-nums">
              {entries.length} événement(s) • {strikes}/3 avertissements
            </span>
          </div>

          {entries.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border py-10 text-center px-4">
              <CheckCircle2 size={24} className="text-primary mb-2" />
              <p className="text-sm font-medium text-foreground">Aucune anomalie enregistrée</p>
              <p className="text-xs text-muted-foreground mt-1">
                Votre session se déroule normalement. Toutes les vérifications restent locales.
              </p>
            </div>
          ) : (
            entries.map((entry) => (
              <div
                key={entry.id}
                className="rounded-lg border border-border bg-background p-3 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                    <AlertTriangle
                      size={12}
                      className={
                        entry.severity === "critical"
                          ? "text-destructive"
                          : entry.severity === "warning"
                            ? "text-warning"
                            : "text-primary"
                      }
                    />
                    <span className="uppercase font-mono text-[10px] text-muted-foreground">
                      {entry.category}
                    </span>
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {entry.timestamp}
                  </span>
                </div>
                <p className="text-xs text-foreground leading-relaxed">{entry.message}</p>
              </div>
            ))
          )}
        </div>

        {/* Arbitrage Surveillant Local Human-in-the-Loop (Issue #1 — 100% autonome sans serveur distant) */}
        <div className="border-t border-border bg-muted/20 p-4 space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Gavel size={14} className="text-primary" />
            <span>Arbitrage Surveillant Local (PIN requis)</span>
          </div>
          <div className="grid grid-cols-1 gap-2">
            <div className="relative">
              <KeyRound size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                type="password"
                value={proctorPin}
                onChange={(e) => setProctorPin(e.target.value)}
                placeholder="Code PIN surveillant"
                aria-label="Code PIN surveillant pour arbitrage"
                autoComplete="off"
                className="w-full rounded-md border border-border bg-background pl-8 pr-3 py-1.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </div>
            <input
              type="text"
              value={arbitrationNote}
              onChange={(e) => setArbitrationNote(e.target.value)}
              placeholder="Note de commission (ex : faux positif vérifié)"
              aria-label="Note d'arbitrage surveillant"
              maxLength={500}
              className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              disabled={arbitrationBusy}
              onClick={() => handleArbitration("dismiss")}
              className="rounded-md border border-border bg-background px-2 py-1.5 text-[11px] font-semibold text-foreground hover:bg-muted disabled:opacity-50"
            >
              Acquitter
            </button>
            <button
              type="button"
              disabled={arbitrationBusy}
              onClick={() => handleArbitration("observe")}
              className="rounded-md border border-border bg-background px-2 py-1.5 text-[11px] font-semibold text-foreground hover:bg-muted disabled:opacity-50"
            >
              Observer
            </button>
            <button
              type="button"
              disabled={arbitrationBusy}
              onClick={() => handleArbitration("expel")}
              className="rounded-md bg-destructive px-2 py-1.5 text-[11px] font-semibold text-destructive-foreground hover:opacity-90 disabled:opacity-50"
            >
              Expulser
            </button>
          </div>
          {arbitrationFeedback && (
            <p
              role="status"
              className={`text-[11px] font-medium ${
                arbitrationFeedback.type === "ok" ? "text-primary" : "text-destructive"
              }`}
            >
              {arbitrationFeedback.text}
            </p>
          )}
          <div className="pt-1 border-t border-border/60 space-y-1.5">
            <button
              type="button"
              disabled={integrityBusy}
              onClick={handleVerifyEvidenceIntegrity}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-[11px] font-medium text-foreground hover:bg-muted disabled:opacity-50"
            >
              <FileCheck2 size={13} className="text-primary" />
              {integrityBusy ? "Vérification en cours..." : "Vérifier l'intégrité des preuves (SHA-256 + Ed25519)"}
            </button>
            {integrityStatus && (
              <p
                role="status"
                className={`text-[11px] font-medium ${
                  integrityStatus.valid ? "text-primary" : "text-muted-foreground"
                }`}
              >
                {integrityStatus.message}
              </p>
            )}
          </div>
        </div>

        <div className="border-t border-border p-4 flex items-center justify-between gap-3">
          <p className="text-[11px] text-muted-foreground">
            Zéro flux vidéo/audio envoyé au cloud.
          </p>
          <button
            type="button"
            onClick={exportAuditJson}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90"
          >
            <Download size={13} />
            Exporter (.json)
          </button>
        </div>
      </div>
    </div>
  );
};
