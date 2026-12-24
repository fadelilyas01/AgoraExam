#![forbid(unsafe_code)]

pub mod audio;
pub mod config_file;
pub mod error;
pub mod evidence;
pub mod kiosk;
pub mod models;
pub mod moodle;
pub mod policy_loader;
pub mod process_guard;
pub mod sandbox;
pub mod security;
pub mod state;
pub mod vault;

use config_file::SignedAgoraExamConfig;
use error::ProctorError;
use evidence::EvidenceIntegrityReport;
use kiosk::OsDiagnosticReport;
use models::{
    ExamMetadata, HardwareCheckResult, InfractionResult, ProcessAuditResult,
    ProctorAlertNotification, SealedReceiptResult, StrikeNotification,
};
use policy_loader::DsiPolicyPublicView;
use security::SecurityPostureReport;
use state::ExamState;
use std::collections::HashMap;
use std::path::PathBuf;
use tauri::{AppHandle, Emitter, Manager, WindowEvent};

// -----------------------------------------------------------------------------
// Commandes Tauri Invoquées depuis le Frontend React
// -----------------------------------------------------------------------------

/// Diagnostique le matériel d'affichage (Anti-Dual Monitor)
#[tauri::command]
#[tracing::instrument(skip(app))]
async fn verifier_materiel(app: AppHandle) -> Result<HardwareCheckResult, ProctorError> {
    kiosk::verifier_ecrans_physiques(&app)
}

/// Audite les processus actifs (liste noire + moteurs de scripts + chemins utilisateur suspects + VM)
#[tauri::command]
async fn verifier_processus_interdits() -> Result<ProcessAuditResult, ProctorError> {
    let report = tokio::task::spawn_blocking(process_guard::auditer_programmes_independants)
        .await
        .map_err(|_| ProctorError::WindowError)?;

    Ok(ProcessAuditResult {
        is_clean: report.is_clean,
        detected_apps: report
            .blocked_processes
            .into_iter()
            .map(|p| format!("{} ({})", p.name, p.reason))
            .collect(),
        vm_suspected: report.vm_suspected,
        message: report.message,
    })
}

/// Ferme proprement les applications incompatibles avec l'accord explicite de l'étudiant (UX 1-clic Mac/Windows)
#[tauri::command]
async fn fermer_processus_incompatibles() -> Result<usize, ProctorError> {
    tokio::task::spawn_blocking(process_guard::fermer_applications_incompatibles)
        .await
        .map_err(|_| ProctorError::WindowError)
}

/// Évalue la posture anti-intrusion complète : Proxy MITM, VM, Horloge monotonique et Empreinte Binaire
#[tauri::command]
async fn verifier_posture_securite(
    state: tauri::State<'_, ExamState>,
) -> Result<SecurityPostureReport, ProctorError> {
    let boot_instant = state.boot_instant;
    let boot_utc = state.start_time;
    let binary_sha256 = state.binary_sha256.clone();

    let process_audit = tokio::task::spawn_blocking(kiosk::auditer_processus_systeme)
        .await
        .map_err(|_| ProctorError::WindowError)?;

    let vm_report = tokio::task::spawn_blocking(move || {
        sandbox::inspecter_environnement_virtuel(process_audit.vm_suspected)
    })
    .await
    .map_err(|_| ProctorError::WindowError)?;

    Ok(security::evaluer_posture_securite(
        boot_instant,
        boot_utc,
        vm_report.detected,
        &binary_sha256,
    ))
}

