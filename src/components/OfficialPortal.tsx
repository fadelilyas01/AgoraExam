import { useState, useEffect, lazy, Suspense } from "react";
import { AgoraExamLogo, GitHubLogo } from "./Logos";
import { ViewLoadingSkeleton } from "./ui/Skeleton";
import { useAccessibility } from "../hooks/useAccessibility";
import { PortalNavbar } from "../features/portal/PortalNavbar";
import { HeroSection } from "../features/portal/HeroSection";
import { ArchitectureSection } from "../features/portal/ArchitectureSection";
import { DownloadSection } from "../features/portal/DownloadSection";
import { ReceiptVerifierSection } from "../features/portal/ReceiptVerifierSection";
import { DocsSection } from "../features/portal/DocsSection";
import { PortalTab, detectUserOS } from "../features/portal/types";

const LiveDiagnosticWidget = lazy(() =>
  import("./StudentOnboarding").then((m) => ({ default: m.LiveDiagnosticWidget }))
);
const ThreeStepStudentJourney = lazy(() =>
  import("./StudentOnboarding").then((m) => ({ default: m.ThreeStepStudentJourney }))
);
const PrivacyAndEthicsSection = lazy(() =>
  import("./StudentOnboarding").then((m) => ({ default: m.PrivacyAndEthicsSection }))
);
const InteractiveTroubleshootingFaq = lazy(() =>
  import("./StudentOnboarding").then((m) => ({ default: m.InteractiveTroubleshootingFaq }))
);

interface OfficialPortalProps {
  initialTab?: PortalTab;
  onLaunchApp?: () => void;
}

export function OfficialPortal({ initialTab = "home", onLaunchApp }: OfficialPortalProps) {
  const [activeTab, setActiveTab] = useState<PortalTab>(initialTab);
  const { settings: a11ySettings, updateSettings: updateA11y } = useAccessibility();
  const detectedOS = detectUserOS();

  useEffect(() => {
    const syncFromHash = () => {
      const hash = window.location.hash.replace("#", "") as PortalTab;
      if (["home", "download", "verify", "docs", "student"].includes(hash)) {
        setActiveTab(hash);
      }
    };
    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);
    return () => window.removeEventListener("hashchange", syncFromHash);
  }, []);

  const handleSelectTab = (tab: PortalTab) => {
    setActiveTab(tab);
    if (typeof window !== "undefined") {
      window.location.hash = `#${tab}`;
      window.scrollTo({ top: 0, behavior: "auto" });
    }
  };

  return (
    <div className="min-h-screen w-full bg-background text-foreground flex flex-col">
      <PortalNavbar
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        onLaunchApp={onLaunchApp}
        a11ySettings={a11ySettings}
        onUpdateA11y={updateA11y}
      />

      <main className="flex-1">
        {activeTab === "home" && (
          <>
            <HeroSection
              detectedOS={detectedOS}
              onSelectTab={handleSelectTab}
              onLaunchApp={onLaunchApp}
            />
            <ArchitectureSection />
          </>
        )}

        {activeTab === "download" && <DownloadSection detectedOS={detectedOS} />}

        {activeTab === "verify" && <ReceiptVerifierSection />}

        {activeTab === "docs" && <DocsSection />}

        {activeTab === "student" && (
          <Suspense fallback={<ViewLoadingSkeleton label="Chargement du guide candidat..." />}>
            <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8 space-y-12">
              <LiveDiagnosticWidget onGoToDownloads={() => handleSelectTab("download")} />
              <ThreeStepStudentJourney onGoToDownloads={() => handleSelectTab("download")} />
              <PrivacyAndEthicsSection />
              <InteractiveTroubleshootingFaq />
            </div>
          </Suspense>
        )}
      </main>

      <footer className="border-t border-border bg-card no-print">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
          <div className="flex items-center gap-3">
            <AgoraExamLogo size={24} />
            <div>
              <p className="text-sm font-semibold text-foreground">
                AgoraExam <span className="font-mono text-xs text-primary">• UQO</span>
              </p>
              <p className="text-xs text-muted-foreground">
                Université du Québec en Outaouais (Gatineau • Saint-Jérôme) — Navigateur d'examen autonome
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-muted-foreground">
            <button
              type="button"
              onClick={() => handleSelectTab("download")}
              className="hover:text-foreground transition-colors"
            >
              Télécharger
            </button>
            <button
              type="button"
              onClick={() => handleSelectTab("verify")}
              className="hover:text-foreground transition-colors"
            >
              Vérifier un reçu
            </button>
            <button
              type="button"
              onClick={() => handleSelectTab("docs")}
              className="hover:text-foreground transition-colors"
            >
              Intégration Moodle
            </button>
            <a
              href="https://github.com/fadelilyas01/AgoraExam"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 hover:text-foreground transition-colors"
            >
              <GitHubLogo size={13} />
              <span>GitHub</span>
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
