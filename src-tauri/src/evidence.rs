use crate::error::ProctorError;
use crate::vault::{constant_time_eq_str, verify_ed25519_manifest};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

/// Entrée individuelle d'une preuve photographique scellée dans `manifest.json` (Issue #2)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvidenceManifestEntry {
    pub strike_number: u8,
    pub filename: String,
    pub sha256: String,
    pub timestamp_utc: String,
    pub motif: String,
}

/// Manifeste d'incident complet signé Ed25519 (`manifest.json` + `manifest.json.sig` + `manifest.pub`)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvidenceManifest {
    pub version: String,
    pub attempt_id: u64,
    pub candidate_pseudonym_sha256: String,
    pub updated_at_utc: String,
    pub entries: Vec<EvidenceManifestEntry>,
}

/// Résultat de vérification autonome d'un dossier de preuves (Issue #2 & #14)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvidenceIntegrityReport {
    pub is_valid: bool,
    pub signature_valid: bool,
    pub verified_files: usize,
    pub tampered_files: Vec<String>,
    pub message: String,
}

/// Enregistre une capture webcam d'infraction comme preuve légale horodatée + met à jour le manifeste signé Ed25519
pub async fn sauvegarder_preuve_async<F>(
    app: &AppHandle,
    attempt_id: u64,
    candidate_id: &str,
    strike_number: u8,
    image_base64: &str,
    motif: &str,
    sign_fn: F,
) -> Result<String, ProctorError>
where
    F: FnOnce(&[u8]) -> (String, String),
{
    tracing::warn!(
        attempt_id = attempt_id,
        strike = strike_number,
        motif = %motif,
        "ENREGISTREMENT PREUVE D'INFRACTION (ASYNC SNAPSHOT AUDIT TRAIL)"
    );

    let app_data_dir = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("./evidence"));
    let evidence_dir = app_data_dir.join("evidence").join(attempt_id.to_string());

    tokio::fs::create_dir_all(&evidence_dir)
        .await
        .map_err(|e| ProctorError::EvidenceStorageError(format!("Erreur create_dir_all: {}", e)))?;

    let clean_base64 = if let Some(idx) = image_base64.find(',') {
        &image_base64[idx + 1..]
    } else {
        image_base64
    };

    let image_bytes = STANDARD
        .decode(clean_base64.trim())
        .map_err(|e| ProctorError::EvidenceStorageError(format!("Erreur decodage base64: {}", e)))?;

    let now_utc = chrono::Utc::now();
    let timestamp = now_utc.format("%Y%m%d_%H%M%S").to_string();
    let timestamp_iso = now_utc.to_rfc3339();
    let filename = format!("strike_{}_{}.jpg", strike_number, timestamp);
    let file_path = evidence_dir.join(&filename);

    // Calcul de l'empreinte cryptographique SHA-256 en mémoire vive avant écriture disque
    let hash_hex = format!("{:x}", Sha256::digest(&image_bytes));
    let sha_filename = format!("strike_{}_{}.sha256", strike_number, timestamp);
    let sha_path = evidence_dir.join(&sha_filename);

    // Pseudonymisation RGPD de l'identifiant candidat dans le manifeste
    let candidate_pseudonym = format!("{:x}", Sha256::digest(candidate_id.as_bytes()));

    // Lecture éventuelle du manifeste existant pour ajout atomique
    let manifest_path = evidence_dir.join("manifest.json");
    let mut manifest = match tokio::fs::read_to_string(&manifest_path).await {
        Ok(raw) => serde_json::from_str::<EvidenceManifest>(&raw).unwrap_or(EvidenceManifest {
            version: "1.0".into(),
            attempt_id,
            candidate_pseudonym_sha256: candidate_pseudonym.clone(),
            updated_at_utc: timestamp_iso.clone(),
            entries: Vec::new(),
        }),
        Err(_) => EvidenceManifest {
            version: "1.0".into(),
            attempt_id,
            candidate_pseudonym_sha256: candidate_pseudonym,
            updated_at_utc: timestamp_iso.clone(),
            entries: Vec::new(),
        },
    };

    manifest.updated_at_utc = timestamp_iso.clone();
    manifest.entries.push(EvidenceManifestEntry {
        strike_number,
        filename: filename.clone(),
        sha256: hash_hex.clone(),
        timestamp_utc: timestamp_iso,
        motif: motif.to_string(),
    });

    let manifest_bytes = serde_json::to_vec_pretty(&manifest)
        .map_err(|e| ProctorError::EvidenceStorageError(format!("Sérialisation manifeste: {}", e)))?;

    // Signature asymétrique Ed25519 du manifeste (Issue #14)
    let (sig_b64, pub_b64) = sign_fn(&manifest_bytes);
    let sig_path = evidence_dir.join("manifest.json.sig");
    let pub_path = evidence_dir.join("manifest.pub");

    // Écritures asynchrones concurrentes
    let write_image = tokio::fs::write(&file_path, &image_bytes);
    let write_sha = tokio::fs::write(&sha_path, format!("{}  {}\n", hash_hex, filename));
    let write_manifest = tokio::fs::write(&manifest_path, &manifest_bytes);
    let write_sig = tokio::fs::write(&sig_path, sig_b64.as_bytes());
    let write_pub = tokio::fs::write(&pub_path, pub_b64.as_bytes());

    tokio::try_join!(write_image, write_sha, write_manifest, write_sig, write_pub)
        .map_err(|e| ProctorError::EvidenceStorageError(format!("Erreur écriture async: {}", e)))?;

    tracing::info!(
        path = ?file_path,
        sha256 = %hash_hex,
        "Preuve sauvegardée et manifeste scellé SHA-256 + Ed25519 avec succès."
    );

    // Masquage du chemin absolu C:\Users\... (CWE-209)
    let relative_identifier = format!("evidence/{}/{}", attempt_id, filename);
    Ok(relative_identifier)
}