/// Charge et vérifie un fichier de configuration signé .agoraexam (modèle .seb sans serveur distant)
#[tauri::command]
async fn charger_config_signee(
    state: tauri::State<'_, ExamState>,
    signed_config: SignedAgoraExamConfig,
) -> Result<String, ProctorError> {
    let is_valid = config_file::verifier_config_signee(&signed_config)
        .map_err(|e| ProctorError::ReceiptSerializationError(e))?;

    if !is_valid {
        return Err(ProctorError::ReceiptSerializationError(
            "Signature Ed25519 du fichier .agoraexam invalide".to_string(),
        ));
    }

    // Contrôle de la fenêtre horaire d'ouverture / fermeture définie par l'administrateur
    config_file::verifier_fenetre_horaire(&signed_config.payload, chrono::Utc::now())
        .map_err(|e| ProctorError::ReceiptSerializationError(e))?;

    let safe_url = moodle::valider_url_moodle_avec_dns(&signed_config.payload.allowed_moodle_url).await?;

    if let Some(pin_hash) = signed_config.payload.proctor_pin_argon2_hash.clone() {
        if !pin_hash.trim().is_empty() {
            state.set_proctor_pin_hash(pin_hash);
        }
    }

    state.set_exam_access_code_hash(signed_config.payload.access_code_hash.clone());

    let meta = ExamMetadata {
        institution: signed_config.payload.institution.clone(),
        exam_code: signed_config.payload.exam_code.clone(),
        exam_title: signed_config.payload.exam_title.clone(),
        candidate_id: state.session_id.clone(),
        total_questions: 8,
    };

    if let Ok(mut m) = state.metadata.write() {
        *m = meta;
    }
    if let Ok(mut p) = state.policy.write() {
        *p = signed_config.payload.policy.clone();
    }

    // Issue #21 : Enregistrer la liste blanche stricte des domaines autorisés
    let mut domains: Vec<String> = Vec::new();
    if let Ok(parsed) = reqwest::Url::parse(&safe_url) {
        if let Some(h) = parsed.host_str() {
            domains.push(h.to_lowercase());
        }
    }
    for extra in &signed_config.payload.allowed_extra_urls {
        if let Ok(parsed) = reqwest::Url::parse(extra.trim()) {
            if let Some(h) = parsed.host_str() {
                domains.push(h.to_lowercase());
            }
        }
    }
    state.set_allowed_domains(domains);

    let config_key = config_file::calculer_config_key_hash(
        &safe_url,
        &signed_config.payload,
        &state.binary_sha256,
    );

    Ok(config_key)
}

/// Verrouille l'application en mode Kiosk, capture la baseline processus Zero-Trust et purge le presse-papier
#[tauri::command]
#[tracing::instrument(skip(app, state))]
async fn verrouiller_examen(
    app: AppHandle,
    state: tauri::State<'_, ExamState>,
) -> Result<(), ProctorError> {
    state.capture_process_baseline();
    state.set_locked(true);
    kiosk::appliquer_confinement_fenetre(&app)?;
    kiosk::purger_presse_papier(&app);
    tracing::info!("Examen démarré : Mode Kiosk renforcé, baseline processus capturée et watchdog actif.");
    Ok(())
}

/// Initialise la session d'examen et stocke le token Moodle sous séquestre sécurisé (CWE-312 & CWE-918)
#[tauri::command]
#[tracing::instrument(skip(state, wstoken, proctor_pin_hash))]
async fn initialiser_session_examen(
    state: tauri::State<'_, ExamState>,
    moodle_url: String,
    wstoken: String,
    attempt_id: u64,
    policy: String,
    metadata: Option<ExamMetadata>,
    proctor_pin_hash: Option<String>,
) -> Result<String, ProctorError> {
    if let Some(hash) = proctor_pin_hash {
        if !hash.trim().is_empty() {
            state.set_proctor_pin_hash(hash);
        }
    }

    let clean_url = moodle_url.trim();
    if clean_url.is_empty() {
        if let Some(meta) = metadata {
            if let Ok(mut m) = state.metadata.write() {
                *m = meta;
            }
        }
        return Ok("Session locale initialisée sans rattachement LMS".into());
    }

    // Validation syntaxique + résolution DNS anti-SSRF
    let safe_url = moodle::valider_url_moodle_avec_dns(clean_url).await?;
    state.init_session(safe_url, wstoken, attempt_id, policy, metadata);

    tracing::info!(
        attempt_id = attempt_id,
        "Session Moodle sous séquestre Rust configurée."
    );
    Ok("Session sécurisée Moodle initialisée avec succès".into())
}

/// Purge le presse-papier du système d'exploitation nativement
#[tauri::command]
#[tracing::instrument(skip(app))]
async fn vider_presse_papier(app: AppHandle) -> Result<(), ProctorError> {
    kiosk::purger_presse_papier(&app);
    Ok(())
}

/// Enregistre une capture webcam d'infraction comme preuve légale horodatée (Async I/O non-bloquant)
#[tauri::command]
#[tracing::instrument(skip(app, state, image_base64))]
async fn enregistrer_preuve(
    app: AppHandle,
    state: tauri::State<'_, ExamState>,
    attempt_id: u64,
    strike_number: u8,
    image_base64: String,
    motif: String,
) -> Result<String, ProctorError> {
    let candidate_id = state.get_metadata().candidate_id;
    evidence::sauvegarder_preuve_async(
        &app,
        attempt_id,
        &candidate_id,
        strike_number,
        &image_base64,
        &motif,
        |bytes| state.sign_payload(bytes),
    )
    .await
}

