use serde::{Deserialize, Serialize};
use std::path::PathBuf;

/// Politique d'établissement déployable par GPO (Windows), Jamf/MDM (macOS) ou /etc (Linux) — Issue #20
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DsiEnterprisePolicy {
    pub institution: Option<String>,
    pub institution_accent_hex: Option<String>,
    pub default_policy: Option<String>,
    #[serde(default)]
    pub allowed_domains: Vec<String>,
    #[serde(default = "default_true")]
    pub enforce_single_monitor: bool,
    /// Jamais exposé au frontend (séquestre Rust uniquement)
    pub proctor_pin_argon2_hash: Option<String>,
}

fn default_true() -> bool {
    true
}

/// Vue publique sécurisée de la politique DSI transmise au frontend (sans hash de PIN)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DsiPolicyPublicView {
    pub loaded: bool,
    pub institution: Option<String>,
    pub institution_accent_hex: Option<String>,
    pub default_policy: Option<String>,
    pub allowed_domains: Vec<String>,
    pub enforce_single_monitor: bool,
}

/// Retourne le chemin système standard du fichier policy.json selon l'OS
pub fn get_system_policy_path() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        PathBuf::from(r"C:\ProgramData\AgoraExam\policy.json")
    }
    #[cfg(target_os = "macos")]
    {
        PathBuf::from("/Library/Application Support/AgoraExam/policy.json")
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        PathBuf::from("/etc/agoraexam/policy.json")
    }
}

/// Parse une politique DSI JSON en mode Fail-Safe
pub fn parse_dsi_policy(raw_json: &str) -> Result<DsiEnterprisePolicy, String> {
    serde_json::from_str::<DsiEnterprisePolicy>(raw_json)
        .map_err(|e| format!("Fichier policy.json DSI invalide: {}", e))
}

/// Charge la politique DSI locale si elle existe (retourne None proprement si absente)
pub fn load_system_dsi_policy() -> Option<DsiEnterprisePolicy> {
    let path = get_system_policy_path();
    let raw = std::fs::read_to_string(&path).ok()?;
    match parse_dsi_policy(&raw) {
        Ok(policy) => {
            tracing::info!(path = ?path, "Politique DSI établissement chargée avec succès.");
            Some(policy)
        }
        Err(err) => {
            tracing::warn!(path = ?path, error = %err, "Politique DSI ignorée (format invalide).");
            None
        }
    }
}

impl From<&DsiEnterprisePolicy> for DsiPolicyPublicView {
    fn from(p: &DsiEnterprisePolicy) -> Self {
        Self {
            loaded: true,
            institution: p.institution.clone(),
            institution_accent_hex: p.institution_accent_hex.clone(),
            default_policy: p.default_policy.clone(),
            allowed_domains: p.allowed_domains.clone(),
            enforce_single_monitor: p.enforce_single_monitor,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_valid_dsi_policy_and_redact_pin() {
        let json = r##"{
            "institution": "Université Demo",
            "institution_accent_hex": "#005F85",
            "default_policy": "hybrid",
            "allowed_domains": ["moodle.demo.edu", "docs.python.org"],
            "enforce_single_monitor": true,
            "proctor_pin_argon2_hash": "$argon2id$v=19$m=19456,t=2,p=1$secret"
        }"##;
        let parsed = parse_dsi_policy(json).expect("policy valide");
        assert_eq!(parsed.institution.as_deref(), Some("Université Demo"));
        assert_eq!(parsed.allowed_domains.len(), 2);

        let public_view = DsiPolicyPublicView::from(&parsed);
        let serialized = serde_json::to_string(&public_view).unwrap();
        assert!(!serialized.contains("argon2id"));
    }

    #[test]
    fn test_invalid_policy_fails_safely() {
        assert!(parse_dsi_policy("{ broken json").is_err());
    }
}
