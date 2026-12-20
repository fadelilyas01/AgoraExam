import React from "react";
import { Sun, Moon, Contrast, Type, Clock } from "lucide-react";
import { AccessibilitySettings, ThemeMode } from "../../types/exam";

interface AccessibilityToolbarProps {
  settings: AccessibilitySettings;
  onUpdate: (patch: Partial<AccessibilitySettings>) => void;
  showExtraTime?: boolean;
}

/**
 * Barre d'accessibilité WCAG AAA & Mode Tiers-Temps (Thème, Taille de texte, Dyslexie, Majoration).
 */
export const AccessibilityToolbar: React.FC<AccessibilityToolbarProps> = ({
  settings,
  onUpdate,
  showExtraTime = false,
}) => {
  const cycleTheme = () => {
    const order: ThemeMode[] = ["dark", "light", "high-contrast"];
    const next = order[(order.indexOf(settings.theme) + 1) % order.length];
    onUpdate({ theme: next });
  };

  const cycleFontScale = () => {
    const order: AccessibilitySettings["fontScale"][] = ["normal", "large", "xlarge"];
    const next = order[(order.indexOf(settings.fontScale) + 1) % order.length];
    onUpdate({ fontScale: next });
  };

  const themeLabel =
    settings.theme === "dark"
      ? "Sombre"
      : settings.theme === "light"
        ? "Clair"
        : "Contraste AAA";

  return (
    <div
      role="group"
      aria-label="Options d'accessibilité et d'affichage"
      className="inline-flex flex-wrap items-center gap-1.5"
    >
      <button
        type="button"
        onClick={cycleTheme}
        aria-label={`Changer le thème d'affichage (actuel : ${themeLabel})`}
        title={`Thème : ${themeLabel}`}
        className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted transition-colors"
      >
        {settings.theme === "dark" && <Moon size={13} />}
        {settings.theme === "light" && <Sun size={13} />}
        {settings.theme === "high-contrast" && <Contrast size={13} />}
        <span className="hidden sm:inline">{themeLabel}</span>
      </button>

      <button
        type="button"
        onClick={cycleFontScale}
        aria-label={`Ajuster la taille du texte (actuelle : ${settings.fontScale})`}
        title="Taille du texte"
        className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1.5 text-xs font-medium text-foreground hover:bg-muted transition-colors tabular-nums"
      >
        <Type size={13} />
        <span>
          {settings.fontScale === "normal" ? "A" : settings.fontScale === "large" ? "A+" : "A++"}
        </span>
      </button>

      <button
        type="button"
        onClick={() => onUpdate({ dyslexiaFriendly: !settings.dyslexiaFriendly })}
        aria-pressed={settings.dyslexiaFriendly}
        aria-label="Activer l'espacement confort lecture"
        title="Confort lecture (espacement augmenté)"
        className={`rounded-md border px-2 py-1.5 text-xs font-medium transition-colors ${
          settings.dyslexiaFriendly
            ? "border-primary bg-primary/15 text-primary"
            : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
        }`}
      >
        Confort lecture
      </button>

      {showExtraTime && (
        <label className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2 py-1 text-xs text-muted-foreground">
          <Clock size={12} />
          <span className="sr-only">Aménagement Tiers-Temps</span>
          <select
            value={settings.extraTimePercent}
            onChange={(e) =>
              onUpdate({
                extraTimePercent: Number(e.target.value) as AccessibilitySettings["extraTimePercent"],
              })
            }
            className="bg-transparent text-xs font-medium text-foreground focus:outline-none tabular-nums"
          >
            <option value={0}>Temps standard</option>
            <option value={25}>Tiers-temps +25%</option>
            <option value={33}>Tiers-temps +33%</option>
            <option value={50}>Majoration +50%</option>
          </select>
        </label>
      )}
    </div>
  );
};