/// Enregistre une infraction de manière souveraine dans Rust (Authoritative Strike Engine)
#[tauri::command]
#[tracing::instrument(skip(app, state, image_base64))]
async fn enregistrer_infraction(
    app: AppHandle,
    state: tauri::State<'_, ExamState>,
    motif: String,
    image_base64: Option<String>,
) -> Result<InfractionResult, ProctorError> {
    let attempt_id = state.get_attempt_id();
    let candidate_id = state.get_metadata().candidate_id;
    let current_strike_peek = state.get_strikes() + 1;

    let evidence_path = if let Some(img) = image_base64 {
        evidence::sauvegarder_preuve_async(
            &app,
            attempt_id,
            &candidate_id,
            current_strike_peek,
            &img,
            &motif,
            |bytes| state.sign_payload(bytes),
        )
        .await
        .ok()
    } else {
        None
    };

    let (strike_number, is_proctor_alert, is_expelled) =
        state.record_infraction(&motif, evidence_path.clone());

    tracing::warn!(
        attempt_id = attempt_id,
        strike = strike_number,
        motif = %motif,
        is_expelled = is_expelled,
        is_proctor_alert = is_proctor_alert,
        "Infraction enregistrée souverainement par le moteur Rust"
    );

    let notification = StrikeNotification {
        strike_number,
        max_strikes: 3,
        reason: motif.clone(),
        timestamp: chrono::Utc::now().to_rfc3339(),
    };

    let _ = app.emit("strike_detected", &notification);

    if is_proctor_alert {
        let alert = ProctorAlertNotification {
            attempt_id,
            strike_number,
            reason: motif.clone(),
            evidence_path: evidence_path.clone(),
            timestamp: chrono::Utc::now().to_rfc3339(),
            status: "flagged_for_human_review".to_string(),
        };
        let _ = app.emit("proctor_alert", &alert);
    }

    if is_expelled {
        if let Some(vault) = state.get_moodle_vault() {
            let _ = moodle::expulser_avec_retry(
                &state.http_client,
                &vault.safe_url,
                &vault.wstoken,
                vault.attempt_id,
            )
            .await;
        }

        state.set_locked(false);
        let _ = app.emit(
            "exam_terminated",
            "Examen clôturé pour infraction répétée (Mode Strict)",
        );
    }

    Ok(InfractionResult {
        strike_number,
        max_strikes: 3,
        reason: motif,
        is_expelled,
        is_proctor_alert,
        evidence_path,
        timestamp: chrono::Utc::now().to_rfc3339(),
    })
}

/// Commande de clôture d'urgence Moodle utilisant en priorité le séquestre sécurisé Rust
#[tauri::command]
#[tracing::instrument(skip(app, state, wstoken))]
async fn expulser_etudiant(
    app: AppHandle,
    state: tauri::State<'_, ExamState>,
    moodle_url: Option<String>,
    wstoken: Option<String>,
    attempt_id: Option<u64>,
    motif: String,
) -> Result<String, ProctorError> {
    tracing::error!(
        motif = %motif,
        "EXPULSION ÉTUDIANT DÉCLENCHÉE - Clôture immédiate sur Moodle"
    );

    let (safe_url, token, att_id) = if let Some(vault) = state.get_moodle_vault() {
        (vault.safe_url.clone(), vault.wstoken.clone(), vault.attempt_id)
    } else if let (Some(url), Some(tok), Some(att)) = (moodle_url, wstoken, attempt_id) {
        let clean_url = moodle::valider_url_moodle_avec_dns(&url).await?;
        (clean_url, tok, att)
    } else {
        return Err(ProctorError::NoActiveMoodleSession);
    };

    moodle::expulser_avec_retry(&state.http_client, &safe_url, &token, att_id).await?;

    state.set_locked(false);
    let _ = app.emit("exam_terminated", "Examen clôturé pour infraction répétée");
    app.exit(0);

    Ok("Examen soumis et clôturé sur Moodle avec succès".into())
}

