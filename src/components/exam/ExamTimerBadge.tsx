import React from "react";
import { Clock } from "lucide-react";

interface ExamTimerBadgeProps {
  secondsRemaining: number;
  totalSeconds?: number;
}

function formatSeconds(total: number): string {
  const safe = Math.max(0, Math.floor(total));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return [hrs, mins, secs].map((v) => String(v).padStart(2, "0")).join(":");
}

/**
 * Chronomètre d'épreuve mémorisé (React.memo) avec tabular-nums et alerte WCAG < 5 min.
 */
export const ExamTimerBadge: React.FC<ExamTimerBadgeProps> = React.memo(
  ({ secondsRemaining, totalSeconds = 7200 }) => {
    const percentage = Math.max(0, Math.min(100, (secondsRemaining / totalSeconds) * 100));
    const isCritical = secondsRemaining <= 300;
    const isWarning = !isCritical && secondsRemaining <= 900;

    return (
      <div
        role="timer"
        aria-live={isCritical ? "polite" : "off"}
        className={`flex items-center gap-2 rounded-lg border px-2.5 py-1 sm:px-3 sm:py-1.5 transition-colors ${
          isCritical
            ? "border-destructive/60 bg-destructive/15 text-destructive"
            : isWarning
              ? "border-warning/50 bg-warning/15 text-warning"
              : "border-border bg-card text-foreground"
        }`}
      >
        <Clock size={14} className="shrink-0" />
        <div className="flex flex-col">
          <span className="font-mono text-xs sm:text-sm font-semibold leading-none tabular-nums">
            {formatSeconds(secondsRemaining)}
          </span>
          <div className="mt-1 h-1 w-14 overflow-hidden rounded-full bg-muted">
            <div
              className={`h-full transition-all duration-1000 ${
                isCritical ? "bg-destructive" : isWarning ? "bg-warning" : "bg-primary"
              }`}
              style={{ width: `${percentage}%` }}
            />
          </div>
        </div>
      </div>
    );
  }
);

ExamTimerBadge.displayName = "ExamTimerBadge";
