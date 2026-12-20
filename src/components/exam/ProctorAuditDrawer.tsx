import React, { useRef } from "react";
import { Shield, X, Download, Eye, Mic, AlertTriangle, CheckCircle2 } from "lucide-react";
import { useFocusTrap } from "../../hooks/useFocusTrap";
import { GazeDirection } from "../../services/faceDetection";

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
}) => {
  const drawerRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(drawerRef, isOpen, onClose);

  if (!isOpen) return null;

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