/// Signale un avertissement de télésurveillance (Strike 1 ou 2)
#[tauri::command]
#[tracing::instrument(skip(app))]
async fn signaler_avertissement(
    app: AppHandle,
    attempt_id: u64,
    strike_count: u8,
    motif: String,
) -> Result<(), ProctorError> {
    tracing::warn!(
        attempt_id = attempt_id,
        strike = strike_count,
        motif = %motif,
        "Avertissement de télésurveillance enregistré"
    );

    let notification = StrikeNotification {
        strike_number: strike_count,
        max_strikes: 3,
        reason: motif,
        timestamp: chrono::Utc::now().to_rfc3339(),
    };

    app.emit("strike_detected", &notification)
        .map_err(|_| ProctorError::WindowError)?;

    Ok(())
}

/// Alerte un surveillant humain sans expulser l'étudiant (Conforme RGPD & Human-in-the-Loop)
#[tauri::command]
#[tracing::instrument(skip(app))]
async fn alerter_surveillant(
    app: AppHandle,
    attempt_id: u64,
    strike_count: u8,
    motif: String,
    evidence_path: Option<String>,
) -> Result<(), ProctorError> {
    tracing::warn!(
        attempt_id = attempt_id,
        strike = strike_count,
        motif = %motif,
        "ALERTE SURVEILLANT HUMAIN ENVOYÉE (Human-in-the-Loop)"
    );

    let notification = ProctorAlertNotification {
        attempt_id,
        strike_number: strike_count,
        reason: motif,
        evidence_path,
        timestamp: chrono::Utc::now().to_rfc3339(),
        status: "flagged_for_human_review".to_string(),
    };

    app.emit("proctor_alert", &notification)
        .map_err(|_| ProctorError::WindowError)?;

    Ok(())
}

/// Scelle cryptographiquement les résultats (SHA-256 + Signature asymétrique Ed25519) dans Rust
#[tauri::command]
#[tracing::instrument(skip(app, state, answers))]
async fn sceller_resultats_examen(
    app: AppHandle,
    state: tauri::State<'_, ExamState>,
    answers: HashMap<String, String>,
    student_observation: String,
) -> Result<SealedReceiptResult, ProctorError> {
    use sha2::{Digest, Sha256};

    let attempt_id = state.get_attempt_id();
    let strikes_count = state.get_strikes();
    let policy_applied = state.get_policy();
    let meta = state.get_metadata();
    let now = chrono::Utc::now();
    let timestamp_iso = now.to_rfc3339();

    let clean_obs = if student_observation.trim().is_empty() {
        "Aucune observation signalée par le candidat".to_string()
    } else {
        student_observation.trim().to_string()
    };

    let receipt_canonical_json = serde_json::json!({
        "certification": "AgoraExam Academic Integrity Official Receipt",
        "protocolVersion": "3.1-AntiTamper-Ed25519",
        "sessionId": state.session_id,
        "binarySha256": state.binary_sha256,
        "auditChainHead": state.get_audit_chain_head(),
        "institution": meta.institution,
        "exam": {
            "code": meta.exam_code,
            "title": meta.exam_title,
            "attemptId": attempt_id,
        },
        "candidate": {
            "id": meta.candidate_id,
            "confinementStatus": "Confinement natif vérifié",
        },
        "submission": {
            "timestamp": timestamp_iso,
            "formattedDate": now.format("%d/%m/%Y %H:%M:%S UTC").to_string(),
            "questionsAnswered": answers.len(),
            "totalQuestions": meta.total_questions,
            "answersSummary": answers,
            "strikesCount": strikes_count,
            "policyApplied": policy_applied,
            "flaggedForProctorReview": strikes_count >= 3,
            "studentObservation": clean_obs,
        }
    });

    let raw_bytes = serde_json::to_vec(&receipt_canonical_json)
        .map_err(|e| ProctorError::ReceiptSerializationError(e.to_string()))?;

    let seal_digest = format!("{:x}", Sha256::digest(&raw_bytes));
    let (ed25519_signature, ed25519_public_key) = state.sign_payload(&raw_bytes);

    let app_data_dir = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("./evidence"));
    let exam_evidence_dir = app_data_dir.join("evidence").join(attempt_id.to_string());

    tokio::fs::create_dir_all(&exam_evidence_dir)
        .await
        .map_err(|e| ProctorError::EvidenceStorageError(format!("Création dossier impossible: {}", e)))?;

    let receipt_file = exam_evidence_dir.join(format!("official_receipt_{}.json", attempt_id));
    let sig_file = exam_evidence_dir.join(format!("official_receipt_{}.sig", attempt_id));

    let sig_manifest = format!(
        "sha256: {}\ned25519_sig: {}\ned25519_pub: {}\n",
        seal_digest, ed25519_signature, ed25519_public_key
    );

    tokio::try_join!(
        tokio::fs::write(&receipt_file, &raw_bytes),
        tokio::fs::write(&sig_file, sig_manifest)
    )
    .map_err(|e| ProctorError::EvidenceStorageError(format!("Écriture du reçu impossible: {}", e)))?;

    let relative_path = format!(
        "evidence/{}/official_receipt_{}.json",
        attempt_id, attempt_id
    );

    Ok(SealedReceiptResult {
        seal_digest,
        ed25519_signature,
        ed25519_public_key,
        binary_sha256: state.binary_sha256.clone(),
        audit_chain_head: state.get_audit_chain_head(),
        session_id: state.session_id.clone(),
        attempt_id,
        timestamp: timestamp_iso,
        strikes_count,
        policy_applied,
        total_questions: meta.total_questions,
        answers_summary: answers,
        student_observation: clean_obs,
        confinement_status: "Confinement natif vérifié".into(),
        receipt_file_path: Some(relative_path),
    })
}

