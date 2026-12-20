use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};

/// Représente un processus tiers détecté (interdit, script ou inconnu lancé en session)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DetectedProcessInfo {
    pub pid: u32,
    pub name: String,
    pub category: String,
    pub reason: String,
    pub closable: bool,
}

/// Résultat complet du moteur Zero-Trust Process Guard
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProcessGuardReport {
    pub is_clean: bool,
    pub blocked_processes: Vec<DetectedProcessInfo>,
    pub vm_suspected: bool,
    pub active_third_party_network_pids: Vec<u32>,
    pub message: String,
}

/// Liste noire haute certitude (contrôle à distance, capture, messagerie, proxys MITM, débogueurs)
const KNOWN_FORBIDDEN_APPS: &[(&str, &str)] = &[
    ("anydesk", "Contrôle à distance (AnyDesk)"),
    ("teamviewer", "Contrôle à distance (TeamViewer)"),
    ("rustdesk", "Contrôle à distance (RustDesk)"),
    ("parsec", "Partage d'écran (Parsec)"),
    ("tvnserver", "Contrôle à distance (TightVNC)"),
    ("winvnc", "Contrôle à distance (VNC)"),
    ("obs64", "Capture vidéo (OBS Studio)"),
    ("obs32", "Capture vidéo (OBS Studio)"),
    ("obs", "Capture vidéo (OBS Studio)"),
    ("discord", "Communication / Partage (Discord)"),
    ("telegram", "Messagerie (Telegram)"),
    ("whatsapp", "Messagerie (WhatsApp)"),
    ("slack", "Messagerie (Slack)"),
    ("fiddler", "Proxy intercepteur (Fiddler)"),
    ("charles", "Proxy intercepteur (Charles)"),
    ("mitmproxy", "Proxy intercepteur (mitmproxy)"),
    ("wireshark", "Analyseur réseau (Wireshark)"),
    ("cheatengine", "Injection mémoire (Cheat Engine)"),
];

/// Moteurs de scripts pouvant exécuter des programmes indépendants masqués
const SCRIPT_ENGINES: &[(&str, &str)] = &[
    ("autohotkey", "Automatisation clavier (AutoHotkey)"),
    ("wscript", "Moteur de script Windows (WScript)"),
    ("cscript", "Moteur de script Windows (CScript)"),
];

/// Signatures de processus invités d'hyperviseurs (VM)
const VM_SIGNATURES: &[&str] = &[
    "vmtoolsd",
    "vmwaretray",
    "vboxservice",
    "vboxtray",
    "prl_tools",
    "qemu-ga",
];

/// Whitelist stricte des processus vitaux Windows & macOS (élimine les faux positifs type SEB sur MacBook)
const OS_WHITELIST_PREFIXES: &[&str] = &[
    // Windows vitaux & WebView2
    "system",
    "registry",
    "smss",
    "csrss",
    "wininit",
    "services",
    "lsass",
    "svchost",
    "fontdrvhost",
    "dwm",
    "explorer",
    "taskhostw",
    "sihost",
    "ctfmon",
    "runtimebroker",
    "searchhost",
    "startmenuexperiencehost",
    "shellexperiencehost",
    "audiodg",
    "conhost",
    "dllhost",
    "msedgewebview2",
    "webview2",
    "wmiprvse",
    "spoolsv",
    "securityhealth",
    "msmpeng",
    "agora-exam",
    "agoraexam",
    // macOS vitaux & Apple daemons (zéro faux positif MacBook)
    "launchd",
    "kernel_task",
    "windowserver",
    "loginwindow",
    "finder",
    "dock",
    "controlcenter",
    "notificationcenter",
    "spotlight",
    "mds",
    "mds_stores",
    "coreaudiod",
    "bluetoothd",
    "airportd",
    "cfprefsd",
    "distnoted",
    "trustd",
    "securityd",
    "nsurlsessiond",
    "textinputmenuagent",
    "universalcontrol",
    "airplayxpchelper",
    "com.apple.",
    "webkit",
    "corebrightnessd",
    "powerd",
    "syslogd",
    "usereventagent",
    // Linux vitaux
    "systemd",
    "dbus-daemon",
    "xorg",
    "xwayland",
    "gnome-shell",
    "pipewire",
    "pulseaudio",
    "webkitwebprocess",
    "webkitnetworkprocess",
];

fn is_os_whitelisted(proc_name_lower: &str) -> bool {
    let clean = proc_name_lower.trim_end_matches(".exe");
    OS_WHITELIST_PREFIXES
        .iter()
        .any(|prefix| clean == *prefix || clean.starts_with(prefix))
}

