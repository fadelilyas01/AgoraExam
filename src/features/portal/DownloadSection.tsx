import React from "react";
import { Download, ExternalLink, ShieldCheck, Check } from "lucide-react";
import { WindowsLogo, AppleLogo, LinuxLogo } from "../../components/Logos";
import { DetectedOS } from "./types";

interface DownloadSectionProps {
  detectedOS: DetectedOS;
}

interface ReleaseArtifact {
  os: DetectedOS;
  name: string;
  arch: string;
  filename: string;
  size: string;
  url: string;
  checksumUrl: string;
  icon: React.ReactNode;
  notes: string[];
}

const RELEASE_BASE = "https://github.com/fadelilyas01/AgoraExam/releases/latest/download";

const ARTIFACTS: ReleaseArtifact[] = [
  {
    os: "windows",
    name: "Windows 10 / 11",
    arch: "x86_64",
    filename: "AgoraExam-Setup.exe",
    size: "20.7 Mo",
    url: `${RELEASE_BASE}/AgoraExam-Setup.exe`,
    checksumUrl: `${RELEASE_BASE}/SHA256SUMS-windows.txt`,
    icon: <WindowsLogo size={20} />,
    notes: [
      "Installation dans le profil utilisateur sans mot de passe administrateur.",
      "Déploiement MSI disponible pour les parcs gérés (Intune / GPO).",
    ],
  },
  {
    os: "mac",
    name: "macOS Apple Silicon",
    arch: "ARM64 (M1–M4)",
    filename: "AgoraExam-aarch64.dmg",
    size: "4.9 Mo",
    url: `${RELEASE_BASE}/AgoraExam-aarch64.dmg`,
    checksumUrl: `${RELEASE_BASE}/SHA256SUMS-macos.txt`,
    icon: <AppleLogo size={20} />,
    notes: [
      "Ouvrez l'image disque et glissez AgoraExam dans Applications.",
      "Au premier lancement, utilisez Clic droit > Ouvrir si macOS demande confirmation.",
    ],
  },
  {
    os: "linux",
    name: "Linux (Ubuntu, Debian, Fedora)",
    arch: "AppImage / DEB",
    filename: "AgoraExam.AppImage",
    size: "84 Mo",
    url: `${RELEASE_BASE}/AgoraExam.AppImage`,
    checksumUrl: `${RELEASE_BASE}/SHA256SUMS-linux.txt`,
    icon: <LinuxLogo size={20} />,
    notes: [
      "Exécutable autonome compatible X11 et Wayland.",
      "Paquet .deb également publié dans la même release GitHub.",
    ],
  },
];

export const DownloadSection: React.FC<DownloadSectionProps> = ({ detectedOS }) => {
  return (
    <section className="bg-background">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20 space-y-10">
        <div className="flex flex-col gap-4 border-b border-border pb-8 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-2 max-w-2xl">
            <p className="font-sans text-xs font-bold uppercase tracking-wider text-primary">
              Distribution Officielle • v0.2.0
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              Télécharger AgoraExam
            </h1>
            <p className="text-base text-muted-foreground leading-relaxed">
              Application autonome sans serveur distant. Chaque binaire est compilé publiquement via
              GitHub Actions avec son manifeste d'intégrité généré automatiquement au build.
            </p>
          </div>
          <a
            href="https://github.com/fadelilyas01/AgoraExam/releases"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <span>Toutes les releases GitHub</span>
            <ExternalLink size={12} />
          </a>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {ARTIFACTS.map((item) => {
            const isRecommended = item.os === detectedOS;
            return (
              <div
                key={item.filename}
                className={`flex flex-col justify-between rounded-xl border bg-card p-6 space-y-6 ${
                  isRecommended ? "border-primary/60" : "border-border"
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 text-foreground">
                      {item.icon}
                      <div>
                        <h2 className="text-base font-bold leading-tight">{item.name}</h2>
                        <span className="font-sans text-xs font-medium text-muted-foreground">
                          {item.arch} • <span className="tabular-nums">{item.size}</span>
                        </span>
                      </div>
                    </div>
                    {isRecommended && (
                      <span className="rounded border border-primary/40 bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-medium text-primary">
                        Votre OS
                      </span>
                    )}
                  </div>

                  <ul className="space-y-2 text-sm text-muted-foreground leading-relaxed">
                    {item.notes.map((note) => (
                      <li key={note} className="flex items-start gap-2">
                        <Check size={13} className="mt-0.5 shrink-0 text-primary" />
                        <span>{note}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-2.5 pt-2 border-t border-border">
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`interactive-button flex min-h-[42px] w-full items-center justify-center gap-2 rounded-md px-4 text-xs font-semibold ${
                      isRecommended
                        ? "bg-primary text-primary-foreground hover:opacity-90"
                        : "border border-border bg-background text-foreground hover:bg-muted"
                    }`}
                  >
                    <Download size={14} />
                    <span>Télécharger {item.filename}</span>
                  </a>

                  <a
                    href={item.checksumUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-center gap-1.5 text-[11px] font-mono text-muted-foreground hover:text-foreground"
                  >
                    <ShieldCheck size={12} className="text-primary" />
                    <span>Manifeste d'intégrité officiel</span>
                    <ExternalLink size={10} />
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