/// Retourne la politique DSI (GPO/MDM) chargée au démarrage sans exposer de secret (Issue #20)
#[tauri::command]
async fn charger_politique_dsi(
    state: tauri::State<'_, ExamState>,
) -> Result<Option<DsiPolicyPublicView>, ProctorError> {
    Ok(state.dsi_policy.read().ok().and_then(|g| g.clone()))
}

/// Valide qu'une URL de navigation WebView appartient strictement à la liste blanche de l'épreuve (Issue #21)
#[tauri::command]
async fn valider_navigation_url(
    state: tauri::State<'_, ExamState>,
    url: String,
) -> Result<bool, ProctorError> {
    Ok(state.is_navigation_url_allowed(&url))
}

/// Vérifie de manière autonome l'intégrité SHA-256 et Ed25519 d'un dossier de preuves (Issue #2 & #14)
#[tauri::command]
async fn verifier_integrite_preuves(
    app: AppHandle,
    state: tauri::State<'_, ExamState>,
    attempt_id: Option<u64>,
) -> Result<EvidenceIntegrityReport, ProctorError> {
    let target_attempt = attempt_id.filter(|id| *id > 0).unwrap_or_else(|| state.get_attempt_id());
    evidence::verifier_integrite_dossier_preuves(&app, target_attempt).await
}

/// Démarre le moniteur acoustique natif CPAL en arrière-plan (Issue #15 — Privacy-by-Design)
#[tauri::command]
async fn demarrer_surveillance_audio_native(
    app: AppHandle,
    state: tauri::State<'_, ExamState>,
) -> Result<bool, ProctorError> {
    let flag = state.audio_monitor_active.clone();
    audio::demarrer_moniteur_audio_natif(app, flag)
        .map_err(ProctorError::EvidenceStorageError)
}

/// Arrête proprement le moniteur acoustique natif CPAL (Issue #15)
#[tauri::command]
async fn arreter_surveillance_audio_native(
    state: tauri::State<'_, ExamState>,
) -> Result<(), ProctorError> {
    state
        .audio_monitor_active
        .store(false, std::sync::atomic::Ordering::SeqCst);
    Ok(())
}

