import React, { useState, useRef, useEffect } from "react";
import {
  Download,
  Play,
  Lock,
  Monitor,
  Camera,
  CameraOff,
  Check,
  Shield,
  Clock,
  WifiOff,
} from "lucide-react";
import { WindowsLogo, AppleLogo, LinuxLogo, AgoraExamLogo } from "../../components/Logos";
import { DetectedOS, PortalTab } from "./types";

interface HeroSectionProps {
  detectedOS: DetectedOS;
  onSelectTab: (tab: PortalTab) => void;
  onLaunchApp?: () => void;
}

const OS_CTA_META: Record<DetectedOS, { label: string; sub: string; icon: React.ReactNode }> = {
  windows: {
    label: "Télécharger pour Windows",
    sub: "Installateur autonome • Sans droits admin",
    icon: <WindowsLogo size={15} />,
  },
  mac: {
    label: "Télécharger pour macOS",
    sub: "Apple Silicon & Intel • Image disque .dmg",
    icon: <AppleLogo size={15} />,
  },
  linux: {
    label: "Télécharger pour Linux",
    sub: "AppImage & paquet Debian .deb",
    icon: <LinuxLogo size={15} />,
  },
};

const KEY_METRICS = [
  { value: "0", label: "Serveur distant requis" },
  { value: "100%", label: "Exécution locale sur le poste" },
  { value: "3 OS", label: "Windows, macOS & Linux" },
  { value: "Ed25519", label: "Reçus scellés hors-ligne" },
];

