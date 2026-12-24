use crate::error::ProctorError;
use crate::models::{HardwareCheckResult, ProcessAuditResult};
use argon2::{
    password_hash::{rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use std::time::{Duration, Instant};
use sysinfo::{ProcessesToUpdate, System};
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::watch;

/// Liste des processus incompatibles avec un examen surveillé (contrôle à distance, capture, communication)
const FORBIDDEN_PROCESS_SIGNATURES: &[(&str, &str)] = &[
    ("anydesk", "AnyDesk (Contrôle à distance)"),
    ("teamviewer", "TeamViewer (Contrôle à distance)"),
    ("rustdesk", "RustDesk (Contrôle à distance)"),
    ("parsec", "Parsec (Partage d'écran)"),
    ("tvnserver", "TightVNC (Contrôle à distance)"),
    ("winvnc", "VNC Server (Contrôle à distance)"),
    ("obs64", "OBS Studio (Capture vidéo)"),
    ("obs32", "OBS Studio (Capture vidéo)"),
    ("discord", "Discord (Communication / Partage d'écran)"),
    ("telegram", "Telegram (Messagerie)"),
    ("whatsapp", "WhatsApp (Messagerie)"),
];

/// Signatures de processus invités d'hyperviseurs (Machine Virtuelle)
const VM_PROCESS_SIGNATURES: &[&str] = &[
    "vmtoolsd",
    "vmwaretray",
    "vboxservice",
    "vboxtray",
    "prl_tools",
    "qemu-ga",
];

/// Signatures d'écrans virtuels logiciels, dongles HDMI ou écrans sans fil (Issue #24)
const VIRTUAL_DISPLAY_SIGNATURES: &[(&str, &str)] = &[
    ("displaylink", "DisplayLink (Écran virtuel USB)"),
    ("virtual", "Pilote d'écran virtuel"),
    ("miracast", "Miracast (Affichage sans fil)"),
    ("airplay", "AirPlay (Affichage sans fil)"),
    ("sidecar", "Apple Sidecar (iPad déporté)"),
    ("duet", "Duet Display"),
    ("spacedesk", "Spacedesk (Écran réseau)"),
    ("splashtop", "Splashtop Virtual Display"),
    ("iddsample", "Indirect Display Driver virtuel"),
    ("dummy", "Dongle HDMI virtuel"),
];

/// Vérifie si un nom d'écran correspond à un adaptateur virtuel ou sans fil (Issue #24)
pub fn detecter_ecran_virtuel(monitor_name: &str) -> Option<&'static str> {
    let lower = monitor_name.to_lowercase();
    for (sig, label) in VIRTUAL_DISPLAY_SIGNATURES {
        if lower.contains(sig) {
            return Some(*label);
        }
    }
    None
}

/// Diagnostique le nombre d'écrans physiques connectés et bloque les écrans virtuels/sans fil (Anti-Dual Monitor)
pub fn verifier_ecrans_physiques(app: &AppHandle) -> Result<HardwareCheckResult, ProctorError> {
    let main_window = app
        .get_webview_window("main")
        .ok_or(ProctorError::WindowError)?;
    let monitors = main_window
        .available_monitors()
        .map_err(|_| ProctorError::WindowError)?;
    let count = monitors.len();

    let primary_name = monitors
        .first()
        .and_then(|m| m.name())
        .cloned()
        .unwrap_or_else(|| "Écran principal".to_string());

    for mon in &monitors {
        if let Some(name) = mon.name() {
            if let Some(virtual_label) = detecter_ecran_virtuel(name) {
                tracing::warn!(monitor = %name, kind = %virtual_label, "Écran virtuel/sans fil détecté.");
                return Ok(HardwareCheckResult {
                    is_valid: false,
                    monitor_count: count,
                    primary_monitor_name: primary_name,
                    message: format!(
                        "Écran virtuel ou sans fil détecté ({}). Désactivez AirPlay, Sidecar ou tout écran virtuel avant de démarrer.",
                        virtual_label
                    ),
                });
            }
        }
    }

    if count > 1 {
        tracing::warn!(
            monitor_count = count,
            "Tentative de lancement avec plusieurs écrans connectés."
        );
        Ok(HardwareCheckResult {
            is_valid: false,
            monitor_count: count,
            primary_monitor_name: primary_name,
            message: format!(
                "{} écrans détectés. Débranchez vos écrans secondaires pour démarrer l'épreuve.",
                count
            ),
        })
    } else {
        tracing::info!("Vérification matérielle réussie : 1 seul écran physique détecté.");
        Ok(HardwareCheckResult {
            is_valid: true,
            monitor_count: count,
            primary_monitor_name: primary_name,
            message: "Configuration matérielle validée (Écran physique unique).".into(),
        })
    }
}

/// Restauration OS garantie (Crash-Safe Cleanup — Issue #25) pour ne jamais bloquer le bureau sur Mac/Windows
pub fn restaurer_environnement_os(app: &AppHandle, state: &crate::state::ExamState) {
    state.set_locked(false);
    state
        .audio_monitor_active
        .store(false, std::sync::atomic::Ordering::SeqCst);

    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_always_on_top(false);
        let _ = window.set_fullscreen(false);
        let _ = window.set_skip_taskbar(false);
        let _ = window.set_content_protected(false);
    }
    tracing::info!("Environnement OS restauré proprement (Crash-Safe Cleanup).");
}

