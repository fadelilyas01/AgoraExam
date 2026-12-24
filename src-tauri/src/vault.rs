use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use argon2::Argon2;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use rand::rngs::OsRng;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::Path;
use zeroize::{Zeroize, ZeroizeOnDrop};

/// Clé de session AES-256-GCM effacée automatiquement de la RAM à la libération (ZeroizeOnDrop)
#[derive(Zeroize, ZeroizeOnDrop)]
pub struct VaultSessionKey {
    key_bytes: [u8; 32],
}

impl VaultSessionKey {
    /// Dérive une clé AES-256 via Argon2id à partir d'une entropie CSPRNG et d'un sel aléatoire (Issue #14)
    pub fn generate_ephemeral() -> Result<Self, String> {
        let mut secret_material = [0u8; 32];
        let mut salt = [0u8; 16];
        OsRng.fill_bytes(&mut secret_material);
        OsRng.fill_bytes(&mut salt);

        let mut derived = [0u8; 32];
        Argon2::default()
            .hash_password_into(&secret_material, &salt, &mut derived)
            .map_err(|_| "Échec de dérivation Argon2id de la clé du coffre-fort".to_string())?;

        secret_material.zeroize();
        salt.zeroize();

        Ok(Self { key_bytes: derived })
    }

    /// Repli CSPRNG pur infaillible (zéro panic / zéro unwrap en production)
    pub fn from_csprng_fallback() -> Self {
        let mut key_bytes = [0u8; 32];
        OsRng.fill_bytes(&mut key_bytes);
        Self { key_bytes }
    }

    pub fn as_bytes(&self) -> &[u8; 32] {
        &self.key_bytes
    }
}

/// Entrée stockée dans le coffre-fort local chiffré (événements d'audit, arbitrages, brouillons)
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct VaultAuditEntry {
    pub id: String,
    pub timestamp: String,
    pub category: String,
    pub payload_json: String,
}

/// Enveloppe chiffrée AES-256-GCM écrite sur disque (`app_data_dir/vault.enc`)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EncryptedVaultEnvelope {
    pub version: u8,
    pub nonce_b64: String,
    pub ciphertext_b64: String,
    pub ciphertext_sha256: String,
}

/// Chiffre une liste d'entrées d'audit en AES-256-GCM avec nonce aléatoire CSPRNG (96 bits)
pub fn encrypt_vault_entries(
    key: &VaultSessionKey,
    entries: &[VaultAuditEntry],
) -> Result<EncryptedVaultEnvelope, String> {
    let plaintext = serde_json::to_vec(entries)
        .map_err(|_| "Sérialisation du coffre-fort impossible".to_string())?;

    let cipher = Aes256Gcm::new_from_slice(key.as_bytes())
        .map_err(|_| "Initialisation AES-256-GCM impossible".to_string())?;

    let mut nonce_bytes = [0u8; 12];
    OsRng.fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);

    let ciphertext = cipher
        .encrypt(nonce, plaintext.as_ref())
        .map_err(|_| "Chiffrement AES-256-GCM échoué".to_string())?;

    let ciphertext_sha256 = format!("{:x}", Sha256::digest(&ciphertext));

    Ok(EncryptedVaultEnvelope {
        version: 1,
        nonce_b64: STANDARD.encode(nonce_bytes),
        ciphertext_b64: STANDARD.encode(ciphertext),
        ciphertext_sha256,
    })
}

/// Déchiffre et authentifie une enveloppe AES-256-GCM (rejet immédiat si altération)
pub fn decrypt_vault_entries(
    key: &VaultSessionKey,
    envelope: &EncryptedVaultEnvelope,
) -> Result<Vec<VaultAuditEntry>, String> {
    let nonce_vec = STANDARD
        .decode(envelope.nonce_b64.trim())
        .map_err(|_| "Nonce Base64 invalide".to_string())?;
    let ciphertext = STANDARD
        .decode(envelope.ciphertext_b64.trim())
        .map_err(|_| "Ciphertext Base64 invalide".to_string())?;

    // Vérification d'intégrité SHA-256 en temps constant avant déchiffrement
    let computed_hash = format!("{:x}", Sha256::digest(&ciphertext));
    if !constant_time_eq_str(&computed_hash, envelope.ciphertext_sha256.trim()) {
        return Err("Intégrité du coffre-fort compromise (SHA-256 invalide)".to_string());
    }

    if nonce_vec.len() != 12 {
        return Err("Longueur de nonce AES-256-GCM invalide".to_string());
    }

    let cipher = Aes256Gcm::new_from_slice(key.as_bytes())
        .map_err(|_| "Initialisation AES-256-GCM impossible".to_string())?;
    let nonce = Nonce::from_slice(&nonce_vec);

    let plaintext = cipher
        .decrypt(nonce, ciphertext.as_ref())
        .map_err(|_| "Déchiffrement AES-256-GCM refusé (tag authentifié invalide)".to_string())?;

    serde_json::from_slice::<Vec<VaultAuditEntry>>(&plaintext)
        .map_err(|_| "Désérialisation du coffre-fort impossible".to_string())
}

