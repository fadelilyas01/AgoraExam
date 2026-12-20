/**
 * Application sécurisée d'une couleur d'accent institutionnelle (#RRGGBB) issue d'un fichier .agoraexam.
 * Convertit en triplet HSL compatible avec les variables CSS Tailwind (--primary / --ring) sans injection CSS.
 */

const HEX_COLOR_RE = /^#([0-9a-fA-F]{6})$/;

export function isValidHexColor(hex: string | null | undefined): hex is string {
  return typeof hex === "string" && HEX_COLOR_RE.test(hex.trim());
}

export function hexToHslTriplet(hex: string): string | null {
  const match = HEX_COLOR_RE.exec(hex.trim());
  if (!match) return null;

  const num = parseInt(match[1], 16);
  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;

  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (delta !== 0) {
    s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
    switch (max) {
      case r:
        h = ((g - b) / delta + (g < b ? 6 : 0)) * 60;
        break;
      case g:
        h = ((b - r) / delta + 2) * 60;
        break;
      case b:
        h = ((r - g) / delta + 4) * 60;
        break;
    }
  }

  return `${Math.round(h)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%`;
}

export function applyInstitutionAccent(hex: string | null | undefined): boolean {
  if (typeof document === "undefined" || !isValidHexColor(hex)) return false;
  const hsl = hexToHslTriplet(hex);
  if (!hsl) return false;
  document.documentElement.style.setProperty("--primary", hsl);
  document.documentElement.style.setProperty("--ring", hsl);
  return true;
}

export function resetInstitutionAccent(): void {
  if (typeof document === "undefined") return;
  document.documentElement.style.removeProperty("--primary");
  document.documentElement.style.removeProperty("--ring");
}
