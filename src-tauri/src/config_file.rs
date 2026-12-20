use base64::{engine::general_purpose::STANDARD, Engine as _};
use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// Configuration autonome d'épreuve (.agoraexam) — équivalent durci du format .seb sans serveur distant
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgoraExamConfigPayload {
    pub version: String,
    pub exam_code: String,
    pub exam_title: String,
    pub institution: String,
    pub allowed_moodle_url: String,
    pub policy: String,
    pub duration_minutes: u32,
    pub allow_paper_scratchpad: bool,
    pub allow_calculator: bool,
    pub proctor_pin_argon2_hash: Option<String>,
    #[serde(default)]
    pub access_code_hash: Option<String>,
    #[serde(default)]
    pub allowed_extra_urls: Vec<String>,
    #[serde(default)]
    pub valid_from_iso: Option<String>,
    #[serde(default)]
    pub valid_until_iso: Option<String>,
    #[serde(default)]
    pub lms_type: Option<String>,
    #[serde(default)]
    pub institution_accent_hex: Option<String>,
}

/// Enveloppe signée Ed25519 d'un fichier .agoraexam
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SignedAgoraExamConfig {
    pub payload: AgoraExamConfigPayload,
    pub ed25519_signature: String,
    pub ed25519_public_key: String,
}

/// Vérifie cryptographiquement l'intégrité et l'authenticité d'un fichier .agoraexam
pub fn verifier_config_signee(signed: &SignedAgoraExamConfig) -> Result<bool, String> {
    let pub_bytes = STANDARD
        .decode(signed.ed25519_public_key.trim())
        .map_err(|_| "Clé publique Ed25519 invalide".to_string())?;
    let sig_bytes = STANDARD
        .decode(signed.ed25519_signature.trim())
        .map_err(|_| "Signature Ed25519 invalide".to_string())?;

    let pub_array: [u8; 32] = pub_bytes
        .try_into()
        .map_err(|_| "Longueur de clé publique Ed25519 incorrecte".to_string())?;
    let sig_array: [u8; 64] = sig_bytes
        .try_into()
        .map_err(|_| "Longueur de signature Ed25519 incorrecte".to_string())?;

    let verifying_key = VerifyingKey::from_bytes(&pub_array)
        .map_err(|_| "Clé de vérification Ed25519 corrompue".to_string())?;
    let signature = Signature::from_bytes(&sig_array);

    let canonical_payload = serde_json::to_vec(&signed.payload)
        .map_err(|_| "Sérialisation canonique impossible".to_string())?;

    Ok(verifying_key.verify(&canonical_payload, &signature).is_ok())
}

/// Calcule la clé d'intégrité ConfigKey + Binaire (équivalent SEB Browser Exam Key)
/// Tout binaire recompilé/modifié ou toute config altérée produit un hash différent.
pub fn calculer_config_key_hash(
    url: &str,
    config: &AgoraExamConfigPayload,
    binary_sha256: &str,
) -> String {
    let canonical = serde_json::to_string(config).unwrap_or_default();
    let material = format!("{}|{}|{}", url.trim(), canonical, binary_sha256.trim());
    format!("{:x}", Sha256::digest(material.as_bytes()))
}

