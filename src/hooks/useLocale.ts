import { useState, useCallback, useEffect } from "react";
import { Locale, TRANSLATIONS } from "../i18n/translations";

const LOCALE_STORAGE_KEY = "agora_locale_v1";

function detectInitialLocale(): Locale {
  if (typeof window === "undefined") return "fr";
  try {
    const saved = window.sessionStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === "fr" || saved === "en") return saved;
  } catch {
    // Ignorer si sessionStorage indisponible
  }
  const navLang = (navigator.language || "fr").toLowerCase();
  return navLang.startsWith("en") ? "en" : "fr";
}

export function useLocale() {
  const [locale, setLocaleState] = useState<Locale>(detectInitialLocale);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = locale;
    }
    try {
      window.sessionStorage.setItem(LOCALE_STORAGE_KEY, locale);
    } catch {
      // Ignorer
    }
  }, [locale]);

  const toggleLocale = useCallback(() => {
    setLocaleState((prev) => (prev === "fr" ? "en" : "fr"));
  }, []);

  return {
    locale,
    setLocale: setLocaleState,
    toggleLocale,
    t: TRANSLATIONS[locale],
  };
}
