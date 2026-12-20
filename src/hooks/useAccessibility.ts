import { useState, useEffect, useCallback } from "react";
import { AccessibilitySettings, AccessibilitySettingsSchema } from "../types/exam";

const STORAGE_KEY = "agora_a11y_settings_v1";

const DEFAULT_SETTINGS: AccessibilitySettings = {
  theme: "light",
  fontScale: "normal",
  dyslexiaFriendly: false,
  extraTimePercent: 0,
};

export function useAccessibility() {
  const [settings, setSettings] = useState<AccessibilitySettings>(() => {
    if (typeof window === "undefined") return DEFAULT_SETTINGS;
    try {
      const raw = window.sessionStorage.getItem(STORAGE_KEY);
      if (!raw) return DEFAULT_SETTINGS;
      const parsed = AccessibilitySettingsSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : DEFAULT_SETTINGS;
    } catch {
      return DEFAULT_SETTINGS;
    }
  });

  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    root.classList.remove("dark", "light", "high-contrast");
    root.classList.add(settings.theme);

    root.classList.remove("font-scale-large", "font-scale-xlarge");
    if (settings.fontScale === "large") root.classList.add("font-scale-large");
    if (settings.fontScale === "xlarge") root.classList.add("font-scale-xlarge");

    root.classList.toggle("dyslexia-friendly", settings.dyslexiaFriendly);

    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignorer si sessionStorage indisponible
    }
  }, [settings]);

  const updateSettings = useCallback((patch: Partial<AccessibilitySettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  return { settings, updateSettings };
}