/// Rapport d'auto-diagnostic pré-vol macOS / Windows / Linux (Issue #25)
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct OsDiagnosticReport {
    pub os_name: String,
    pub evidence_dir_writable: bool,
    pub recovery_snapshot_present: bool,
    pub ready: bool,
    pub remediation_hint: String,
}

/// Vérifie l'état du système hôte avant le verrouillage Kiosk (droits disque, reprise après panne)
pub async fn diagnostiquer_environnement_os(app: &AppHandle) -> OsDiagnosticReport {
    let os_name = std::env::consts::OS.to_string();
    let app_data_dir = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| std::path::PathBuf::from("./evidence"));

    let probe_dir = app_data_dir.join("evidence");
    let probe_file = probe_dir.join(".write_probe");

    let evidence_dir_writable = match tokio::fs::create_dir_all(&probe_dir).await {
        Ok(()) => match tokio::fs::write(&probe_file, b"ok").await {
            Ok(()) => {
                let _ = tokio::fs::remove_file(&probe_file).await;
                true
            }
            Err(_) => false,
        },
        Err(_) => false,
    };

    let recovery_snapshot_present = app_data_dir.join("recovery_snapshot.json").exists();

    let remediation_hint = if !evidence_dir_writable {
        "Impossible d'écrire dans le dossier local d'AgoraExam. Vérifiez les droits d'accès disque ou l'antivirus.".to_string()
    } else if os_name == "macos" {
        "macOS prêt. Si la caméra ou le micro reste bloqué, ouvrez Réglages Système > Confidentialité et sécurité.".to_string()
    } else {
        "Environnement système prêt pour le verrouillage d'examen.".to_string()
    };

    OsDiagnosticReport {
        os_name,
        evidence_dir_writable,
        recovery_snapshot_present,
        ready: evidence_dir_writable,
        remediation_hint,
    }
}

/// Audite les processus actifs du système d'exploitation (anti-prise en main à distance, capture et VM)
pub fn auditer_processus_systeme() -> ProcessAuditResult {
    let mut sys = System::new();
    sys.refresh_processes(ProcessesToUpdate::All);

    let mut detected_apps: Vec<String> = Vec::new();
    let mut vm_suspected = false;

    for process in sys.processes().values() {
        let proc_name = process.name().to_string_lossy().to_lowercase();

        for (sig, label) in FORBIDDEN_PROCESS_SIGNATURES {
            if proc_name.contains(sig) && !detected_apps.iter().any(|d| d == label) {
                detected_apps.push((*label).to_string());
            }
        }

        if !vm_suspected {
            for vm_sig in VM_PROCESS_SIGNATURES {
                if proc_name.contains(vm_sig) {
                    vm_suspected = true;
                    break;
                }
            }
        }
    }

    let is_clean = detected_apps.is_empty() && !vm_suspected;
    let message = if is_clean {
        "Environnement logiciel conforme : aucun outil interdit détecté.".to_string()
    } else if !detected_apps.is_empty() {
        format!(
            "Fermez les applications suivantes avant de composer : {}.",
            detected_apps.join(", ")
        )
    } else {
        "Un environnement virtualisé a été détecté. Utilisez directement votre ordinateur physique."
            .to_string()
    };

    ProcessAuditResult {
        is_clean,
        detected_apps,
        vm_suspected,
        message,
    }
}