export const HeroSection: React.FC<HeroSectionProps> = ({
  detectedOS,
  onSelectTab,
  onLaunchApp,
}) => {
  const [camActive, setCamActive] = useState(false);
  const [camError, setCamError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const togglePreviewCamera = async () => {
    if (camActive) {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setCamActive(false);
      setCamError(null);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamError("Accès caméra indisponible dans ce navigateur.");
      return;
    }
    try {
      setCamError(null);
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 480 }, height: { ideal: 320 }, facingMode: "user" },
        audio: false,
      });
      streamRef.current = stream;
      setCamActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      });
    } catch {
      setCamError("Autorisez la caméra dans la barre d'adresse pour tester l'aperçu.");
    }
  };

  const osCta = OS_CTA_META[detectedOS];

  return (
    <section className="border-b border-border bg-background">
      <div className="mx-auto max-w-6xl px-4 pt-16 pb-20 sm:px-6 lg:px-8 lg:pt-24 lg:pb-24">
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:items-center">
          {/* Colonne gauche : Message éditorial & Hiérarchie stricte */}
          <div className="lg:col-span-6 space-y-6 animate-fade-in-up">
            <div className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-3 py-1.5 text-sm font-medium text-foreground">
              <span className="h-2 w-2 rounded-full bg-primary" />
              <span>Navigateur d'examen autonome • Open Source • Compatible Moodle</span>
            </div>

            <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl lg:text-[44px] lg:leading-[1.12]">
              Le navigateur d'examen souverain, sans aucun serveur distant.
            </h1>

            <p className="max-w-xl text-base sm:text-[17px] leading-relaxed text-muted-foreground">
              AgoraExam verrouille le poste candidat en mode Kiosk natif, se connecte directement à
              votre plateforme <span className="font-semibold text-foreground">Moodle</span> et
              exécute les contrôles d'intégrité intégralement en local — zéro serveur distant, zéro
              abonnement, conformité Loi 25 & RGPD.
            </p>

            {/* Actions : 1 Primaire + 1 Secondaire */}
            <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={() => onSelectTab("download")}
                className="interactive-button inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90"
              >
                {osCta.icon}
                <span>{osCta.label}</span>
                <Download size={14} />
              </button>

              {onLaunchApp && (
                <button
                  type="button"
                  onClick={onLaunchApp}
                  className="interactive-button inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md border border-border bg-card px-5 py-2.5 text-sm font-medium text-foreground hover:bg-muted"
                >
                  <Play size={14} />
                  <span>Tester le sas en direct</span>
                </button>
              )}
            </div>

            <p className="text-sm text-muted-foreground font-sans">
              {osCta.sub} •{" "}
              <button
                type="button"
                onClick={() => onSelectTab("verify")}
                className="font-semibold text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-primary"
              >
                Vérifier un reçu d'examen
              </button>
            </p>
          </div>

          {/* Colonne droite : Aperçu produit réaliste, sobre et fonctionnel */}
          <div className="lg:col-span-6">
            <div className="overflow-hidden rounded-xl border border-border bg-card">
              {/* Barre titre fenêtre Kiosk */}
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <div className="flex items-center gap-2.5">
                  <AgoraExamLogo size={18} />
                  <span className="text-xs font-medium text-foreground">
                    Session Verrouillée — Moodle
                  </span>
                </div>
                <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                  <span className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 text-primary">
                    <Lock size={10} />
                    Kiosk OS
                  </span>
                  <span className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 text-foreground">
                    <Clock size={10} />
                    01:42:15
                  </span>
                </div>
              </div>

              {/* Corps de l'aperçu */}
              <div className="p-5 space-y-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono text-muted-foreground">QUESTION 03 / 08</span>
                  <span className="inline-flex items-center gap-1.5 text-primary">
                    <Check size={12} />
                    <span>Sauvegarde locale chiffrée</span>
                  </span>
                </div>

                <div className="space-y-2">
                  <p className="text-sm font-medium text-foreground leading-snug">
                    Quelle est la complexité temporelle moyenne d'une recherche dans un arbre binaire
                    équilibré (AVL) contenant n nœuds ?
                  </p>
                  <div className="grid grid-cols-1 gap-2 pt-1">
                    {[
                      { key: "A", text: "O(n) dans tous les cas", selected: false },
                      { key: "B", text: "O(log n) garanti par rééquilibrage", selected: true },
                      { key: "C", text: "O(n log n) amorti", selected: false },
                    ].map((opt) => (
                      <div
                        key={opt.key}
                        className={`flex items-center gap-3 rounded-md border px-3 py-2 text-xs ${
                          opt.selected
                            ? "border-primary bg-primary/10 text-foreground font-medium"
                            : "border-border bg-background text-muted-foreground"
                        }`}
                      >
                        <span className="font-mono text-[11px]">{opt.key}.</span>
                        <span>{opt.text}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Bandeau télémétrie locale + Aperçu caméra optionnel */}
                <div className="flex flex-col gap-3 rounded-lg border border-border bg-background p-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1 text-foreground">
                        <Monitor size={12} className="text-primary" />1 écran physique
                      </span>
                      <span className="inline-flex items-center gap-1 text-foreground">
                        <Shield size={12} className="text-primary" />0 outil distant
                      </span>
                      <span className="inline-flex items-center gap-1 text-foreground">
                        <WifiOff size={12} className="text-primary" />
                        Résilient hors-ligne
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Contrôles exécutés en mémoire locale uniquement. Aucune donnée envoyée vers un
                      serveur tiers.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={togglePreviewCamera}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted transition-colors"
                  >
                    {camActive ? <CameraOff size={13} /> : <Camera size={13} />}
                    <span>{camActive ? "Couper" : "Tester caméra"}</span>
                  </button>
                </div>

                {camError && (
                  <p role="alert" className="text-xs text-destructive">
                    {camError}
                  </p>
                )}

                {camActive && (
                  <div className="overflow-hidden rounded-lg border border-border bg-background">
                    <video
                      ref={videoRef}
                      muted
                      playsInline
                      className="h-40 w-full object-cover"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Bandeau métriques clés — Sans-serif net & tabular-nums */}
        <div className="mt-16 grid grid-cols-2 gap-6 border-t border-border pt-10 sm:grid-cols-4">
          {KEY_METRICS.map((m) => (
            <div key={m.label} className="space-y-1">
              <div className="font-sans text-2xl sm:text-3xl font-bold tracking-tight text-foreground tabular-nums">
                {m.value}
              </div>
              <div className="text-sm font-medium text-muted-foreground">{m.label}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
