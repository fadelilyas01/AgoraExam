import { describe, it, expect } from "vitest";
import { checkExamTimeWindow, isUrlAllowedForExam } from "../examSchedule";

describe("examSchedule (fenêtre horaire & whitelist URLs)", () => {
  it("autorise l'accès dans la fenêtre horaire valide", () => {
    const now = new Date("2026-12-20T09:10:00Z");
    const res = checkExamTimeWindow(
      "2026-12-20T09:00:00Z",
      "2026-12-20T09:30:00Z",
      now
    );
    expect(res.allowed).toBe(true);
  });

  it("bloque avant l'heure d'ouverture et après l'heure de fermeture", () => {
    const early = checkExamTimeWindow(
      "2026-12-20T09:00:00Z",
      null,
      new Date("2026-12-20T08:45:00Z")
    );
    expect(early.allowed).toBe(false);

    const late = checkExamTimeWindow(
      null,
      "2026-12-20T09:30:00Z",
      new Date("2026-12-20T09:35:00Z")
    );
    expect(late.allowed).toBe(false);
  });

  it("valide strictement la whitelist d'URLs HTTPS", () => {
    expect(
      isUrlAllowedForExam(
        "https://moodle.univ.fr/mod/quiz/attempt.php?id=5",
        "https://moodle.univ.fr/mod/quiz/view.php?id=5",
        ["https://docs.python.org/3/"]
      )
    ).toBe(true);

    expect(
      isUrlAllowedForExam(
        "https://docs.python.org/3/library/math.html",
        "https://moodle.univ.fr/mod/quiz/view.php?id=5",
        ["https://docs.python.org/3/"]
      )
    ).toBe(true);

    expect(
      isUrlAllowedForExam(
        "https://chatgpt.com/",
        "https://moodle.univ.fr/mod/quiz/view.php?id=5",
        ["https://docs.python.org/3/"]
      )
    ).toBe(false);
  });
});