/// Arbitrage humain local authentifié par PIN Argon2id (Issue #1 & #14 — zéro serveur distant)
#[tauri::command]
#[tracing::instrument(skip(app, state, pin))]
async fn arbitrer_infraction_surveillant(
    app: AppHandle,
    state: tauri::State<'_, ExamState>,
    pin: String,
    action: String,
    note: String,
) -> Result<(u8, bool), ProctorError> {
    if let Err(remaining) = state.check_pin_rate_limit() {
        return Err(ProctorError::PinRateLimitExceeded(remaining));
    }

    let expected_hash = state
        .get_proctor_pin_hash()
        .ok_or(ProctorError::ProctorPinNotConfigured)?;

    let is_valid = kiosk::verifier_pin_argon2id(&pin, &expected_hash);
    match state.record_pin_result(is_valid) {
        Ok(true) => {}
        Ok(false) => {
            return Err(ProctorError::ReceiptSerializationError(
                "Code PIN surveillant incorrect".into(),
            ));
        }
        Err(lockout_secs) => return Err(ProctorError::PinRateLimitExceeded(lockout_secs)),
    }

    let (new_strikes, expelled) = state
        .apply_proctor_arbitration(&action, &note)
        .map_err(ProctorError::ReceiptSerializationError)?;

    // Persistance chiffrée AES-256-GCM dans le coffre-fort local (app_data_dir/vault.enc)
    let entries_snapshot = state
        .vault_entries
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default();
    let app_data_dir = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("./evidence"));
    let vault_path = app_data_dir.join("vault.enc");
    let _ = vault::write_encrypted_vault(&vault_path, &state.vault_key, &entries_snapshot).await;

    if expelled {
        if let Some(moodle_vault) = state.get_moodle_vault() {
            let _ = moodle::expulser_avec_retry(
                &state.http_client,
                &moodle_vault.safe_url,
                &moodle_vault.wstoken,
                moodle_vault.attempt_id,
            )
            .await;
        }
        state.set_locked(false);
        let _ = app.emit(
            "exam_terminated",
            "Examen clôturé par décision d'arbitrage du surveillant",
        );
    }

    Ok((new_strikes, expelled))
}

/// Retourne l'auto-diagnostic pré-vol OS (droits disque, reprise après panne, macOS/Windows — Issue #25)
#[tauri::command]
async fn diagnostiquer_environnement_os(app: AppHandle) -> Result<OsDiagnosticReport, ProctorError> {
    Ok(kiosk::diagnostiquer_environnement_os(&app).await)
}

/// Restaure proprement le bureau OS (sortie Kiosk, barre des tâches, arrêt audio — Issue #25)
#[tauri::command]
async fn restaurer_bureau_os(
    app: AppHandle,
    state: tauri::State<'_, ExamState>,
) -> Result<(), ProctorError> {
    kiosk::restaurer_environnement_os(&app, &state);
    Ok(())
}

/// Retourne le contenu d'un fichier .agoraexam ou lien agoraexam:// reçu au lancement OS (double-clic / deep-link)
#[tauri::command]
async fn recuperer_lancement_initial(
    state: tauri::State<'_, ExamState>,
) -> Result<Option<String>, ProctorError> {
    let arg = state.initial_launch_arg.read().ok().and_then(|g| g.clone());
    let Some(raw) = arg else {
        return Ok(None);
    };

    if raw.starts_with("agoraexam://") {
        return Ok(Some(raw));
    }

    if raw.to_lowercase().ends_with(".agoraexam") {
        let content = tokio::fs::read_to_string(&raw)
            .await
            .map_err(|e| ProctorError::EvidenceStorageError(format!("Lecture .agoraexam impossible: {}", e)))?;
        return Ok(Some(content));
    }

    Ok(None)
}

/// Sauvegarde sur disque un snapshot de reprise après panne batterie / crash (avec empreinte SHA-256)
#[tauri::command]
async fn sauvegarder_etat_reprise(
    app: AppHandle,
    snapshot_json: String,
) -> Result<(), ProctorError> {
    use sha2::{Digest, Sha256};

    let app_data_dir = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("./evidence"));
    let recovery_dir = app_data_dir.join("recovery");
    tokio::fs::create_dir_all(&recovery_dir)
        .await
        .map_err(|e| ProctorError::EvidenceStorageError(e.to_string()))?;

    let digest = format!("{:x}", Sha256::digest(snapshot_json.as_bytes()));
    let envelope = serde_json::json!({
        "savedAt": chrono::Utc::now().to_rfc3339(),
        "sha256": digest,
        "payload": snapshot_json,
    });
    let bytes = serde_json::to_vec(&envelope)
        .map_err(|e| ProctorError::ReceiptSerializationError(e.to_string()))?;

    tokio::fs::write(recovery_dir.join("session_recovery.json"), bytes)
        .await
        .map_err(|e| ProctorError::EvidenceStorageError(e.to_string()))?;

    Ok(())
}