/// Persiste le coffre-fort chiffré sur disque de façon asynchrone
pub async fn write_encrypted_vault(
    path: &Path,
    key: &VaultSessionKey,
    entries: &[VaultAuditEntry],
) -> Result<(), String> {
    let envelope = encrypt_vault_entries(key, entries)?;
    let raw = serde_json::to_vec_pretty(&envelope)
        .map_err(|_| "Sérialisation de l'enveloppe chiffrée impossible".to_string())?;
    if let Some(parent) = path.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("Création dossier coffre-fort impossible: {}", e))?;
    }
    tokio::fs::write(path, raw)
        .await
        .map_err(|e| format!("Écriture coffre-fort impossible: {}", e))?;
    Ok(())
}

/// Vérifie la signature asymétrique Ed25519 d'un manifeste de preuves (`manifest.json` + `.sig` + `.pub`)
pub fn verify_ed25519_manifest(
    manifest_bytes: &[u8],
    signature_b64: &str,
    public_key_b64: &str,
) -> Result<bool, String> {
    let pub_bytes = STANDARD
        .decode(public_key_b64.trim())
        .map_err(|_| "Clé publique Ed25519 invalide".to_string())?;
    let sig_bytes = STANDARD
        .decode(signature_b64.trim())
        .map_err(|_| "Signature Ed25519 invalide".to_string())?;

    let pub_arr: [u8; 32] = pub_bytes
        .try_into()
        .map_err(|_| "Longueur de clé publique Ed25519 incorrecte".to_string())?;
    let sig_arr: [u8; 64] = sig_bytes
        .try_into()
        .map_err(|_| "Longueur de signature Ed25519 incorrecte".to_string())?;

    let verifying_key = VerifyingKey::from_bytes(&pub_arr)
        .map_err(|_| "Clé publique Ed25519 corrompue".to_string())?;
    let signature = Signature::from_bytes(&sig_arr);

    Ok(verifying_key.verify(manifest_bytes, &signature).is_ok())
}

/// Comparaison cryptographique en temps constant (CWE-208)
pub fn constant_time_eq_str(a: &str, b: &str) -> bool {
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

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};

    #[test]
    fn test_aes256_gcm_vault_roundtrip_and_tamper_detection() {
        let key = VaultSessionKey::generate_ephemeral().expect("clé session Argon2id");
        let entries = vec![
            VaultAuditEntry {
                id: "evt-1".into(),
                timestamp: "2026-12-24T05:00:00Z".into(),
                category: "arbitration".into(),
                payload_json: r##"{"action":"dismiss","strike":1}"##.into(),
            },
            VaultAuditEntry {
                id: "evt-2".into(),
                timestamp: "2026-12-24T05:01:00Z".into(),
                category: "draft".into(),
                payload_json: r##"{"q1":"reponse"}"##.into(),
            },
        ];

        let mut envelope = encrypt_vault_entries(&key, &entries).expect("chiffrement valide");
        let decrypted = decrypt_vault_entries(&key, &envelope).expect("déchiffrement valide");
        assert_eq!(decrypted, entries);

        // Altération d'un seul caractère -> rejet immédiat
        let mut raw_ct = STANDARD.decode(&envelope.ciphertext_b64).expect("decode ct");
        raw_ct[0] ^= 0xFF;
        envelope.ciphertext_b64 = STANDARD.encode(&raw_ct);
        assert!(decrypt_vault_entries(&key, &envelope).is_err());
    }

    #[test]
    fn test_ed25519_manifest_seal_and_verify() {
        let signing_key = SigningKey::generate(&mut OsRng);
        let manifest_bytes = br##"{"attempt_id":42,"entries":[]}"##;
        let sig = signing_key.sign(manifest_bytes);
        let sig_b64 = STANDARD.encode(sig.to_bytes());
        let pub_b64 = STANDARD.encode(signing_key.verifying_key().to_bytes());

        assert!(verify_ed25519_manifest(manifest_bytes, &sig_b64, &pub_b64).expect("verify ok"));

        let tampered = br##"{"attempt_id":99,"entries":[]}"##;
        assert!(!verify_ed25519_manifest(tampered, &sig_b64, &pub_b64).expect("verify tampered"));
    }
}
