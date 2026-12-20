import { useState, useEffect, useRef, useCallback } from "react";
import {
  Monitor,
  Camera,
  AlertTriangle,
  Lock,
  ArrowRight,
  RefreshCw,
  VideoOff,
  Check,
  Eye,
  BookOpen,
  CheckCircle2,
  ShieldCheck,
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { AgoraExamLogo } from "./Logos";
import { PolicyCombobox } from "./Combobox";
import { ProcessAuditResult, ProcessAuditResultSchema } from "../types/exam";
import { inspectWebcamIntegrity } from "../domain/webcamGuard";
import { isValidAccessCodeHash, verifyExamAccessCode } from "../domain/accessCode";
import { checkExamTimeWindow } from "../domain/examSchedule";
import { applyInstitutionAccent } from "../domain/themeBranding";

export interface LoadedExamConfig {
  institution?: string;
  institutionAccentHex?: string;
  lmsType?: string;
  examCode?: string;
  examTitle?: string;
  moodleUrl?: string;
  durationMinutes?: number;
  allowCalculator?: boolean;
  allowPaperScratchpad?: boolean;
}

interface HardwareStatus {
  singleMonitor: boolean;
  monitorCount: number;
  monitorMessage: string;
  cameraReady: boolean;
  micReady: boolean;
}

interface PreFlightCheckProps {
  onExamReady: () => void;
  mediaStream: MediaStream | null;
  onStreamReady: (stream: MediaStream) => void;
  onOpenDocs?: () => void;
  policy?: "hybrid" | "audit" | "strict";
  onPolicyChange?: (policy: "hybrid" | "audit" | "strict") => void;
  onConfigLoaded?: (config: LoadedExamConfig) => void;
}

export function PreFlightCheck({
  onExamReady,
  mediaStream,
  onStreamReady,
  onOpenDocs,
  policy = "hybrid",
  onPolicyChange,
  onConfigLoaded,
}: PreFlightCheckProps) {
  const [hardware, setHardware] = useState<HardwareStatus>({
    singleMonitor: true,
    monitorCount: 1,
    monitorMessage: "Vérification de l'affichage...",
    cameraReady: false,
    micReady: false,
  });

  const [isChecking, setIsChecking] = useState<boolean>(true);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [agreed, setAgreed] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<"check" | "privacy">("check");
  const [isSimulatedStream, setIsSimulatedStream] = useState<boolean>(false);
  const [isClosingApps, setIsClosingApps] = useState<boolean>(false);
  const [requiredAccessHash, setRequiredAccessHash] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get("access_hash");
    return isValidAccessCodeHash(fromUrl) ? fromUrl : null;
  });
  const [loadedConfigTitle, setLoadedConfigTitle] = useState<string | null>(null);
  const [accessCodeInput, setAccessCodeInput] = useState<string>("");
  const [accessUnlocked, setAccessUnlocked] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    const params = new URLSearchParams(window.location.search);
    return !isValidAccessCodeHash(params.get("access_hash"));
  });
  const [accessError, setAccessError] = useState<string | null>(null);
  const [accessAttempts, setAccessAttempts] = useState<number>(0);
  const [accessLockoutUntil, setAccessLockoutUntil] = useState<number>(0);
  const [isVerifyingCode, setIsVerifyingCode] = useState<boolean>(false);
  const [timeWindowBlockedReason, setTimeWindowBlockedReason] = useState<string | null>(null);
  const configFileInputRef = useRef<HTMLInputElement | null>(null);
  const [processAudit, setProcessAudit] = useState<ProcessAuditResult>({
    is_clean: true,
    detected_apps: [],
    vm_suspected: false,
    message: "Audit des applications en cours...",
  });

  const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const currentStreamRef = useRef<MediaStream | null>(mediaStream);

  // Générateur d'un flux vidéo synthétique (Mode Démo / Simulateur sans webcam)
  const createSimulatedFaceStream = (): MediaStream => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    const ctx = canvas.getContext("2d");

    let frame = 0;
    let animId: number;

    const render = () => {
      if (!ctx) return;
      frame++;

      // Arrière-plan d'examen sobre
      ctx.fillStyle = "#09090b";
      ctx.fillRect(0, 0, 640, 480);

      // Grille de repères optiques 40px
      ctx.strokeStyle = "#18181b";
      ctx.lineWidth = 1;
      for (let x = 0; x < 640; x += 40) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, 480);
        ctx.stroke();
      }
      for (let y = 0; y < 480; y += 40) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(640, y);
        ctx.stroke();
      }

      // Mouvement naturel subtil (respiration et clignement)
      const breathe = Math.sin(frame * 0.04) * 3;
      const isBlinking = frame % 100 < 5;

      // Épaules
      ctx.fillStyle = "#27272a";
      ctx.beginPath();
      ctx.ellipse(320, 450 + breathe, 150, 80, 0, 0, Math.PI * 2);
      ctx.fill();

      // Cou
      ctx.fillStyle = "#d4d4d8";
      ctx.fillRect(295, 270 + breathe, 50, 70);

      // Tête
      ctx.fillStyle = "#e4e4e7";
      ctx.beginPath();
      ctx.ellipse(320, 220 + breathe, 80, 100, 0, 0, Math.PI * 2);
      ctx.fill();

      // Cheveux
      ctx.fillStyle = "#18181b";
      ctx.beginPath();
      ctx.ellipse(320, 155 + breathe, 82, 45, 0, Math.PI, Math.PI * 2);
      ctx.fill();

      // Yeux
      ctx.fillStyle = "#18181b";
      if (isBlinking) {
        ctx.fillRect(285, 210 + breathe, 25, 2);
        ctx.fillRect(330, 210 + breathe, 25, 2);
      } else {
        ctx.beginPath();
        ctx.ellipse(298, 210 + breathe, 8, 5, 0, 0, Math.PI * 2);
        ctx.ellipse(342, 210 + breathe, 8, 5, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Nez discret
      ctx.strokeStyle = "#a1a1aa";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(320, 220 + breathe);
      ctx.lineTo(316, 238 + breathe);
      ctx.lineTo(324, 238 + breathe);
      ctx.stroke();

      // Bouche
      ctx.strokeStyle = "#71717a";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(320, 260 + breathe, 16, 0.1 * Math.PI, 0.9 * Math.PI);
      ctx.stroke();

      // Badge incrusté en bas à gauche
      ctx.fillStyle = "rgba(16, 185, 129, 0.15)";
      ctx.strokeStyle = "rgba(16, 185, 129, 0.4)";
      ctx.lineWidth = 1;
      ctx.fillRect(16, 16, 260, 28);
      ctx.strokeRect(16, 16, 260, 28);

      ctx.fillStyle = "#10b981";
      ctx.font = "bold 11px monospace";
      ctx.fillText("● FLUX SIMULÉ (MODE DÉMO WEB)", 26, 34);

      animId = requestAnimationFrame(render);
    };

    render();

    const stream: MediaStream = canvas.captureStream(30);
    const track = stream.getVideoTracks()[0];
    if (track) {
      const origStop = track.stop.bind(track);
      track.stop = () => {
        cancelAnimationFrame(animId);
        origStop();
      };
    }

    return stream;
  };

  const startSimulationStream = () => {
    // La simulation est strictement interdite dans l'application native d'examen
    if (isTauri) return;

    try {
      const simStream = createSimulatedFaceStream();
      currentStreamRef.current = simStream;
      setIsSimulatedStream(true);
      setCameraError(null);
      onStreamReady(simStream);
      setHardware((prev) => ({
        ...prev,
        cameraReady: true,
        micReady: true,
      }));
      setIsChecking(false);

      if (localVideoRef.current) {
        localVideoRef.current.srcObject = simStream;
        localVideoRef.current.play().catch(() => {});
      }
    } catch (e: unknown) {
      setCameraError(e instanceof Error ? e.message : "Impossible d'activer la simulation.");
    }
  };

  // 1. Synchronisation instantanée du flux vidéo dès le montage du composant DOM
  const handleVideoRef = useCallback((el: HTMLVideoElement | null) => {
    localVideoRef.current = el;
    const stream = currentStreamRef.current;
    if (el && stream && el.srcObject !== stream) {
      el.srcObject = stream;
      el.play().catch((err) => console.log("Lecture vidéo au montage DOM :", err));
    }
  }, []);

  useEffect(() => {
    currentStreamRef.current = mediaStream;
    if (localVideoRef.current && mediaStream && localVideoRef.current.srcObject !== mediaStream) {
      localVideoRef.current.srcObject = mediaStream;
      localVideoRef.current
        .play()
        .catch((err) => console.log("Lecture vidéo différée :", err));
    }
  }, [mediaStream]);

  // 2. Diagnostic complet Caméra, Micro et Affichage
  const requestCameraPermission = async () => {
    setIsChecking(true);
    setCameraError(null);

    // Vérification du contexte sécurisé (HTTPS / localhost requis par WebRTC)
    if (typeof navigator === "undefined" || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        "Accès webcam indisponible : le navigateur exige une connexion HTTPS sécurisée ou localhost pour utiliser WebRTC."
      );
      setIsChecking(false);
      return;
    }

    let stream: MediaStream | null = mediaStream;
    let camOk = false;
    let micOk = false;

    // A. Caméra physique
    try {
      if (!stream || stream.getVideoTracks().length === 0 || !stream.active) {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 640 },
            height: { ideal: 480 },
            facingMode: "user",
          },
          audio: false,
        });
      }

      const webcamAudit = inspectWebcamIntegrity(stream);
      if (!webcamAudit.isPhysical) {
        stream.getTracks().forEach((t) => t.stop());
        camOk = false;
        setCameraError(
          `Caméra virtuelle détectée (${webcamAudit.deviceLabel}). Sélectionnez votre webcam physique réelle pour composer.`
        );
      } else {
        camOk = stream.getVideoTracks().length > 0 && stream.getVideoTracks()[0].readyState === "live";
        currentStreamRef.current = stream;
        setIsSimulatedStream(false);
        onStreamReady(stream);

        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
          await localVideoRef.current.play().catch(() => {});
        }
      }
    } catch (err: unknown) {
      const errName = err instanceof Error ? err.name : "";

      if (errName === "NotAllowedError" || errName === "PermissionDeniedError") {
        setCameraError(
          "L'accès à la caméra a été refusé. Veuillez autoriser la webcam en cliquant sur l'icône de cadenas ou de caméra dans la barre d'adresse de votre navigateur."
        );
      } else if (errName === "NotFoundError" || errName === "DevicesNotFoundError") {
        setCameraError(
          "Aucune caméra physique n'a été détectée. Vous pouvez utiliser le Mode Démo simulé pour tester la surveillance sans webcam."
        );
      } else if (errName === "NotReadableError" || errName === "TrackStartError") {
        setCameraError(
          "Votre caméra est actuellement verrouillée par un autre logiciel (Zoom, Teams, Discord). Fermez-le ou activez le flux de simulation démo."
        );
      } else {
        const errMsg = err instanceof Error ? err.message : "Impossible d'accéder à la caméra.";
        setCameraError(`Erreur d'accès à la caméra : ${errMsg}`);
      }
    }

    // B. Détection discrète des périphériques audio (sans déclencher de second prompt intempestif)
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
        const devices = await navigator.mediaDevices.enumerateDevices();
        micOk = devices.some((d) => d.kind === "audioinput");
      }
    } catch {
      micOk = true;
    }

    // C. Diagnostic universel d'écran unique / multi-écrans (Tauri Natif + Navigateur Web)
    const monitorStatus = await detectMonitors();

    setHardware({
      singleMonitor: monitorStatus.singleMonitor,
      monitorCount: monitorStatus.monitorCount,
      monitorMessage: monitorStatus.monitorMessage,
      cameraReady: camOk,
      micReady: micOk,
    });

    setIsChecking(false);
  };

  // Détecteur universel d'écran unique / multi-écrans & câble HDMI
  const detectMonitors = async (): Promise<{
    singleMonitor: boolean;
    monitorCount: number;
    monitorMessage: string;
  }> => {
    // 1. Détection sous application native Tauri (via Rust backend)
    if (isTauri) {
      try {
        const result = await invoke<{
          is_valid: boolean;
          monitor_count: number;
          message: string;
        }>("verifier_materiel");

        return {
          singleMonitor: result.is_valid,
          monitorCount: result.monitor_count,
          monitorMessage: result.message,
        };
      } catch (err) {
        console.warn("Erreur invoke verifier_materiel :", err);
      }
    }

    // 2. Détection sous Navigateur Web (Chrome, Edge, Safari, Firefox, Vercel)
    if (typeof window !== "undefined") {
      let isExtended = false;
      let detailedCount = 1;

      // Propriété standard W3C Screen Details (Chromium 100+)
      if ("screen" in window && "isExtended" in window.screen) {
        isExtended = Boolean(window.screen.isExtended);
      }

      // API W3C Window Management si supportée
      if (typeof window.getScreenDetails === "function") {
        try {
          const details = await window.getScreenDetails();
          if (details && Array.isArray(details.screens)) {
            detailedCount = details.screens.length;
          }
        } catch {
          // Fallback sur isExtended
        }
      }

      // Heuristiques de positionnement sur écran déporté / bureau étendu
      const screenObj = window.screen;
      const hasSecondaryOffset =
        window.screenLeft > screenObj.width ||
        window.screenTop > screenObj.height ||
        window.screenLeft < 0 ||
        window.screenTop < 0 ||
        Boolean(screenObj && ((screenObj.availLeft ?? 0) > 0 || (screenObj.availTop ?? 0) > 0));

      // Détection de résolution étendue anormale (double écran étendu en un seul bureau virtuel)
      const isDualGeometry =
        screenObj.availWidth >= 3440 ||
        (screenObj.availWidth > 2000 && screenObj.availWidth > screenObj.availHeight * 2.3);

      if (isExtended || detailedCount > 1 || hasSecondaryOffset || isDualGeometry) {
        const finalCount = Math.max(detailedCount, isExtended ? 2 : 1, hasSecondaryOffset ? 2 : 1);
        return {
          singleMonitor: false,
          monitorCount: finalCount,
          monitorMessage: `${finalCount} écrans physiques détectés (Câble HDMI ou écran secondaire branché). Débranchez votre second écran pour continuer.`,
        };
      }
    }

    return {
      singleMonitor: true,
      monitorCount: 1,
      monitorMessage: "1 seul écran physique détecté (Conforme).",
    };
  };

  // Surveillance active en temps réel du câble HDMI et des écrans secondaires
  useEffect(() => {
    let isSubscribed = true;

    const refreshMonitors = async () => {
      if (!isSubscribed) return;
      const status = await detectMonitors();
      setHardware((prev) => {
        if (
          prev.singleMonitor !== status.singleMonitor ||
          prev.monitorCount !== status.monitorCount ||
          prev.monitorMessage !== status.monitorMessage
        ) {
          return {
            ...prev,
            singleMonitor: status.singleMonitor,
            monitorCount: status.monitorCount,
            monitorMessage: status.monitorMessage,
          };
        }
        return prev;
      });
    };

    // Watchdog toutes les 1.5 secondes
    const intervalId = setInterval(refreshMonitors, 1500);

    // Écoute des événements de redimensionnement d'écran et de changement de display
    const handleDisplayChange = () => {
      refreshMonitors();
    };

    window.addEventListener("resize", handleDisplayChange);
    if (typeof window !== "undefined" && "screen" in window && window.screen.addEventListener) {
      window.screen.addEventListener("change", handleDisplayChange);
    }

    return () => {
      isSubscribed = false;
      clearInterval(intervalId);
      window.removeEventListener("resize", handleDisplayChange);
      if (typeof window !== "undefined" && "screen" in window && window.screen.removeEventListener) {
        window.screen.removeEventListener("change", handleDisplayChange);
      }
    };
  }, []);

  useEffect(() => {
    requestCameraPermission();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Audit des processus système (anti-prise en main à distance, capture d'écran et VM)
  useEffect(() => {
    let mounted = true;
    const runProcessAudit = async () => {
      if (!isTauri) {
        if (mounted) {
          setProcessAudit({
            is_clean: true,
            detected_apps: [],
            vm_suspected: false,
            message: "Audit logiciel complet actif dans l'application de bureau.",
          });
        }
        return;
      }
      try {
        const raw = await invoke<unknown>("verifier_processus_interdits");
        const parsed = ProcessAuditResultSchema.safeParse(raw);
        if (mounted && parsed.success) {
          setProcessAudit(parsed.data);
        }
      } catch {
        // Ne pas bloquer en cas d'erreur transitoire de lecture OS
      }
    };

    void runProcessAudit();
    const id = setInterval(runProcessAudit, 4000);
    return () => {
      mounted = false;
      clearInterval(id);
    };
  }, [isTauri]);

  // L'examen exige obligatoirement 1 seul écran, une webcam réelle certifiée, un environnement logiciel conforme, la fenêtre horaire valide et le code d'accès admin si configuré
  const allChecksPass =
    hardware.singleMonitor &&
    hardware.cameraReady &&
    !isSimulatedStream &&
    (!isTauri || processAudit.is_clean) &&
    !timeWindowBlockedReason &&
    accessUnlocked;

  const applyRawConfigText = useCallback(
    async (text: string, fallbackName: string) => {
      try {
        if (text.startsWith("agoraexam://")) {
          const parsedUrl = new URL(text.replace("agoraexam://", "https://"));
          const directUrl = parsedUrl.searchParams.get("url");
          const host = parsedUrl.searchParams.get("host");
          const quizId = parsedUrl.searchParams.get("quizid");
          const accessHash = parsedUrl.searchParams.get("access_hash");
          const urlPolicy = parsedUrl.searchParams.get("policy") as "hybrid" | "audit" | "strict" | null;

          if (urlPolicy && onPolicyChange) onPolicyChange(urlPolicy);
          if (directUrl && directUrl.startsWith("https://")) {
            const safeDirect = new URL(directUrl);
            onConfigLoaded?.({
              moodleUrl: directUrl,
              examTitle: `Épreuve LMS (${safeDirect.hostname})`,
            });
            setLoadedConfigTitle(safeDirect.hostname);
          } else if (host) {
            onConfigLoaded?.({
              moodleUrl: `https://${host}${quizId ? `/mod/quiz/view.php?id=${quizId}` : ""}`,
              examTitle: `Épreuve Moodle #${quizId || ""}`.trim(),
            });
            setLoadedConfigTitle(`Moodle : ${host}`);
          }
          if (isValidAccessCodeHash(accessHash)) {
            setRequiredAccessHash(accessHash);
            setAccessUnlocked(false);
          }
          return;
        }

        const parsed = JSON.parse(text) as {
          payload?: {
            institution?: string;
            institution_accent_hex?: string | null;
            lms_type?: string | null;
            exam_title?: string;
            exam_code?: string;
            allowed_moodle_url?: string;
            duration_minutes?: number;
            allow_calculator?: boolean;
            allow_paper_scratchpad?: boolean;
            policy?: "hybrid" | "audit" | "strict";
            access_code_hash?: string | null;
            valid_from_iso?: string | null;
            valid_until_iso?: string | null;
          };
        };
        if (!parsed.payload) {
          setAccessError("Fichier .agoraexam invalide.");
          return;
        }

        const windowCheck = checkExamTimeWindow(
          parsed.payload.valid_from_iso,
          parsed.payload.valid_until_iso
        );
        if (!windowCheck.allowed) {
          setTimeWindowBlockedReason(windowCheck.reason || "Hors fenêtre horaire autorisée.");
        } else {
          setTimeWindowBlockedReason(null);
        }

        if (isTauri) {
          await invoke("charger_config_signee", { signedConfig: parsed });
        }

        if (parsed.payload.policy && onPolicyChange) {
          onPolicyChange(parsed.payload.policy);
        }

        if (parsed.payload.institution_accent_hex) {
          applyInstitutionAccent(parsed.payload.institution_accent_hex);
        }

        onConfigLoaded?.({
          institution: parsed.payload.institution,
          institutionAccentHex: parsed.payload.institution_accent_hex || undefined,
          lmsType: parsed.payload.lms_type || undefined,
          examCode: parsed.payload.exam_code,
          examTitle: parsed.payload.exam_title,
          moodleUrl: parsed.payload.allowed_moodle_url,
          durationMinutes: parsed.payload.duration_minutes,
          allowCalculator: parsed.payload.allow_calculator,
          allowPaperScratchpad: parsed.payload.allow_paper_scratchpad,
        });

        setLoadedConfigTitle(
          parsed.payload.exam_title || parsed.payload.exam_code || fallbackName
        );

        if (isValidAccessCodeHash(parsed.payload.access_code_hash)) {
          setRequiredAccessHash(parsed.payload.access_code_hash);
          setAccessUnlocked(false);
          setAccessCodeInput("");
          setAccessError(null);
        } else {
          setRequiredAccessHash(null);
          setAccessUnlocked(true);
          setAccessError(null);
        }
      } catch {
        setAccessError(
          "Impossible de charger ce fichier .agoraexam (signature, fenêtre horaire ou format invalide)."
        );
      }
    },
    [isTauri, onConfigLoaded, onPolicyChange]
  );

  // Chargement automatique au boot si lancé par double-clic .agoraexam ou lien agoraexam://
  useEffect(() => {
    if (!isTauri) return;
    let active = true;
    void invoke<string | null>("recuperer_lancement_initial")
      .then((raw) => {
        if (active && raw) {
          void applyRawConfigText(raw, "Configuration d'épreuve");
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isTauri, applyRawConfigText]);

  const handleLoadConfigFile = async (file: File) => {
    const text = await file.text();
    await applyRawConfigText(text, file.name);
  };

  const handleVerifyAccessCode = async () => {
    if (!requiredAccessHash || isVerifyingCode) return;
    const now = Date.now();
    if (now < accessLockoutUntil) {
      const secs = Math.ceil((accessLockoutUntil - now) / 1000);
      setAccessError(`Trop de tentatives. Patientez ${secs}s avant de réessayer.`);
      return;
    }

    setIsVerifyingCode(true);
    setAccessError(null);
    try {
      let ok = false;
      if (isTauri) {
        ok = await invoke<boolean>("verifier_code_acces_examen", {
          code: accessCodeInput,
          expectedHash: requiredAccessHash,
        });
      } else {
        ok = await verifyExamAccessCode(accessCodeInput, requiredAccessHash);
      }

      if (ok) {
        setAccessUnlocked(true);
        setAccessAttempts(0);
        setAccessError(null);
      } else {
        const nextAttempts = accessAttempts + 1;
        setAccessAttempts(nextAttempts);
        if (nextAttempts >= 3) {
          setAccessLockoutUntil(Date.now() + 30000);
          setAccessAttempts(0);
          setAccessError("3 codes incorrects. Saisie verrouillée pendant 30 secondes.");
        } else {
          setAccessError(
            `Code d'accès incorrect (${3 - nextAttempts} essai(s) restant(s)).`
          );
        }
      }
    } catch {
      setAccessError("Vérification temporairement verrouillée après trop d'essais.");
    } finally {
      setIsVerifyingCode(false);
    }
  };

  const handleStartExam = async () => {
    if (!allChecksPass || !agreed) return;

    if (typeof document !== "undefined" && !document.fullscreenElement) {
      try {
        await document.documentElement.requestFullscreen();
      } catch (err) {
        console.warn("Plein écran HTML5 indisponible :", err);
      }
    }

    try {
      await invoke("verrouiller_examen");
    } catch (e) {
      console.warn("Verrouillage Kiosk natif ignoré en aperçu web :", e);
    }

    onExamReady();
  };

  return (
    <div className="flex min-h-screen w-full max-w-full items-center justify-center bg-background p-3 sm:p-6 text-foreground font-sans antialiased overflow-x-hidden">
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-border bg-card shadow-lg">
        <div aria-hidden="true" className="h-[3px] w-full bg-primary" />
        <div className="p-4 sm:p-8">
        {/* En-tête Institutionnel UQO × AgoraExam */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-border pb-5 gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-xl bg-background border border-border shrink-0">
              <AgoraExamLogo size={28} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-bold tracking-tight text-zinc-100">
                  AgoraExam
                </h1>
                <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-mono font-semibold text-emerald-400 border border-emerald-500/20 whitespace-nowrap">
                  Pre-Flight Check
                </span>
              </div>
              <p className="text-xs sm:text-sm text-zinc-400 mt-0.5 line-clamp-1 sm:line-clamp-none">
                Vérification du poste d'examen et conformité réglementaire
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2 w-full sm:w-auto pt-2 sm:pt-0 border-t border-zinc-800/60 sm:border-t-0">
            {onOpenDocs && (
              <button
                onClick={onOpenDocs}
                className="flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-2 text-xs sm:text-sm font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors"
                title="Consulter la documentation"
              >
                <BookOpen size={14} className="text-emerald-400" />
                <span>Docs</span>
              </button>
            )}

            <div className="flex rounded-xl bg-zinc-950/80 p-1 border border-zinc-800">
              <button
                onClick={() => setActiveTab("check")}
                className={`rounded-lg px-3 py-1.5 text-xs sm:text-sm font-semibold transition-all ${
                  activeTab === "check"
                    ? "bg-zinc-800 text-zinc-100 shadow-sm"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Diagnostic
              </button>
              <button
                onClick={() => setActiveTab("privacy")}
                className={`rounded-lg px-3 py-1.5 text-xs sm:text-sm font-semibold transition-all ${
                  activeTab === "privacy"
                    ? "bg-zinc-800 text-zinc-100 shadow-sm"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Confidentialité
              </button>
            </div>

            <button
              onClick={requestCameraPermission}
              disabled={isChecking}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700 transition-colors disabled:opacity-40"
              title="Relancer le diagnostic"
            >
              <RefreshCw size={14} className={isChecking ? "animate-spin" : ""} />
            </button>
          </div>
        </div>

        {activeTab === "privacy" ? (
          /* Onglet 2 : Charte Éthique & RGPD (Zéro Buzzword IA) */
          <div className="py-6 space-y-4">
            <div className="p-5 rounded-2xl border border-zinc-800 bg-zinc-950/70 space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-bold text-emerald-400">
                <Eye size={16} />
                <span>Traitement Biométrique 100% Embarqué (Edge Computing)</span>
              </div>
              <p className="text-sm text-zinc-300 leading-relaxed">
                Contrairement aux plateformes de télésurveillance commerciales, AgoraExam n'envoie
                aucun flux vidéo continu vers des serveurs distants. L'analyse des repères faciaux est exécutée
                exclusivement dans la mémoire vive locale de votre machine via WebAssembly.
              </p>
            </div>

            <div className="p-5 rounded-2xl border border-zinc-800 bg-zinc-950/70 space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-bold text-blue-400">
                <Lock size={16} />
                <span>Preuves Scellées Uniquement sur Infraction Avérée</span>
              </div>
              <p className="text-sm text-zinc-300 leading-relaxed">
                Seules les absences prolongées ininterrompues (plus de 4 secondes complètes) ou la présence
                confirmée d'une tierce personne enregistrent un cliché horodaté pour le jury d'examen.
              </p>
            </div>

            <button
              onClick={() => setActiveTab("check")}
              className="w-full py-2.5 text-sm font-semibold text-emerald-400 hover:underline text-center block"
            >
              ← Revenir au diagnostic du poste
            </button>
          </div>
        ) : (
          /* Onglet 1 : Diagnostic Matériel */
          <div className="py-6 space-y-5">
            {/* Avertissement Mode Navigateur Web vs Application Desktop */}
            {!isTauri ? (
              <div className="p-4 rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-200 text-xs sm:text-sm space-y-1.5">
                <div className="flex items-center gap-2 font-bold text-amber-300">
                  <AlertTriangle size={16} />
                  <span>Aperçu dans Navigateur Web</span>
                </div>
                <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
                  Vous visualisez l'interface dans un navigateur ordinaire. Pour composer en conditions officielles (plein écran verrouillé et protection du poste), ouvrez l'application installée AgoraExam.
                </p>
              </div>
            ) : (
              <div className="p-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-200 text-xs sm:text-sm flex items-center gap-3">
                <CheckCircle2 size={18} className="text-emerald-400 flex-shrink-0" />
                <span className="text-zinc-200">
                  <strong className="text-emerald-400">Application native Tauri v2 active :</strong> Le confinement Kiosk matériel et l'interception exclusive du clavier sont armés.
                </span>
              </div>
            )}

            {/* Message d'Erreur Caméra Actionnable */}
            {cameraError && (
              <div className="p-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-300 text-xs sm:text-sm space-y-3">
                <div className="flex items-center gap-2 font-bold text-rose-400">
                  <AlertTriangle size={16} />
                  <span>Caméra non disponible</span>
                </div>
                <p className="leading-relaxed text-zinc-300">{cameraError}</p>
                <div className="pt-1 flex flex-wrap items-center gap-2.5">
                  <button
                    onClick={requestCameraPermission}
                    className="min-h-[40px] rounded-xl bg-rose-500 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-rose-600 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
                  >
                    Réessayer la détection
                  </button>
                  {!isTauri && (
                    <button
                      onClick={startSimulationStream}
                      className="min-h-[40px] rounded-xl border border-zinc-700 bg-zinc-800 px-4 py-2 text-xs sm:text-sm font-semibold text-emerald-400 hover:bg-zinc-700 hover:text-emerald-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                    >
                      Activer le Mode Démo (Simulation Visage)
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Cartes des contrôles matériels */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Carte 1 : Écran Unique */}
              <div
                className={`rounded-2xl border p-5 transition-colors ${
                  hardware.singleMonitor
                    ? "border-zinc-800 bg-zinc-950/60"
                    : "border-rose-500/40 bg-rose-500/10"
                }`}
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div
                      className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                        hardware.singleMonitor
                          ? "bg-zinc-800 text-zinc-100"
                          : "bg-rose-500/20 text-rose-400"
                      }`}
                    >
                      <Monitor size={18} />
                    </div>
                    <div>
                      <span className="text-sm font-bold block text-zinc-100">
                        Écran Physique
                      </span>
                      <span
                        className={`text-xs font-mono ${
                          hardware.singleMonitor ? "text-zinc-400" : "text-rose-400 font-semibold"
                        }`}
                      >
                        {hardware.singleMonitor
                          ? "1 écran physique détecté"
                          : `${hardware.monitorCount} écrans détectés (Câble HDMI actif)`}
                      </span>
                    </div>
                  </div>
                  {hardware.singleMonitor ? (
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                      <Check size={14} />
                    </span>
                  ) : (
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-rose-500/20 text-rose-400">
                      <AlertTriangle size={14} />
                    </span>
                  )}
                </div>
                <p className="mt-3 text-xs sm:text-sm leading-relaxed text-zinc-300">
                  {hardware.singleMonitor
                    ? "Configuration validée (aucun moniteur externe HDMI/DP)."
                    : "Infraction matérielle : Débranchez immédiatement votre câble HDMI ou moniteur secondaire pour débloquer le démarrage."}
                </p>
              </div>

              {/* Carte 2 : Webcam & Vision Locale */}
              <div
                className={`rounded-2xl border p-5 transition-colors ${
                  hardware.cameraReady
                    ? "border-zinc-800 bg-zinc-950/60"
                    : "border-amber-500/40 bg-amber-500/10"
                }`}
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div
                      className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                        hardware.cameraReady
                          ? "bg-zinc-800 text-zinc-100"
                          : "bg-amber-500/20 text-amber-400"
                      }`}
                    >
                      <Camera size={18} />
                    </div>
                    <div>
                      <span className="text-sm font-bold block text-zinc-100">
                        Capteur Webcam
                      </span>
                      <span className="text-xs text-zinc-400 font-mono">
                        {hardware.cameraReady ? "Opérationnel" : "En attente"}
                      </span>
                    </div>
                  </div>
                  {hardware.cameraReady ? (
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                      <Check size={14} />
                    </span>
                  ) : (
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-amber-500/20 text-amber-400">
                      <AlertTriangle size={14} />
                    </span>
                  )}
                </div>
                <p className="mt-3 text-xs sm:text-sm leading-relaxed text-zinc-300">
                  {hardware.cameraReady
                    ? isSimulatedStream
                      ? "Flux synthétique de démo actif (simulation sans webcam)."
                      : "Flux actif et prêt pour la vérification de présence."
                    : "Autorisation requise pour composer."}
                </p>
              </div>
            </div>

            {/* Carte 3 : Intégrité Logicielle (Anti-Remote Desktop / Capture / VM) */}
            <div
              className={`rounded-2xl border p-4 sm:p-5 transition-colors ${
                processAudit.is_clean
                  ? "border-zinc-800 bg-zinc-950/60"
                  : "border-rose-500/40 bg-rose-500/10"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-xl shrink-0 ${
                      processAudit.is_clean
                        ? "bg-zinc-800 text-zinc-100"
                        : "bg-rose-500/20 text-rose-400"
                    }`}
                  >
                    <ShieldCheck size={18} />
                  </div>
                  <div>
                    <span className="text-sm font-bold block text-zinc-100">
                      Environnement logiciel
                    </span>
                    <span className="text-xs text-zinc-400 font-mono">
                      {processAudit.is_clean
                        ? "Conforme (aucun outil interdit)"
                        : `${processAudit.detected_apps.length || 1} anomalie(s) détectée(s)`}
                    </span>
                  </div>
                </div>
                {processAudit.is_clean ? (
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
                    <Check size={14} />
                  </span>
                ) : (
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-rose-500/20 text-rose-400 shrink-0">
                    <AlertTriangle size={14} />
                  </span>
                )}
              </div>
              <p className="mt-2.5 text-xs sm:text-sm leading-relaxed text-zinc-300">
                {processAudit.message}
              </p>
              {isTauri && !processAudit.is_clean && processAudit.detected_apps.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isClosingApps}
                    onClick={async () => {
                      if (isClosingApps) return;
                      setIsClosingApps(true);
                      try {
                        await invoke<number>("fermer_processus_incompatibles");
                        const raw = await invoke<unknown>("verifier_processus_interdits");
                        const parsed = ProcessAuditResultSchema.safeParse(raw);
                        if (parsed.success) {
                          setProcessAudit(parsed.data);
                        }
                      } catch {
                        // L'étudiant peut fermer manuellement si l'OS refuse
                      } finally {
                        setIsClosingApps(false);
                      }
                    }}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-rose-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-600 disabled:opacity-50 transition-colors"
                  >
                    <RefreshCw size={13} className={isClosingApps ? "animate-spin" : ""} />
                    <span>
                      {isClosingApps
                        ? "Fermeture en cours..."
                        : "Fermer ces applications automatiquement"}
                    </span>
                  </button>
                </div>
              )}
            </div>

            {/* Carte 4 : Fichier .agoraexam & Verrou Code d'Accès Administrateur */}
            <div
              className={`rounded-2xl border p-4 sm:p-5 space-y-3 transition-colors ${
                accessUnlocked
                  ? "border-zinc-800 bg-zinc-950/60"
                  : "border-amber-500/40 bg-amber-500/10"
              }`}
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-xl shrink-0 ${
                      accessUnlocked
                        ? "bg-zinc-800 text-zinc-100"
                        : "bg-amber-500/20 text-amber-400"
                    }`}
                  >
                    <Lock size={18} />
                  </div>
                  <div>
                    <span className="text-sm font-bold block text-zinc-100">
                      {requiredAccessHash
                        ? "Code d'accès à l'épreuve requis"
                        : "Configuration d'épreuve (.agoraexam)"}
                    </span>
                    <span className="text-xs text-zinc-400 font-mono">
                      {loadedConfigTitle
                        ? loadedConfigTitle
                        : requiredAccessHash
                          ? accessUnlocked
                            ? "Accès autorisé"
                            : "Verrouillé par l'enseignant"
                          : "Aucun code exigé (ou charger un fichier .agoraexam)"}
                    </span>
                  </div>
                </div>

                <input
                  ref={configFileInputRef}
                  type="file"
                  accept=".agoraexam,.json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleLoadConfigFile(f);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  onClick={() => configFileInputRef.current?.click()}
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors"
                >
                  Charger .agoraexam
                </button>
              </div>

              {requiredAccessHash && !accessUnlocked && (
                <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                  <input
                    type="password"
                    value={accessCodeInput}
                    onChange={(e) => {
                      setAccessCodeInput(e.target.value);
                      setAccessError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void handleVerifyAccessCode();
                    }}
                    aria-label="Code d'accès à l'examen fourni par l'enseignant"
                    placeholder="Saisissez le code d'accès communiqué en salle"
                    className="flex-1 rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    type="button"
                    disabled={isVerifyingCode || !accessCodeInput.trim()}
                    onClick={() => void handleVerifyAccessCode()}
                    className="min-h-[42px] rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors"
                  >
                    {isVerifyingCode ? "Vérification..." : "Déverrouiller l'accès"}
                  </button>
                </div>
              )}

              {requiredAccessHash && accessUnlocked && (
                <p className="text-xs text-emerald-400 flex items-center gap-1.5">
                  <Check size={14} />
                  <span>Code d'accès validé. Vous pouvez démarrer l'épreuve.</span>
                </p>
              )}

              {timeWindowBlockedReason && (
                <p role="alert" className="text-xs text-amber-300 font-medium">
                  {timeWindowBlockedReason}
                </p>
              )}

              {accessError && (
                <p role="alert" className="text-xs text-rose-400">
                  {accessError}
                </p>
              )}
            </div>

            {/* Zone de Cadrage Vidéo & Viseur Optique */}
            <div className="rounded-2xl border border-zinc-800 bg-zinc-950/80 p-5 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-zinc-800 text-xs sm:text-sm">
                <span className="font-bold text-zinc-200 flex items-center gap-2">
                  <Camera size={16} className="text-emerald-400" />
                  Mire Optique de Cadrage Candidat
                </span>
                <span className="text-xs text-zinc-400 font-mono">
                  {hardware.cameraReady
                    ? isSimulatedStream
                      ? "Simulation • 30 FPS"
                      : "640x480 • 30 FPS"
                    : "Flux inactif"}
                </span>
              </div>

              <div className="flex flex-col sm:flex-row gap-4 sm:gap-5 items-center">
                {/* Cadre vidéo avec coins de visée esthétiques */}
                <div className="relative w-full max-w-[280px] sm:w-56 aspect-[4/3] sm:h-44 shrink-0 rounded-2xl overflow-hidden bg-black border border-zinc-800 flex items-center justify-center shadow-inner mx-auto sm:mx-0">
                  {isChecking && !hardware.cameraReady ? (
                    <div className="h-full w-full bg-zinc-900 animate-pulse flex flex-col items-center justify-center text-zinc-500 gap-2">
                      <RefreshCw size={22} className="animate-spin text-zinc-400" />
                      <span className="text-xs">Initialisation...</span>
                    </div>
                  ) : hardware.cameraReady ? (
                    <>
                      <video
                        ref={handleVideoRef}
                        autoPlay
                        playsInline
                        muted
                        className="h-full w-full object-cover -scale-x-100"
                      />
                      {/* Viseur optique de précision avec ligne de scan radar professionnelle */}
                      <div className="absolute inset-3 border border-emerald-500/30 rounded-lg pointer-events-none" />
                      <div className="absolute top-3 left-3 w-3 h-3 border-t-2 border-l-2 border-emerald-400 pointer-events-none" />
                      <div className="absolute top-3 right-3 w-3 h-3 border-t-2 border-r-2 border-emerald-400 pointer-events-none" />
                      <div className="absolute bottom-3 left-3 w-3 h-3 border-b-2 border-l-2 border-emerald-400 pointer-events-none" />
                      <div className="absolute bottom-3 right-3 w-3 h-3 border-b-2 border-r-2 border-emerald-400 pointer-events-none" />
                      <div className="absolute inset-x-3 h-0.5 bg-gradient-to-r from-transparent via-emerald-400/50 to-transparent animate-scan-sweep pointer-events-none" />
                      <div className="absolute bottom-2 inset-x-2 text-center pointer-events-none">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-950/85 px-2.5 py-0.5 text-[10px] font-mono text-emerald-400 border border-emerald-500/30 backdrop-blur shadow-sm">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                          <span>{isSimulatedStream ? "Position Valide (Simulateur Démo)" : "Position Valide • 100% Local"}</span>
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="flex flex-col items-center justify-center text-zinc-600 gap-2 p-4 text-center">
                      <VideoOff size={26} />
                      <span className="text-xs">Caméra non initialisée</span>
                      {!isTauri && (
                        <button
                          onClick={startSimulationStream}
                          className="mt-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1 text-[11px] font-semibold text-emerald-400 hover:bg-emerald-500/20 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                        >
                          Tester en mode simulateur
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex-1 text-xs sm:text-sm text-zinc-300 leading-relaxed space-y-3">
                  <p>
                    {hardware.cameraReady
                      ? "Votre visage est centré dans la mire. Conservez votre regard orienté vers l'écran durant toute la durée de la composition."
                      : "AgoraExam requiert impérativement l'accès à la webcam physique du poste pour certifier la présence continue du candidat."}
                  </p>
                  {!hardware.cameraReady && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        onClick={requestCameraPermission}
                        disabled={isChecking}
                        className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-zinc-100 px-4 py-2 text-xs sm:text-sm font-semibold text-zinc-950 hover:bg-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 disabled:opacity-40"
                      >
                        <Camera size={15} />
                        <span>{isChecking ? "Vérification..." : "Activer la Caméra"}</span>
                      </button>
                      {!isTauri && (
                        <button
                          onClick={startSimulationStream}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800/80 px-3.5 py-2 text-xs sm:text-sm font-semibold text-emerald-400 hover:bg-zinc-700 hover:text-emerald-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                        >
                          <span>Simuler sans webcam</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Politique d'Examen & Human-in-the-Loop */}
            <div className="p-4 sm:p-5 rounded-2xl bg-zinc-950/70 border border-zinc-800 text-xs sm:text-sm text-zinc-300 space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck size={16} className="text-emerald-400 shrink-0" />
                  <span className="font-semibold text-zinc-200">
                    Protocole de Surveillance
                  </span>
                </div>
                {onPolicyChange && (
                  <PolicyCombobox
                    value={policy}
                    onChange={onPolicyChange}
                    className="w-full sm:w-auto"
                  />
                )}
              </div>

              <div className="flex items-start gap-3">
                <Lock size={16} className="text-amber-400 flex-shrink-0 mt-0.5" />
                <p className="text-zinc-300 leading-relaxed text-xs">
                  {policy === "hybrid" ? (
                    <>
                      <strong>Garantie Éthique (AI Act &amp; RGPD) :</strong> En cas d'anomalies répétées (+3 avertissements), votre dossier d'épreuve est consigné avec preuve photographique et <strong>transmis à un surveillant humain</strong>. Vous continuez votre examen ; seul le surveillant habilité détient le pouvoir d'arbitrer.
                    </>
                  ) : policy === "audit" ? (
                    <>
                      <strong>Mode Pédagogique :</strong> Les anomalies sont consignées de manière transparente au dossier sans interruption de l'épreuve.
                    </>
                  ) : (
                    <>
                      <strong>Mode Strict :</strong> Au 3ème avertissement avéré, la tentative est clôturée automatiquement conformément au règlement du concours.
                    </>
                  )}
                </p>
              </div>

              <label className="flex items-start gap-3 pt-1 text-zinc-200 cursor-pointer select-none min-h-[44px]">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-emerald-500 focus:ring-emerald-500/20 shrink-0"
                />
                <span className="text-xs sm:text-sm font-medium">
                  J'accepte le protocole d'examen et le confinement en plein écran exclusif.
                </span>
              </label>
            </div>
          </div>
        )}

        {/* Bouton de Démarrage */}
        <div className="mt-6 flex flex-col sm:flex-row items-center justify-between border-t border-zinc-800 pt-5 gap-4">
          <div className="flex items-center gap-2 text-xs text-zinc-400 font-mono">
            <span className="flex h-2 w-2 rounded-full bg-emerald-400" />
            <span>Session d'Épreuve : #48291-SEC</span>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-3">
            {isSimulatedStream && (
              <span className="text-xs text-amber-400 font-medium bg-amber-500/10 border border-amber-500/30 px-3 py-1.5 rounded-xl">
                Webcam physique requise pour composer (mode démo actif)
              </span>
            )}
            <button
              onClick={handleStartExam}
              disabled={!allChecksPass || !agreed}
              className="w-full sm:w-auto min-h-[48px] flex items-center justify-center gap-2.5 rounded-xl bg-primary px-6 py-3 text-sm sm:text-base font-semibold text-primary-foreground hover:opacity-90 transition-all disabled:opacity-30 disabled:cursor-not-allowed active:scale-[0.98]"
            >
              <span>Démarrer l'Examen Sécurisé</span>
              <ArrowRight size={17} />
            </button>
          </div>
        </div>
        </div>
      </div>
    </div>
  );
}