fn is_suspicious_user_path(exe_path_lower: &str) -> bool {
    if exe_path_lower.is_empty() {
        return false;
    }
    // Exclure notre propre exécutable
    if exe_path_lower.contains("agoraexam") || exe_path_lower.contains("agora-exam") {
        return false;
    }
    exe_path_lower.contains("\\downloads\\")
        || exe_path_lower.contains("/downloads/")
        || exe_path_lower.contains("\\desktop\\")
        || exe_path_lower.contains("/desktop/")
        || exe_path_lower.contains("\\appdata\\local\\temp\\")
        || exe_path_lower.contains("/tmp/")
}

/// Snapshot de référence capturé au verrouillage de l'examen (Zero-Trust Process Baseline)
#[derive(Debug, Default)]
pub struct ProcessBaseline {
    pub allowed_pids: HashSet<u32>,
    pub self_pid: u32,
}

impl ProcessBaseline {
    /// Capture la photographie des processus autorisés au démarrage effectif de l'examen
    pub fn capture() -> Self {
        let mut sys = System::new();
        sys.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing(),
        );

        let self_pid = std::process::id();
        let allowed_pids: HashSet<u32> = sys.processes().keys().map(|p| p.as_u32()).collect();

        Self {
            allowed_pids,
            self_pid,
        }
    }

    /// Détecte tout nouveau processus utilisateur lancé PENDANT l'examen (même inconnu ou renommé)
    pub fn detect_unexpected_spawns(&self) -> Vec<DetectedProcessInfo> {
        let mut sys = System::new();
        sys.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing().with_exe(UpdateKind::OnlyIfNotSet),
        );

        let mut spawned = Vec::new();
        for (pid, process) in sys.processes() {
            let pid_u32 = pid.as_u32();
            if self.allowed_pids.contains(&pid_u32) || pid_u32 == self.self_pid {
                continue;
            }

            // Autoriser les sous-processus directs d'AgoraExam (WebView2 / WebKit)
            if let Some(parent) = process.parent() {
                if parent.as_u32() == self.self_pid {
                    continue;
                }
            }

            let raw_name = process.name().to_string_lossy().to_string();
            let lower_name = raw_name.to_lowercase();

            if is_os_whitelisted(&lower_name) {
                continue;
            }

            let exe_str = process
                .exe()
                .map(|p| p.to_string_lossy().to_lowercase())
                .unwrap_or_default();

            // Ignorer les binaires système résidant dans Windows\System32 ou /System/Library (macOS)
            if exe_str.contains("\\windows\\system32\\")
                || exe_str.contains("\\windows\\syswow64\\")
                || exe_str.starts_with("/system/")
                || exe_str.starts_with("/usr/libexec/")
                || exe_str.starts_with("/usr/sbin/")
            {
                continue;
            }

            spawned.push(DetectedProcessInfo {
                pid: pid_u32,
                name: raw_name,
                category: "unexpected_spawn".to_string(),
                reason: "Programme indépendant lancé pendant la session d'examen".to_string(),
                closable: true,
            });
        }

        spawned
    }
}