/// Charge et vérifie l'intégrité du snapshot de reprise après panne batterie / crash
#[tauri::command]
async fn charger_etat_reprise(app: AppHandle) -> Result<Option<String>, ProctorError> {
    use sha2::{Digest, Sha256};

    let app_data_dir = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("./evidence"));
    let recovery_file = app_data_dir.join("recovery").join("session_recovery.json");

    let Ok(bytes) = tokio::fs::read(&recovery_file).await else {
        return Ok(None);
    };

    let Ok(parsed) = serde_json::from_slice::<serde_json::Value>(&bytes) else {
        return Ok(None);
    };

    let (Some(expected_sha), Some(payload)) = (
        parsed.get("sha256").and_then(|v| v.as_str()),
        parsed.get("payload").and_then(|v| v.as_str()),
    ) else {
        return Ok(None);
    };

    let computed = format!("{:x}", Sha256::digest(payload.as_bytes()));
    if computed != expected_sha {
        tracing::warn!("Snapshot de reprise altéré ou corrompu : ignoré (Fail-Secure).");
        return Ok(None);
    }

    Ok(Some(payload.to_string()))
}

/// Supprime proprement le snapshot de reprise une fois la copie remise
#[tauri::command]
async fn effacer_etat_reprise(app: AppHandle) -> Result<(), ProctorError> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("./evidence"));
    let recovery_file = app_data_dir.join("recovery").join("session_recovery.json");
    let _ = tokio::fs::remove_file(recovery_file).await;
    Ok(())
}

/// Vérifie le code d'accès candidat configuré par l'administrateur (temps constant + rate-limiting CWE-307)
#[tauri::command]
#[tracing::instrument(skip(state, code, expected_hash))]
async fn verifier_code_acces_examen(
    state: tauri::State<'_, ExamState>,
    code: String,
    expected_hash: Option<String>,
) -> Result<bool, ProctorError> {
    if let Err(remaining) = state.check_pin_rate_limit() {
        return Err(ProctorError::PinRateLimitExceeded(remaining));
    }

    let hash_to_check = state
        .get_exam_access_code_hash()
        .or(expected_hash)
        .filter(|h| !h.trim().is_empty());

    let Some(target) = hash_to_check else {
        state.mark_exam_access_unlocked();
        return Ok(true);
    };

    let is_valid = config_file::verifier_code_acces_candidat(&code, &target);
    if is_valid {
        state.mark_exam_access_unlocked();
    }

    match state.record_pin_result(is_valid) {
        Ok(valid) => Ok(valid),
        Err(lockout_secs) => Err(ProctorError::PinRateLimitExceeded(lockout_secs)),
    }
}

/// Vérifie cryptographiquement le code PIN surveillant via Argon2id + Rate-Limiting natif (CWE-307)
#[tauri::command]
#[tracing::instrument(skip(state, pin))]
async fn verifier_pin_surveillant(
    state: tauri::State<'_, ExamState>,
    pin: String,
) -> Result<bool, ProctorError> {
    if let Err(remaining) = state.check_pin_rate_limit() {
        return Err(ProctorError::PinRateLimitExceeded(remaining));
    }

    let expected_hash = state
        .get_proctor_pin_hash()
        .ok_or(ProctorError::ProctorPinNotConfigured)?;

    let is_valid = kiosk::verifier_pin_argon2id(&pin, &expected_hash);

    match state.record_pin_result(is_valid) {
        Ok(valid) => Ok(valid),
        Err(lockout_secs) => Err(ProctorError::PinRateLimitExceeded(lockout_secs)),
    }
}

