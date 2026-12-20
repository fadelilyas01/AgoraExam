import React, { useState } from "react";
import { Menu, X, ArrowUpRight, Sun, Moon, Contrast } from "lucide-react";
import { AgoraExamLogo, GitHubLogo } from "../../components/Logos";
import { AccessibilitySettings, ThemeMode } from "../../types/exam";
import { Locale, PortalTranslations } from "../../i18n/translations";
import { PortalTab } from "./types";

interface PortalNavbarProps {
  activeTab: PortalTab;
  onSelectTab: (tab: PortalTab) => void;
  onLaunchApp?: () => void;
  a11ySettings: AccessibilitySettings;
  onUpdateA11y: (patch: Partial<AccessibilitySettings>) => void;
  locale: Locale;
  onToggleLocale: () => void;
  t: PortalTranslations;
}

export const PortalNavbar: React.FC<PortalNavbarProps> = ({
  activeTab,
  onSelectTab,
  onLaunchApp,
  a11ySettings,
  onUpdateA11y,
  locale,
  onToggleLocale,
  t,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems: { id: PortalTab; label: string }[] = [
    { id: "home", label: t.nav.home },
    { id: "download", label: t.nav.download },
    { id: "verify", label: t.nav.verify },
    { id: "docs", label: t.nav.docs },
    { id: "student", label: t.nav.student },
  ];

  const handleSelect = (tab: PortalTab) => {
    onSelectTab(tab);
    setMobileMenuOpen(false);
  };

  const cycleTheme = () => {
    const order: ThemeMode[] = ["dark", "light", "high-contrast"];
    const next = order[(order.indexOf(a11ySettings.theme) + 1) % order.length];
    onUpdateA11y({ theme: next });
  };

  const themeTitle =
    a11ySettings.theme === "dark"
      ? "Thème sombre (cliquer pour passer en clair)"
      : a11ySettings.theme === "light"
        ? "Thème clair (cliquer pour passer en contraste AAA)"
        : "Contraste élevé WCAG AAA (cliquer pour passer en sombre)";

  return (
    <header className="sticky top-0 z-40 w-full border-b border-border/80 bg-background/90 backdrop-blur-md">
      {/* Filet institutionnel supérieur UQO (Pantone 7469 C) */}
      <div aria-hidden="true" className="h-[3px] w-full bg-primary" />
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-4 sm:px-6 lg:px-8">
        {/* Gauche : Identité AgoraExam */}
        <button
          type="button"
          onClick={() => handleSelect("home")}
          className="flex items-center gap-2.5 rounded-md py-1 text-left transition-opacity hover:opacity-90"
        >
          <AgoraExamLogo size={26} />
          <span className="text-base font-bold tracking-tight text-foreground">
            AgoraExam
          </span>
        </button>

        {/* Centre : Navigation aérée avec indicateur actif fin */}
        <nav
          aria-label="Navigation principale"
          className="hidden md:flex items-center gap-1"
        >
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                aria-current={isActive ? "page" : undefined}
                className={`relative px-3.5 py-2 text-sm font-semibold transition-colors ${
                  isActive
                    ? "text-primary"
                    : "text-foreground/80 hover:text-foreground"
                }`}
              >
                <span>{item.label}</span>
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-3 -bottom-[13px] h-[2px] rounded-full bg-primary"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Droite : Langue, Thème, GitHub & CTA */}
        <div className="hidden md:flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleLocale}
            title={locale === "fr" ? "Switch to English" : "Passer en français"}
            aria-label={locale === "fr" ? "Switch to English" : "Passer en français"}
            className="inline-flex h-8 items-center justify-center rounded-md border border-border bg-card px-2 text-xs font-bold uppercase text-foreground transition-colors hover:bg-muted"
          >
            {locale === "fr" ? "EN" : "FR"}
          </button>

          <button
            type="button"
            onClick={cycleTheme}
            title={themeTitle}
            aria-label={themeTitle}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
          >
            {a11ySettings.theme === "dark" && <Moon size={15} />}
            {a11ySettings.theme === "light" && <Sun size={15} />}
            {a11ySettings.theme === "high-contrast" && <Contrast size={15} />}
          </button>

          <a
            href="https://github.com/fadelilyas01/AgoraExam"
            target="_blank"
            rel="noopener noreferrer"
            title="Voir le dépôt GitHub"
            aria-label="Code source sur GitHub"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
          >
            <GitHubLogo size={15} />
          </a>

          {onLaunchApp && (
            <>
              <span aria-hidden="true" className="mx-1 h-4 w-px bg-border" />
              <button
                type="button"
                onClick={onLaunchApp}
                className="interactive-button inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90"
              >
                <span>{t.nav.testGate}</span>
                <ArrowUpRight size={13} />
              </button>
            </>
          )}
        </div>

        {/* Mobile : Thème + Burger */}
        <div className="flex items-center gap-1.5 md:hidden">
          <button
            type="button"
            onClick={cycleTheme}
            aria-label={themeTitle}
            className="inline-flex h-10 w-10 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/70 hover:text-foreground"
          >
            {a11ySettings.theme === "dark" && <Moon size={16} />}
            {a11ySettings.theme === "light" && <Sun size={16} />}
            {a11ySettings.theme === "high-contrast" && <Contrast size={16} />}
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-label={mobileMenuOpen ? "Fermer le menu" : "Ouvrir le menu"}
            className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-border bg-card text-foreground"
          >
            {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>

      {/* Menu Mobile */}
      {mobileMenuOpen && (
        <div className="border-t border-border bg-card px-4 py-4 md:hidden animate-fade-in-up">
          <nav aria-label="Navigation mobile" className="flex flex-col gap-1">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelect(item.id)}
                  className={`flex min-h-[44px] items-center justify-between rounded-md px-3 text-sm font-medium ${
                    isActive
                      ? "bg-muted text-foreground"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                  }`}
                >
                  <span>{item.label}</span>
                  {isActive && <span className="h-1.5 w-1.5 rounded-full bg-primary" />}
                </button>
              );
            })}
          </nav>

          {onLaunchApp && (
            <div className="mt-4 border-t border-border pt-4">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onLaunchApp();
                }}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground"
              >
                <span>{t.nav.testGateMobile}</span>
                <ArrowUpRight size={15} />
              </button>
            </div>
          )}
        </div>
      )}
    </header>
  );
};