/// Configure la fenêtre principale en mode Kiosk renforcé + protection anti-capture matérielle
pub fn appliquer_confinement_fenetre(app: &AppHandle) -> Result<(), ProctorError> {
    if let Some(main_window) = app.get_webview_window("main") {
        let _ = main_window.set_fullscreen(true);
        let _ = main_window.set_decorations(false);
        let _ = main_window.set_always_on_top(true);
        let _ = main_window.set_resizable(false);
        // Active WDA_EXCLUDEFROMCAPTURE (Windows) / NSWindowSharingNone (macOS) nativement sans unsafe
        let _ = main_window.set_content_protected(true);
        let _ = main_window.set_focus();
        Ok(())
    } else {
        Err(ProctorError::WindowError)
    }
}

/// Purge le presse-papier nativement au niveau OS (sans eval JS) pour bloquer les collages préalables
pub fn purger_presse_papier(_app: &AppHandle) {
    match arboard::Clipboard::new() {
        Ok(mut clipboard) => {
            if let Err(err) = clipboard.clear() {
                tracing::warn!(error = ?err, "Impossible de vider le presse-papier natif.");
            } else {
                tracing::info!("Presse-papier purgé nativement au niveau du système d'exploitation.");
            }
        }
        Err(err) => {
            tracing::warn!(error = ?err, "Accès au presse-papier OS indisponible.");
        }
    }
}

/// Lance le Watchdog natif avec contrôle multi-écrans, anti-programmes indépendants et anti-fraude horloge
pub fn demarrer_watchdog_kiosk(app: AppHandle, mut rx: watch::Receiver<bool>) {
    tauri::async_runtime::spawn(async move {
        tracing::info!("Watchdog Kiosk Zero-Trust initialisé.");
        let mut last_monitor_alert: Option<Instant> = None;
        let mut last_process_scan: Instant = Instant::now();
        let mut last_spawn_alert: Option<Instant> = None;
        let mut last_clock_alert: Option<Instant> = None;
        let alert_cooldown = Duration::from_secs(10);

        loop {
            tokio::time::sleep(Duration::from_millis(350)).await;

            let is_locked = *rx.borrow();
            if !is_locked {
                last_monitor_alert = None;
                last_spawn_alert = None;
                last_clock_alert = None;
                if rx.changed().await.is_err() {
                    break;
                }
                continue;
            }

            if let Some(window) = app.get_webview_window("main") {
                if let Ok(is_minimized) = window.is_minimized() {
                    if is_minimized {
                        let _ = window.unminimize();
                        let _ = window.set_fullscreen(true);
                        let _ = window.set_focus();
                    }
                }

                if let Ok(is_focused) = window.is_focused() {
                    if !is_focused {
                        let _ = window.set_always_on_top(true);
                        let _ = window.set_focus();
                    }
                }

                if let Ok(monitors) = window.available_monitors() {
                    if monitors.len() > 1 {
                        let should_emit = match last_monitor_alert {
                            Some(last) => last.elapsed() >= alert_cooldown,
                            None => true,
                        };

                        if should_emit {
                            last_monitor_alert = Some(Instant::now());
                            tracing::warn!(
                                count = monitors.len(),
                                "ALERTE KIOSK : Second écran branché à chaud pendant l'examen."
                            );
                            let _ = window.emit(
                                "security_violation",
                                format!(
                                    "Infraction matérielle : {} écrans connectés",
                                    monitors.len()
                                ),
                            );
                        }
                    } else {
                        last_monitor_alert = None;
                    }
                }

                // Scan Zero-Trust toutes les 3 secondes : nouveaux programmes indépendants + dérive horloge
                if last_process_scan.elapsed() >= Duration::from_secs(3) {
                    last_process_scan = Instant::now();
                    if let Some(state) = app.try_state::<crate::state::ExamState>() {
                        let spawns = state.detect_unexpected_process_spawns();
                        if !spawns.is_empty() {
                            let should_emit = match last_spawn_alert {
                                Some(last) => last.elapsed() >= Duration::from_secs(15),
                                None => true,
                            };
                            if should_emit {
                                last_spawn_alert = Some(Instant::now());
                                let names: Vec<String> =
                                    spawns.iter().take(3).map(|s| s.name.clone()).collect();
                                tracing::warn!(
                                    processes = ?names,
                                    "ALERTE ZERO-TRUST : Programme indépendant lancé pendant l'examen."
                                );
                                // Issue #11 : Événement structuré dédié forbidden-process-detected
                                if let Some(first) = spawns.first() {
                                    let _ = window.emit(
                                        "forbidden-process-detected",
                                        serde_json::json!({
                                            "process_name": first.name,
                                            "pid": first.pid,
                                            "threat_level": "high"
                                        }),
                                    );
                                }
                                let _ = window.emit(
                                    "security_violation",
                                    format!(
                                        "Programme indépendant détecté pendant l'épreuve : {}",
                                        names.join(", ")
                                    ),
                                );
                            }
                        }

                        let (drift, tampered) = crate::security::verifier_derive_horloge(
                            state.boot_instant,
                            state.start_time,
                        );
                        if tampered {
                            let should_emit = match last_clock_alert {
                                Some(last) => last.elapsed() >= Duration::from_secs(20),
                                None => true,
                            };
                            if should_emit {
                                last_clock_alert = Some(Instant::now());
                                let _ = window.emit(
                                    "security_violation",
                                    format!(
                                        "Modification d'horloge système détectée (dérive de {}s)",
                                        drift
                                    ),
                                );
                            }
                        }
                    }
                }
            }
        }

        tracing::info!("Watchdog Kiosk Zero-Trust arrêté proprement.");
    });
}