/// Vérifie de manière autonome l'intégrité SHA-256 et la signature Ed25519 d'un dossier de preuves (Issue #2 & #14)
pub async fn verifier_integrite_dossier_preuves(
    app: &AppHandle,
    attempt_id: u64,
) -> Result<EvidenceIntegrityReport, ProctorError> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("./evidence"));
    let evidence_dir = app_data_dir.join("evidence").join(attempt_id.to_string());

    let manifest_bytes = tokio::fs::read(evidence_dir.join("manifest.json"))
        .await
        .map_err(|_| ProctorError::EvidenceStorageError("Manifeste de preuves introuvable".into()))?;
    let sig_b64 = tokio::fs::read_to_string(evidence_dir.join("manifest.json.sig"))
        .await
        .map_err(|_| ProctorError::EvidenceStorageError("Signature Ed25519 introuvable".into()))?;
    let pub_b64 = tokio::fs::read_to_string(evidence_dir.join("manifest.pub"))
        .await
        .map_err(|_| ProctorError::EvidenceStorageError("Clé publique Ed25519 introuvable".into()))?;

    let signature_valid = verify_ed25519_manifest(&manifest_bytes, &sig_b64, &pub_b64)
        .map_err(ProctorError::EvidenceStorageError)?;

    let manifest: EvidenceManifest = serde_json::from_slice(&manifest_bytes)
        .map_err(|_| ProctorError::EvidenceStorageError("Manifeste JSON corrompu".into()))?;

    let mut verified_files = 0usize;
    let mut tampered_files = Vec::new();

    for entry in &manifest.entries {
        // Garde anti Path Traversal (CWE-22) : seul le nom de fichier simple est autorisé
        if entry.filename.contains("..") || entry.filename.contains('/') || entry.filename.contains('\\') {
            tampered_files.push(entry.filename.clone());
            continue;
        }
        let target = evidence_dir.join(&entry.filename);
        match tokio::fs::read(&target).await {
            Ok(bytes) => {
                let actual = format!("{:x}", Sha256::digest(&bytes));
                if constant_time_eq_str(&actual, &entry.sha256) {
                    verified_files += 1;
                } else {
                    tampered_files.push(entry.filename.clone());
                }
            }
            Err(_) => {
                tampered_files.push(entry.filename.clone());
            }
        }
    }

    let is_valid = signature_valid && tampered_files.is_empty();
    let message = if is_valid {
        format!(
            "Intégrité certifiée : signature Ed25519 valide et {} preuve(s) SHA-256 intacte(s).",
            verified_files
        )
    } else if !signature_valid {
        "ALERTE : La signature Ed25519 du manifeste est invalide (falsification détectée).".into()
    } else {
        format!(
            "ALERTE : {} fichier(s) de preuve altéré(s) ou manquant(s).",
            tampered_files.len()
        )
    };

    Ok(EvidenceIntegrityReport {
        is_valid,
        signature_valid,
        verified_files,
        tampered_files,
        message,
    })
}
