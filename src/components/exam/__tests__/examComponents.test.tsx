import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ExamToolbox } from "../ExamToolbox";
import { AccessibilityToolbar } from "../AccessibilityToolbar";
import { ProctorAuditDrawer } from "../ProctorAuditDrawer";

describe("Composants d'examen AgoraExam", () => {
  it("calcule une expression dans ExamToolbox et bascule vers le brouillon", () => {
    const onScratchpadChange = vi.fn();
    render(
      <ExamToolbox
        isOpen
        onClose={vi.fn()}
        scratchpad=""
        onScratchpadChange={onScratchpadChange}
      />
    );

    const input = screen.getByLabelText("Expression mathématique");
    fireEvent.change(input, { target: { value: "sqrt(81) + 11" } });
    fireEvent.click(screen.getByRole("button", { name: /Calculer/i }));
    expect(screen.getByText("20")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Brouillon/i }));
    const textarea = screen.getByLabelText("Zone de brouillon personnel");
    fireEvent.change(textarea, { target: { value: "Note brouillon" } });
    expect(onScratchpadChange).toHaveBeenCalledWith("Note brouillon");
  });

  it("permet de changer de thème et d'activer le Tiers-Temps dans AccessibilityToolbar", () => {
    const onUpdate = vi.fn();
    render(
      <AccessibilityToolbar
        settings={{
          theme: "dark",
          fontScale: "normal",
          dyslexiaFriendly: false,
          extraTimePercent: 0,
        }}
        onUpdate={onUpdate}
        showExtraTime
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Changer le thème/i }));
    expect(onUpdate).toHaveBeenCalledWith({ theme: "light" });

    fireEvent.click(screen.getByRole("button", { name: /confort lecture/i }));
    expect(onUpdate).toHaveBeenCalledWith({ dyslexiaFriendly: true });

    const select = screen.getByRole("combobox");
    fireEvent.change(select, { target: { value: "33" } });
    expect(onUpdate).toHaveBeenCalledWith({ extraTimePercent: 33 });
  });

  it("affiche l'état nominal vide et les événements dans ProctorAuditDrawer", () => {
    render(
      <ProctorAuditDrawer
        isOpen
        onClose={vi.fn()}
        entries={[
          {
            id: "evt-1",
            timestamp: "10:12:00",
            category: "vision",
            severity: "warning",
            message: "Regard détourné prolongé détecté (left).",
          },
        ]}
        strikes={1}
        gazeDirection="left"
        voiceDetected={false}
        policy="hybrid"
      />
    );

    expect(screen.getByText("Journal d'Intégrité")).toBeInTheDocument();
    expect(screen.getByText("Tourné à gauche")).toBeInTheDocument();
    expect(screen.getByText("Calme ambiant")).toBeInTheDocument();
    expect(screen.getByText(/Regard détourné prolongé/)).toBeInTheDocument();
  });
});