/// Génère un hash Argon2id salé cryptographiquement pour un code PIN surveillant
pub fn hasher_pin_argon2id(pin: &str) -> Result<String, ProctorError> {
    let clean = pin.trim();
    if clean.len() < 6 {
        return Err(ProctorError::ProctorPinNotConfigured);
    }
    let salt = SaltString::generate(&mut OsRng);
    let argon2 = Argon2::default();
    let hash = argon2
        .hash_password(clean.as_bytes(), &salt)
        .map_err(|_| ProctorError::ProctorPinNotConfigured)?;
    Ok(hash.to_string())
}

/// Vérifie de façon cryptographique le PIN du surveillant via Argon2id en temps constant (CWE-208 & CWE-916)
pub fn verifier_pin_argon2id(pin: &str, expected_phc_hash: &str) -> bool {
    let clean = pin.trim();
    if clean.is_empty() || expected_phc_hash.trim().is_empty() {
        return false;
    }

    let parsed_hash = match PasswordHash::new(expected_phc_hash.trim()) {
        Ok(h) => h,
        Err(_) => return false,
    };

    Argon2::default()
        .verify_password(clean.as_bytes(), &parsed_hash)
        .is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_argon2id_pin_roundtrip() {
        let hash = hasher_pin_argon2id("S3cur3-Pr0ct0r-2026").expect("hash Argon2id valide");
        assert!(verifier_pin_argon2id("S3cur3-Pr0ct0r-2026", &hash));
        assert!(verifier_pin_argon2id("  S3cur3-Pr0ct0r-2026  ", &hash));
        assert!(!verifier_pin_argon2id("mauvais-pin", &hash));
        assert!(!verifier_pin_argon2id("", &hash));
    }

    #[test]
    fn test_argon2id_rejects_short_pin() {
        assert!(hasher_pin_argon2id("1234").is_err());
    }

    #[test]
    fn test_process_audit_runs_safely() {
        let audit = auditer_processus_systeme();
        assert!(!audit.message.is_empty());
    }

    #[test]
    fn test_virtual_display_detection() {
        assert!(detecter_ecran_virtuel("DisplayLink USB Display").is_some());
        assert!(detecter_ecran_virtuel("Apple Sidecar iPad").is_some());
        assert!(detecter_ecran_virtuel("Spacedesk Virtual Monitor").is_some());
        assert!(detecter_ecran_virtuel("Miracast Wireless Display").is_some());
        assert!(detecter_ecran_virtuel("DELL U2723QE").is_none());
        assert!(detecter_ecran_virtuel("Built-in Retina Display").is_none());
    }
}
