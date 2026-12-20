use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::time::Instant;

/// Résultat complet de l'audit anti-intrusion système (Proxy MITM, VM, Horloge, Binaire)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SecurityPostureReport {
    pub is_secure: bool,
    pub proxy_detected: bool,
    pub proxy_details: Option<String>,
    pub vm_detected: bool,
    pub vm_bypassed_for_dev: bool,
    pub clock_drift_seconds: i64,
    pub clock_tampered: bool,
    pub binary_sha256: String,
    pub warnings: Vec<String>,
}

/// Vérifie la présence d'un proxy intercepteur (Burp, Fiddler, Charles, mitmproxy)
pub fn auditer_proxy_mitm() -> (bool, Option<String>) {
    let env_vars = [
        "HTTP_PROXY",
        "HTTPS_PROXY",
        "ALL_PROXY",
        "http_proxy",
        "https_proxy",
        "all_proxy",
    ];

    for var in &env_vars {
        if let Ok(val) = std::env::var(var) {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                return (
                    true,
                    Some(format!(
                        "Proxy réseau détecté via variable système ({}). Désactivez tout proxy avant l'épreuve.",
                        var
                    )),
                );
            }
        }
    }

    #[cfg(target_os = "windows")]
    {
        if let Ok(output) = std::process::Command::new("reg")
            .args([
                "query",
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings",
                "/v",
                "ProxyEnable",
            ])
            .output()
        {
            let stdout = String::from_utf8_lossy(&output.stdout);
            if stdout.contains("0x1") {
                return (
                    true,
                    Some(
                        "Un proxy système Windows est actif. Désactivez le serveur proxy dans les paramètres réseau."
                            .to_string(),
                    ),
                );
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        if let Ok(output) = std::process::Command::new("scutil")
            .args(["--proxy"])
            .output()
        {
            let stdout = String::from_utf8_lossy(&output.stdout);
            if stdout.contains("HTTPEnable : 1") || stdout.contains("HTTPSEnable : 1") {
                return (
                    true,
                    Some(
                        "Un proxy réseau macOS est actif. Désactivez le proxy dans Réglages Système > Réseau."
                            .to_string(),
                    ),
                );
            }
        }
    }

    (false, None)
}

/// Compare l'horloge monotonique CPU à l'horloge système UTC pour détecter toute fraude temporelle
pub fn verifier_derive_horloge(
    boot_instant: Instant,
    boot_utc: chrono::DateTime<chrono::Utc>,
) -> (i64, bool) {
    let monotonic_elapsed = boot_instant.elapsed().as_secs() as i64;
    let wall_elapsed = (chrono::Utc::now() - boot_utc).num_seconds();
    let drift = (wall_elapsed - monotonic_elapsed).abs();
    // Tolérance de 15s pour les ajustements NTP légitimes
    (drift, drift > 15)
}

/// Calcule l'empreinte SHA-256 du binaire exécutable en cours d'exécution (Anti-Fork / Anti-Patch)
pub fn calculer_empreinte_binaire_courant() -> String {
    let exe_path = match std::env::current_exe() {
        Ok(p) => p,
        Err(_) => return "unavailable".to_string(),
    };

    match std::fs::read(&exe_path) {
        Ok(bytes) => format!("{:x}", Sha256::digest(&bytes)),
        Err(_) => "unreadable".to_string(),
    }
}

/// Indique si le mode tolérance VM développeur est activé (Issue #13 : AGORA_ALLOW_VM=1)
pub fn is_vm_allowed_by_env() -> bool {
    std::env::var("AGORA_ALLOW_VM")
        .map(|v| v.trim() == "1" || v.trim().eq_ignore_ascii_case("true"))
        .unwrap_or(false)
}

/// Produit un rapport complet de posture de sécurité du poste
pub fn evaluer_posture_securite(
    boot_instant: Instant,
    boot_utc: chrono::DateTime<chrono::Utc>,
    vm_suspected: bool,
    binary_sha256: &str,
) -> SecurityPostureReport {
    let (proxy_detected, proxy_details) = auditer_proxy_mitm();
    let (clock_drift_seconds, clock_tampered) = verifier_derive_horloge(boot_instant, boot_utc);
    let vm_bypassed_for_dev = vm_suspected && is_vm_allowed_by_env();
    let vm_blocking = vm_suspected && !vm_bypassed_for_dev;

    let mut warnings = Vec::new();
    if let Some(ref detail) = proxy_details {
        warnings.push(detail.clone());
    }
    if vm_blocking {
        warnings.push(
            "Environnement virtualisé détecté. Utilisez directement votre machine physique."
                .to_string(),
        );
    }
    if clock_tampered {
        warnings.push(format!(
            "Anomalie d'horloge système détectée (dérive de {}s).",
            clock_drift_seconds
        ));
    }

    let is_secure = !proxy_detected && !vm_blocking && !clock_tampered;

    SecurityPostureReport {
        is_secure,
        proxy_detected,
        proxy_details,
        vm_detected: vm_suspected,
        vm_bypassed_for_dev,
        clock_drift_seconds,
        clock_tampered,
        binary_sha256: binary_sha256.to_string(),
        warnings,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_clock_drift_nominal() {
        let now_inst = Instant::now();
        let now_utc = chrono::Utc::now();
        let (drift, tampered) = verifier_derive_horloge(now_inst, now_utc);
        assert!(drift <= 2);
        assert!(!tampered);
    }

    #[test]
    fn test_clock_drift_detects_tampering() {
        let now_inst = Instant::now();
        let fake_past = chrono::Utc::now() - chrono::Duration::seconds(120);
        let (drift, tampered) = verifier_derive_horloge(now_inst, fake_past);
        assert!(drift >= 115);
        assert!(tampered);
    }

    #[test]
    fn test_binary_sha256_computes_valid_hex() {
        let digest = calculer_empreinte_binaire_courant();
        assert_eq!(digest.len(), 64);
    }
}
