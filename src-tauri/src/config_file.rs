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
}
