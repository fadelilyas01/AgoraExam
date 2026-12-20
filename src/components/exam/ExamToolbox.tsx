import React, { useState } from "react";
import { Calculator, FileEdit, X, Trash2, Check } from "lucide-react";
import { evaluateSafeMath } from "../../domain/safeCalculator";

interface ExamToolboxProps {
  isOpen: boolean;
  onClose: () => void;
  scratchpad: string;
  onScratchpadChange: (val: string) => void;
}

const CALC_BUTTONS = [
  "7", "8", "9", "/",
  "4", "5", "6", "*",
  "1", "2", "3", "-",
  "0", ".", "^", "+",
  "(", ")", "sqrt(", "pi",
];

/**
 * Outils d'épreuve en bac à sable (Calculatrice scientifique sans eval() + Brouillon local).
 */
export const ExamToolbox: React.FC<ExamToolboxProps> = ({
  isOpen,
  onClose,
  scratchpad,
  onScratchpadChange,
}) => {
  const [activeTool, setActiveTool] = useState<"calc" | "scratchpad">("calc");
  const [expression, setExpression] = useState("");
  const [result, setResult] = useState<string>("");
  const [error, setError] = useState<string>("");

  if (!isOpen) return null;

  const handleCompute = () => {
    try {
      const computed = evaluateSafeMath(expression);
      setResult(String(computed));
      setError("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Expression invalide");
      setResult("");
    }
  };

  return (
    <aside
      aria-label="Outils autorisés d'épreuve"
      className="fixed bottom-4 right-4 z-40 w-[340px] max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-card text-card-foreground shadow-lg animate-fade-in-up"
    >
      <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTool("calc")}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              activeTool === "calc"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted"
            }`}
          >
            <Calculator size={13} />
            Calculatrice
          </button>
          <button
            type="button"
            onClick={() => setActiveTool("scratchpad")}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              activeTool === "scratchpad"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted"
            }`}
          >
            <FileEdit size={13} />
            Brouillon
          </button>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer les outils d'épreuve"
          className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X size={15} />
        </button>
      </div>

      {activeTool === "calc" ? (
        <div className="p-4 space-y-3">
          <div className="rounded-lg border border-border bg-background p-3 space-y-1">
            <input
              type="text"
              value={expression}
              onChange={(e) => setExpression(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleCompute();
              }}
              aria-label="Expression mathématique"
              placeholder="ex: sqrt(144) + 2^5"
              className="w-full bg-transparent text-right font-mono text-sm text-foreground focus:outline-none tabular-nums"
            />
            <div className="min-h-[22px] text-right font-mono text-base font-semibold tabular-nums">
              {error ? (
                <span className="text-xs text-destructive">{error}</span>
              ) : (
                <span className="text-primary">{result || "0"}</span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {CALC_BUTTONS.map((token) => (
              <button
                key={token}
                type="button"
                onClick={() => setExpression((prev) => prev + token)}
                className="h-9 rounded-md border border-border bg-muted/40 font-mono text-xs font-medium text-foreground hover:bg-muted active:scale-95 transition-transform"
              >
                {token}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setExpression("");
                setResult("");
                setError("");
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md border border-border py-2 text-xs font-medium text-muted-foreground hover:bg-muted"
            >
              <Trash2 size={13} />
              Effacer
            </button>
            <button
              type="button"
              onClick={handleCompute}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md bg-primary py-2 text-xs font-semibold text-primary-foreground hover:opacity-90"
            >
              <Check size={13} />
              Calculer
            </button>
          </div>
        </div>
      ) : (
        <div className="p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Notes personnelles (non notées, chiffrées localement)</span>
            <span className="font-mono tabular-nums">{scratchpad.length} car.</span>
          </div>
          <textarea
            value={scratchpad}
            onChange={(e) => onScratchpadChange(e.target.value)}
            rows={7}
            aria-label="Zone de brouillon personnel"
            placeholder="Posez vos étapes de raisonnement ou formules intermédiaires..."
            className="w-full resize-none rounded-lg border border-border bg-background p-3 font-mono text-xs text-foreground focus:outline-none"
          />
        </div>
      )}
    </aside>
  );
};