/// Audit complet des processus (Pre-Flight & surveillance) : liste noire + scripts + chemins utilisateur suspects
pub fn auditer_programmes_independants() -> ProcessGuardReport {
    let mut sys = System::new();
    sys.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing().with_exe(UpdateKind::OnlyIfNotSet),
    );

    let self_pid = std::process::id();
    let mut seen_labels: HashMap<String, DetectedProcessInfo> = HashMap::new();
    let mut vm_suspected = false;

    for (pid, process) in sys.processes() {
        let pid_u32 = pid.as_u32();
        if pid_u32 == self_pid {
            continue;
        }
        if let Some(parent) = process.parent() {
            if parent.as_u32() == self_pid {
                continue;
            }
        }

        let raw_name = process.name().to_string_lossy().to_string();
        let lower_name = raw_name.to_lowercase();

        if !vm_suspected && VM_SIGNATURES.iter().any(|sig| lower_name.contains(sig)) {
            vm_suspected = true;
        }

        if is_os_whitelisted(&lower_name) {
            continue;
        }

        // 1. Outils interdits connus
        let mut matched = false;
        for (sig, label) in KNOWN_FORBIDDEN_APPS {
            if lower_name.contains(sig) {
                seen_labels
                    .entry((*label).to_string())
                    .or_insert(DetectedProcessInfo {
                        pid: pid_u32,
                        name: raw_name.clone(),
                        category: "forbidden_app".to_string(),
                        reason: (*label).to_string(),
                        closable: true,
                    });
                matched = true;
                break;
            }
        }
        if matched {
            continue;
        }

        // 2. Moteurs de scripts / macros
        for (sig, label) in SCRIPT_ENGINES {
            if lower_name.contains(sig) {
                seen_labels
                    .entry((*label).to_string())
                    .or_insert(DetectedProcessInfo {
                        pid: pid_u32,
                        name: raw_name.clone(),
                        category: "script_engine".to_string(),
                        reason: (*label).to_string(),
                        closable: true,
                    });
                matched = true;
                break;
            }
        }
        if matched {
            continue;
        }

        // 3. Programme indépendant exécuté depuis Downloads / Desktop / Temp
        let exe_lower = process
            .exe()
            .map(|p| p.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        if is_suspicious_user_path(&exe_lower) {
            seen_labels
                .entry(raw_name.clone())
                .or_insert(DetectedProcessInfo {
                    pid: pid_u32,
                    name: raw_name,
                    category: "untrusted_path".to_string(),
                    reason: "Exécutable indépendant lancé depuis Téléchargements/Bureau/Temp"
                        .to_string(),
                    closable: true,
                });
        }
    }

    let blocked_processes: Vec<DetectedProcessInfo> = seen_labels.into_values().collect();
    let vm_blocking = vm_suspected && !crate::security::is_vm_allowed_by_env();
    let is_clean = blocked_processes.is_empty() && !vm_blocking;

    let message = if is_clean {
        "Poste conforme : aucun programme indépendant ou outil interdit détecté.".to_string()
    } else if !blocked_processes.is_empty() {
        let names: Vec<String> = blocked_processes.iter().map(|p| p.reason.clone()).collect();
        format!(
            "Applications incompatibles actives : {}. Vous pouvez les fermer en 1 clic.",
            names.join(", ")
        )
    } else {
        "Environnement virtualisé détecté. Composez directement sur votre ordinateur physique."
            .to_string()
    };

    ProcessGuardReport {
        is_clean,
        blocked_processes,
        vm_suspected,
        active_third_party_network_pids: Vec::new(),
        message,
    }
}

/// Ferme proprement les applications utilisateur incompatibles avec consentement explicite de l'étudiant (UX Zero-Friction)
pub fn fermer_applications_incompatibles() -> usize {
    let report = auditer_programmes_independants();
    if report.blocked_processes.is_empty() {
        return 0;
    }

    let mut sys = System::new();
    sys.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing(),
    );

    let mut closed_count = 0usize;
    for item in &report.blocked_processes {
        if !item.closable {
            continue;
        }
        let target_pid = Pid::from_u32(item.pid);
        if let Some(proc_handle) = sys.process(target_pid) {
            let lower = proc_handle.name().to_string_lossy().to_lowercase();
            // Double garde : ne jamais tuer un processus système OS
            if !is_os_whitelisted(&lower) && proc_handle.kill() {
                closed_count += 1;
            }
        }
    }
    closed_count
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_macos_and_windows_vital_processes_are_whitelisted() {
        assert!(is_os_whitelisted("WindowServer".to_lowercase().as_str()));
        assert!(is_os_whitelisted("com.apple.WebKit.WebContent".to_lowercase().as_str()));
        assert!(is_os_whitelisted("UniversalControl".to_lowercase().as_str()));
        assert!(is_os_whitelisted("msedgewebview2.exe"));
        assert!(is_os_whitelisted("svchost.exe"));
        assert!(!is_os_whitelisted("anydesk.exe"));
        assert!(!is_os_whitelisted("mon_outil_triche.exe"));
    }

    #[test]
    fn test_suspicious_user_path_detection() {
        assert!(is_suspicious_user_path("c:\\users\\etu\\downloads\\helper.exe"));
        assert!(is_suspicious_user_path("/users/etu/desktop/secret_ai"));
        assert!(!is_suspicious_user_path("c:\\program files\\agoraexam\\agoraexam.exe"));
        assert!(!is_suspicious_user_path("c:\\windows\\system32\\svchost.exe"));
    }

    #[test]
    fn test_baseline_capture_succeeds() {
        let baseline = ProcessBaseline::capture();
        assert!(baseline.self_pid > 0);
        assert!(!baseline.allowed_pids.is_empty());
    }
}
