export type Locale = "fr" | "en";

export interface PortalTranslations {
  nav: {
    home: string;
    download: string;
    verify: string;
    docs: string;
    student: string;
    testGate: string;
    testGateMobile: string;
  };
  hero: {
    badge: string;
    title: string;
    subtitle: string;
    testCta: string;
    verifyLink: string;
    metrics: [
      { value: string; label: string },
      { value: string; label: string },
      { value: string; label: string },
      { value: string; label: string },
    ];
  };
  footer: {
    tagline: string;
  };
}

export const TRANSLATIONS: Record<Locale, PortalTranslations> = {
  fr: {
    nav: {
      home: "Aperçu",
      download: "Télécharger",
      verify: "Vérifier un reçu",
      docs: "Intégration",
      student: "Guide candidat",
      testGate: "Tester le sas",
      testGateMobile: "Tester le sas d'examen",
    },
    hero: {
      badge: "Navigateur d'examen autonome • Open Source • Multi-LMS",
      title: "Le navigateur d'examen souverain, sans aucun serveur distant.",
      subtitle:
        "AgoraExam verrouille le poste candidat en mode Kiosk natif, se connecte directement à votre plateforme d'examen (Moodle, Canvas, Brightspace, Blackboard) et exécute les contrôles d'intégrité intégralement en local — zéro cloud, zéro abonnement, conformité Loi 25 & RGPD.",
      testCta: "Tester le sas en direct",
      verifyLink: "Vérifier un reçu d'examen",
      metrics: [
        { value: "0", label: "Serveur distant requis" },
        { value: "100%", label: "Exécution locale sur le poste" },
        { value: "3 OS", label: "Windows, macOS & Linux" },
        { value: "Ed25519", label: "Reçus scellés hors-ligne" },
      ],
    },
    footer: {
      tagline: "Navigateur d'examen autonome sans serveur distant • Open Source MIT",
    },
  },
  en: {
    nav: {
      home: "Overview",
      download: "Download",
      verify: "Verify Receipt",
      docs: "LMS Setup",
      student: "Candidate Guide",
      testGate: "Try Pre-Flight",
      testGateMobile: "Try Exam Pre-Flight",
    },
    hero: {
      badge: "Standalone Exam Browser • Open Source • Multi-LMS",
      title: "The sovereign exam browser with zero remote server.",
      subtitle:
        "AgoraExam locks down the candidate workstation in native Kiosk mode, connects directly to your LMS (Moodle, Canvas, Brightspace, Blackboard), and runs all integrity checks locally — zero cloud, zero subscription, privacy by design.",
      testCta: "Try Pre-Flight Live",
      verifyLink: "Verify an exam receipt",
      metrics: [
        { value: "0", label: "Remote servers required" },
        { value: "100%", label: "Local on-device execution" },
        { value: "3 OS", label: "Windows, macOS & Linux" },
        { value: "Ed25519", label: "Offline sealed receipts" },
      ],
    },
    footer: {
      tagline: "Standalone exam browser with zero remote server • Open Source MIT",
    },
  },
};