/// Comparaison en temps constant de deux chaînes hexadécimales (CWE-208)
fn constant_time_eq_hex(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    if ab.len() != bb.len() || ab.is_empty() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in ab.iter().zip(bb.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

/// Vérifie un code d'accès candidat contre le hash salé configuré par l'administrateur
/// Supporte `sha256-salted:<salt>:<hex>` et les hashs PHC Argon2id.
pub fn verifier_code_acces_candidat(input: &str, expected_hash: &str) -> bool {
    let clean = input.trim();
    let target = expected_hash.trim();
    if clean.is_empty() || target.is_empty() {
        return false;
    }

    if let Some(rest) = target.strip_prefix("sha256-salted:") {
        let mut parts = rest.splitn(2, ':');
        let (Some(salt), Some(expected_hex)) = (parts.next(), parts.next()) else {
            return false;
        };
        if salt.len() < 16 || expected_hex.len() != 64 {
            return false;
        }
        let material = format!("{}:{}", salt, clean);
        let computed = format!("{:x}", Sha256::digest(material.as_bytes()));
        return constant_time_eq_hex(&computed.to_lowercase(), &expected_hex.to_lowercase());
    }

    if target.starts_with("$argon2") {
        return crate::kiosk::verifier_pin_argon2id(clean, target);
    }

    false
}

/// Vérifie que la date/heure UTC actuelle est bien dans la fenêtre d'accès définie par l'administrateur
pub fn verifier_fenetre_horaire(
    payload: &AgoraExamConfigPayload,
    now_utc: chrono::DateTime<chrono::Utc>,
) -> Result<(), String> {
    if let Some(ref from_str) = payload.valid_from_iso {
        if !from_str.trim().is_empty() {
            let from_dt = chrono::DateTime::parse_from_rfc3339(from_str.trim())
                .map_err(|_| "Format de date d'ouverture invalide".to_string())?
                .with_timezone(&chrono::Utc);
            if now_utc < from_dt {
                return Err(format!(
                    "Cette épreuve n'est pas encore ouverte (ouverture prévue à {} UTC).",
                    from_dt.format("%d/%m/%Y %H:%M")
                ));
            }
        }
    }

    if let Some(ref until_str) = payload.valid_until_iso {
        if !until_str.trim().is_empty() {
            let until_dt = chrono::DateTime::parse_from_rfc3339(until_str.trim())
                .map_err(|_| "Format de date de fermeture invalide".to_string())?
                .with_timezone(&chrono::Utc);
            if now_utc > until_dt {
                return Err(format!(
                    "La fenêtre d'accès à cette épreuve est expirée depuis {} UTC.",
                    until_dt.format("%d/%m/%Y %H:%M")
                ));
            }
        }
    }

    Ok(())
}

/// Vérifie si une URL cible appartient à la liste blanche de l'épreuve (Moodle + URLs secondaires)
pub fn est_url_dans_whitelist(url: &str, allowed_moodle: &str, extra_urls: &[String]) -> bool {
    let Ok(target) = reqwest::Url::parse(url.trim()) else {
        return false;
    };
    let Some(target_host) = target.host_str() else {
        return false;
    };

    if let Ok(base) = reqwest::Url::parse(allowed_moodle.trim()) {
        if base.host_str() == Some(target_host) && target.scheme() == base.scheme() {
            return true;
        }
    }

    for extra in extra_urls {
        if let Ok(allowed) = reqwest::Url::parse(extra.trim()) {
            if allowed.host_str() == Some(target_host) && target.scheme() == "https" {
                return true;
            }
        }
    }

    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_verifier_code_acces_sha256_salted() {
        let salt = "0123456789abcdef0123456789abcdef";
        let digest = format!("{:x}", Sha256::digest(format!("{}:EXAM-2026", salt).as_bytes()));
        let expected = format!("sha256-salted:{}:{}", salt, digest);

        assert!(verifier_code_acces_candidat("EXAM-2026", &expected));
        assert!(verifier_code_acces_candidat("  EXAM-2026  ", &expected));
        assert!(!verifier_code_acces_candidat("EXAM-2025", &expected));
        assert!(!verifier_code_acces_candidat("", &expected));
    }

    #[test]
    fn test_fenetre_horaire_et_whitelist() {
        let now = chrono::Utc::now();
        let payload = AgoraExamConfigPayload {
            version: "0.2.0".into(),
            exam_code: "ALG402".into(),
            exam_title: "Test".into(),
            institution: "Univ".into(),
            allowed_moodle_url: "https://moodle.univ.fr/mod/quiz/view.php?id=1".into(),
            policy: "hybrid".into(),
            duration_minutes: 90,
            allow_paper_scratchpad: true,
            allow_calculator: true,
            proctor_pin_argon2_hash: None,
            access_code_hash: None,
            allowed_extra_urls: vec!["https://docs.python.org/3/".into()],
            valid_from_iso: Some((now - chrono::Duration::minutes(10)).to_rfc3339()),
            valid_until_iso: Some((now + chrono::Duration::minutes(30)).to_rfc3339()),
            lms_type: Some("moodle".into()),
            institution_accent_hex: Some("#005F85".into()),
        };

        assert!(verifier_fenetre_horaire(&payload, now).is_ok());
        assert!(est_url_dans_whitelist(
            "https://moodle.univ.fr/mod/quiz/attempt.php?attempt=9",
            &payload.allowed_moodle_url,
            &payload.allowed_extra_urls
        ));
        assert!(est_url_dans_whitelist(
            "https://docs.python.org/3/library/math.html",
            &payload.allowed_moodle_url,
            &payload.allowed_extra_urls
        ));
        assert!(!est_url_dans_whitelist(
            "https://chatgpt.com/",
            &payload.allowed_moodle_url,
            &payload.allowed_extra_urls
        ));
    }
}