// -----------------------------------------------------------------------------
// Point d'Entrée Principal & Runtime Tauri
// -----------------------------------------------------------------------------
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(ExamState::default())
        .invoke_handler(tauri::generate_handler![
            verifier_materiel,
            verifier_processus_interdits,
            fermer_processus_incompatibles,
            verifier_posture_securite,
            charger_config_signee,
            verrouiller_examen,
            initialiser_session_examen,
            vider_presse_papier,
            enregistrer_preuve,
            enregistrer_infraction,
            expulser_etudiant,
            signaler_avertissement,
            alerter_surveillant,
            sceller_resultats_examen,
            verifier_pin_surveillant,
            verifier_code_acces_examen,
            recuperer_lancement_initial,
            charger_politique_dsi,
            valider_navigation_url,
            verifier_integrite_preuves,
            demarrer_surveillance_audio_native,
            arreter_surveillance_audio_native,
            arbitrer_infraction_surveillant,
            diagnostiquer_environnement_os,
            restaurer_bureau_os,
            sauvegarder_etat_reprise,
            charger_etat_reprise,
            effacer_etat_reprise
        ])
        .setup(|app| {
            // Issue #20 : Chargement automatique d'une politique DSI locale (GPO/MDM) si présente
            if let Some(dsi) = policy_loader::load_system_dsi_policy() {
                let state = app.state::<ExamState>();
                if let Some(ref pin_hash) = dsi.proctor_pin_argon2_hash {
                    if !pin_hash.trim().is_empty() {
                        state.set_proctor_pin_hash(pin_hash.clone());
                    }
                }
                if let Some(ref pol) = dsi.default_policy {
                    if let Ok(mut p) = state.policy.write() {
                        *p = pol.clone();
                    }
                }
                if !dsi.allowed_domains.is_empty() {
                    state.set_allowed_domains(dsi.allowed_domains.clone());
                }
                let public_view = DsiPolicyPublicView::from(&dsi);
                if let Ok(mut guard) = state.dsi_policy.write() {
                    *guard = Some(public_view);
                };
            }

            // Capture d'un fichier .agoraexam ou d'un lien agoraexam:// passé au lancement OS
            if let Some(launch_arg) = std::env::args().skip(1).find(|a| {
                a.starts_with("agoraexam://") || a.to_lowercase().ends_with(".agoraexam")
            }) {
                if let Ok(mut guard) = app.state::<ExamState>().initial_launch_arg.write() {
                    *guard = Some(launch_arg);
                }
            }
            if let Some(main_window) = app.get_webview_window("main") {
                let _ = main_window.set_focus();
                tracing::info!("Application AgoraExam initialisée.");
            }

            let app_handle = app.handle().clone();
            let rx = app.state::<ExamState>().watchdog_receiver.clone();
            kiosk::demarrer_watchdog_kiosk(app_handle, rx);

            Ok(())
        })
        .on_page_load(|webview, payload| {
            let app_handle = webview.app_handle();
            if let Some(state) = app_handle.try_state::<ExamState>() {
                if state.is_locked() {
                    let target_url = payload.url().as_str();
                    if !state.is_webview_url_permitted(target_url) {
                        tracing::error!(
                            url = %target_url,
                            "Navigation WebView non autorisée bloquée par le garde natif (Issue #24)."
                        );
                        let _ = webview.emit(
                            "security_violation",
                            "Tentative de navigation hors liste blanche bloquée",
                        );
                    }
                }
            }
        })
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                let app_handle = window.app_handle();
                let is_locked = app_handle
                    .try_state::<ExamState>()
                    .map(|state| state.is_locked())
                    .unwrap_or(false);

                if is_locked {
                    api.prevent_close();
                    tracing::warn!("Tentative de fermeture bloquée par le mode Kiosk.");
                    let _ = window.emit(
                        "security_violation",
                        "Fermeture interdite pendant l'examen",
                    );
                } else if let Some(state) = app_handle.try_state::<ExamState>() {
                    kiosk::restaurer_environnement_os(app_handle, &state);
                }
            }

            WindowEvent::Destroyed => {
                let app_handle = window.app_handle();
                if let Some(state) = app_handle.try_state::<ExamState>() {
                    kiosk::restaurer_environnement_os(app_handle, &state);
                }
            }

            WindowEvent::Focused(is_focused) => {
                let app_handle = window.app_handle();
                let is_locked = app_handle
                    .try_state::<ExamState>()
                    .map(|state| state.is_locked())
                    .unwrap_or(false);

                if is_locked && !is_focused {
                    tracing::warn!("Perte de focus détectée : purge presse-papier et recapture forcée.");
                    kiosk::purger_presse_papier(app_handle);
                    let _ = window.emit(
                        "window_focus_lost",
                        "Le candidat a quitté la fenêtre active",
                    );

                    let win = window.clone();
                    tauri::async_runtime::spawn(async move {
                        for _ in 0..3 {
                            let _ = win.unminimize();
                            let _ = win.set_always_on_top(true);
                            let _ = win.set_focus();
                            tokio::time::sleep(tokio::time::Duration::from_millis(80)).await;
                        }
                    });
                }
            }

            _ => {}
        });

    if let Err(err) = app.run(tauri::generate_context!()) {
        eprintln!("Erreur fatale lors de l'exécution d'AgoraExam : {err}");
        std::process::exit(1);
    }
}
