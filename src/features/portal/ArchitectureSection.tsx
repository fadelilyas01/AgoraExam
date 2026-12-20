import React from "react";
import { Lock, Cpu, ShieldCheck, Check, Minus } from "lucide-react";

const PILLARS = [
  {
    icon: <Lock size={18} className="text-primary" />,
    title: "Confinement natif type Safe Exam Browser",
    description:
      "Plein écran forcé, neutralisation des raccourcis système, purge native du presse-papier, détection des seconds écrans et audit des outils de contrôle à distance avant et pendant l'épreuve.",
  },
  {
    icon: <Cpu size={18} className="text-primary" />,
    title: "100 % autonome, zéro serveur distant",
    description:
      "Aucun cloud intermédiaire, aucun abonnement SaaS et aucun transfert vidéo. L'analyse de présence et d'ambiance sonore s'exécute exclusivement en mémoire vive locale sur le poste du candidat.",
  },
  {
    icon: <ShieldCheck size={18} className="text-primary" />,
    title: "Preuves scellées & arbitrage humain",
    description:
      "Chaque remise de copie produit un récépissé horodaté scellé par empreinte cryptographique et signature Ed25519, vérifiable hors-ligne par le jury d'examen. L'IA n'exclut jamais sans arbitrage.",
  },
];

const COMPARISON_ROWS = [
  {
    feature: "Fonctionne sans serveur tiers (100 % autonome)",
    agora: "Oui",
    seb: "Oui",
    cloud: "Non",
  },
  {
    feature: "Verrouillage Kiosk OS (écrans, presse-papier, processus)",
    agora: "Natif Rust",
    seb: "Natif OS",
    cloud: "Extension web",
  },
  {
    feature: "Contrôle présence & regard 100 % local (zéro flux vidéo cloud)",
    agora: "Oui (WASM local)",
    seb: "Non",
    cloud: "Non (Cloud)",
  },
  {
    feature: "Tampon hors-ligne chiffré AES-256-GCM en cas de coupure Wi-Fi",
    agora: "Intégré",
    seb: "Non",
    cloud: "Limité",
  },
  {
    feature: "Accessibilité WCAG AAA (Clair, Contraste AAA, Tiers-Temps)",
    agora: "Intégré",
    seb: "Partiel",
    cloud: "Partiel",
  },
  {
    feature: "Coût de licence & hébergement",
    agora: "Gratuit (Open Source)",
    seb: "Gratuit",
    cloud: "Par candidat",
  },
];

export const ArchitectureSection: React.FC = () => {
  return (
    <section className="border-b border-border bg-background">
      <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:px-8 lg:py-24 space-y-20">
        {/* 3 Piliers */}
        <div className="space-y-10">
          <div className="max-w-2xl space-y-2">
            <p className="font-mono text-xs uppercase tracking-wider text-primary">
              Architecture Souveraine
            </p>
            <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              La rigueur d'un navigateur Kiosk, la simplicité d'un binaire autonome.
            </h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Conçu pour les universités, écoles d'ingénieurs et centres d'examen qui refusent de
              confier les données biométriques de leurs étudiants à des plateformes externes.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border bg-border md:grid-cols-3">
            {PILLARS.map((pillar) => (
              <div key={pillar.title} className="bg-card p-6 sm:p-8 space-y-3">
                <div className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border bg-background">
                  {pillar.icon}
                </div>
                <h3 className="text-base font-medium text-foreground">{pillar.title}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {pillar.description}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Tableau comparatif factuel */}
        <div className="space-y-6">
          <div className="max-w-2xl space-y-2">
            <h3 className="text-xl font-semibold tracking-tight text-foreground">
              Comparaison technique factuelle
            </h3>
            <p className="text-sm text-muted-foreground">
              Positionnement clair face à Safe Exam Browser (SEB) et aux solutions de télésurveillance cloud.
            </p>
          </div>

          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs font-mono uppercase text-muted-foreground">
                  <th className="px-5 py-3.5 font-medium">Capacité</th>
                  <th className="px-5 py-3.5 font-semibold text-primary">AgoraExam</th>
                  <th className="px-5 py-3.5 font-medium">Safe Exam Browser</th>
                  <th className="px-5 py-3.5 font-medium">Proctoring Cloud</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {COMPARISON_ROWS.map((row) => (
                  <tr key={row.feature} className="hover:bg-muted/30 transition-colors">
                    <td className="px-5 py-3.5 text-foreground font-medium">{row.feature}</td>
                    <td className="px-5 py-3.5 font-mono text-xs text-primary">
                      <span className="inline-flex items-center gap-1.5">
                        <Check size={13} />
                        {row.agora}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-muted-foreground">
                      {row.seb === "Non" ? (
                        <span className="inline-flex items-center gap-1">
                          <Minus size={12} /> Non
                        </span>
                      ) : (
                        row.seb
                      )}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-muted-foreground">
                      {row.cloud}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
};
