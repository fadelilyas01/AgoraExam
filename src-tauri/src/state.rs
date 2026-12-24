use crate::models::{ExamMetadata, InfractionRecord, MoodleSessionVault};
use crate::policy_loader::DsiPolicyPublicView;
use crate::process_guard::{DetectedProcessInfo, ProcessBaseline};
use crate::vault::{VaultAuditEntry, VaultSessionKey};
use ed25519_dalek::{Signature, Signer, SigningKey};
use rand::rngs::OsRng;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicU8, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, Instant};
use tokio::sync::watch;
use uuid::Uuid;

/// Gestionnaire de Rate-Limiting pour la saisie du code PIN surveillant (CWE-307)
#[derive(Debug, Default)]
pub struct PinRateLimiter {
    pub failed_attempts: u32,
    pub lockout_until: Option<Instant>,
}

/// État global thread-safe managé par le runtime Tauri
pub struct ExamState {
    /// Indique si le mode Kiosk renforcé est actuellement actif
    pub is_locked: AtomicBool,
    /// Compteur officiel faisant foi des avertissements/strikes (Source de vérité Rust)
    pub strikes: AtomicU8,
    /// Identifiant officiel de la tentative d'examen Moodle
    pub attempt_id: AtomicU64,
    /// Identifiant unique de session généré par CSPRNG UUID v4 (CWE-338)
    pub session_id: String,
    /// Horodatage UTC officiel du démarrage de la session
    pub start_time: chrono::DateTime<chrono::Utc>,
    /// Horloge monotonique CPU du démarrage (détection anti-manipulation d'horloge système)
    pub boot_instant: Instant,
    /// Empreinte SHA-256 du binaire exécutable en cours (Anti-Fork / Anti-Patch)
    pub binary_sha256: String,
    /// Politique de surveillance active ("hybrid", "strict", "audit")
    pub policy: RwLock<String>,
    /// Métadonnées dynamiques de la session d'examen
    pub metadata: RwLock<ExamMetadata>,
    /// Hash Argon2id du PIN surveillant (configuré par session ou via AGORA_PROCTOR_PIN_HASH)
    pub proctor_pin_hash: RwLock<Option<String>>,
    /// Hash salé du code d'accès candidat configuré par l'administrateur d'épreuve
    pub exam_access_code_hash: RwLock<Option<String>>,
    /// Indique si le candidat a validé le code d'accès à l'épreuve (ou si aucun code n'est exigé)
    pub exam_access_unlocked: AtomicBool,
    /// Clé asymétrique Ed25519 éphémère de session pour signer cryptographiquement les reçus
    signing_key: SigningKey,
    /// Séquestre mémoire des identifiants Moodle protégés par Zeroize (CWE-312)
    pub moodle_vault: Mutex<Option<MoodleSessionVault>>,
    /// Journal d'audit inviolable des infractions constatées
    pub infractions: Mutex<Vec<InfractionRecord>>,
    /// Émetteur de signal pour contrôler ou stopper le watchdog Kiosk
    watchdog_sender: watch::Sender<bool>,
    /// Récepteur de signal partagé pour les observateurs du watchdog
    pub watchdog_receiver: watch::Receiver<bool>,
    /// Client HTTP réutilisable singleton (TLS 100% Rust, sans redirections SSRF)
    pub http_client: reqwest::Client,
    /// Rate-limiter pour le code PIN (3 tentatives max, verrouillage 60s)
    pub pin_rate_limiter: Mutex<PinRateLimiter>,
    /// Snapshot Zero-Trust des processus autorisés au démarrage de l'examen
    pub process_baseline: Mutex<Option<ProcessBaseline>>,
    /// Configuration ou lien agoraexam:// reçu au lancement OS (double-clic .agoraexam / deep-link)
    pub initial_launch_arg: RwLock<Option<String>>,
    /// Liste blanche des domaines HTTPS autorisés en navigation WebView (Issue #21)
    pub allowed_domains: RwLock<Vec<String>>,
    /// Vue publique de la politique DSI GPO/MDM chargée au boot (Issue #20)
    pub dsi_policy: RwLock<Option<DsiPolicyPublicView>>,
    /// Clé AES-256-GCM éphémère (Argon2id + ZeroizeOnDrop) pour le coffre-fort local (Issue #14)
    pub vault_key: VaultSessionKey,
    /// Journal en mémoire des entrées persistées dans le coffre-fort chiffré (Issue #14)
    pub vault_entries: Mutex<Vec<VaultAuditEntry>>,
    /// Drapeau d'activation du moniteur audio natif CPAL (Issue #15)
    pub audio_monitor_active: Arc<AtomicBool>,
}

impl Default for ExamState {
    fn default() -> Self {
        let (tx, rx) = watch::channel(false);

        // Client HTTP singleton avec timeouts stricts, TLS Rust et redirections désactivées (Anti-SSRF)
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(12))
            .connect_timeout(Duration::from_secs(5))
            .pool_idle_timeout(Duration::from_secs(90))
            .redirect(reqwest::redirect::Policy::none())
            .user_agent("AgoraExam-SecureClient/0.2.0")
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        let now = chrono::Utc::now();
        let boot_instant = Instant::now();
        let session_id = format!("AGORA-{}", Uuid::new_v4().simple());
        let binary_sha256 = crate::security::calculer_empreinte_binaire_courant();

        // Génération CSPRNG de la paire de clés Ed25519 de session
        let signing_key = SigningKey::generate(&mut OsRng);

        // Dérivation Argon2id de la clé AES-256-GCM du coffre-fort local (Issue #14, zéro panic)
        let vault_key = VaultSessionKey::generate_ephemeral()
            .unwrap_or_else(|_| VaultSessionKey::from_csprng_fallback());

        // Chargement éventuel du hash Argon2id depuis l'environnement d'établissement
        let env_pin_hash = std::env::var("AGORA_PROCTOR_PIN_HASH")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty());

        Self {
            is_locked: AtomicBool::new(false),
            strikes: AtomicU8::new(0),
            attempt_id: AtomicU64::new(0),
            session_id,
            start_time: now,
            boot_instant,
            binary_sha256,
            policy: RwLock::new("hybrid".to_string()),
            metadata: RwLock::new(ExamMetadata::default()),
            proctor_pin_hash: RwLock::new(env_pin_hash),
            exam_access_code_hash: RwLock::new(None),
            exam_access_unlocked: AtomicBool::new(true),
            signing_key,
            moodle_vault: Mutex::new(None),
            infractions: Mutex::new(Vec::new()),
            watchdog_sender: tx,
            watchdog_receiver: rx,
            http_client: client,
            pin_rate_limiter: Mutex::new(PinRateLimiter::default()),
            process_baseline: Mutex::new(None),
            initial_launch_arg: RwLock::new(None),
            allowed_domains: RwLock::new(Vec::new()),
            dsi_policy: RwLock::new(None),
            vault_key,
            vault_entries: Mutex::new(Vec::new()),
            audio_monitor_active: Arc::new(AtomicBool::new(false)),
        }
    }
}

impl ExamState {
    /// Capture le snapshot de référence des processus au verrouillage de l'examen
    pub fn capture_process_baseline(&self) {
        let baseline = ProcessBaseline::capture();
        if let Ok(mut guard) = self.process_baseline.lock() {
            *guard = Some(baseline);
        }
    }

    /// Vérifie si de nouveaux programmes indépendants ont été lancés pendant la session
    pub fn detect_unexpected_process_spawns(&self) -> Vec<DetectedProcessInfo> {
        self.process_baseline
            .lock()
            .ok()
            .and_then(|guard| guard.as_ref().map(|b| b.detect_unexpected_spawns()))
            .unwrap_or_default()
    }

    /// Enregistre la liste blanche des domaines autorisés en navigation WebView (Issue #21)
    pub fn set_allowed_domains(&self, domains: Vec<String>) {
        let normalized: Vec<String> = domains
            .into_iter()
            .map(|d| d.trim().to_lowercase())
            .filter(|d| !d.is_empty())
            .collect();
        if let Ok(mut guard) = self.allowed_domains.write() {
            *guard = normalized;
        }
    }

    /// Vérifie si une URL cible est autorisée par la whitelist stricte de l'examen (HTTPS obligatoire)
    pub fn is_navigation_url_allowed(&self, url: &str) -> bool {
        let Ok(parsed) = reqwest::Url::parse(url.trim()) else {
            return false;
        };
        if parsed.scheme() != "https" {
            return false;
        }
        let Some(host) = parsed.host_str() else {
            return false;
        };
        let host_lower = host.to_lowercase();

        let guard = match self.allowed_domains.read() {
            Ok(g) => g,
            Err(_) => return false,
        };
        if guard.is_empty() {
            return false;
        }
        guard
            .iter()
            .any(|allowed| host_lower == *allowed || host_lower.ends_with(&format!(".{}", allowed)))
    }

    /// Garde WebView natif Tauri (Issue #24) : autorise l'origine interne Tauri + domaines HTTPS whitelistés
    pub fn is_webview_url_permitted(&self, url: &str) -> bool {
        let trimmed = url.trim();
        let Ok(parsed) = reqwest::Url::parse(trimmed) else {
            return false;
        };
        let scheme = parsed.scheme();
        let host = parsed.host_str().unwrap_or("").to_lowercase();

        // Origine interne de l'application Tauri
        if scheme == "tauri" && host == "localhost" {
            return true;
        }
        if (scheme == "http" || scheme == "https") && host == "tauri.localhost" {
            return true;
        }
        // Serveur Vite local autorisé uniquement en build de développement
        if cfg!(debug_assertions) && scheme == "http" && (host == "localhost" || host == "127.0.0.1") {
            return true;
        }

        self.is_navigation_url_allowed(trimmed)
    }

    /// Active ou désactive le verrouillage d'examen et réveille le watchdog
    pub fn set_locked(&self, locked: bool) {
        self.is_locked.store(locked, Ordering::SeqCst);
        let _ = self.watchdog_sender.send(locked);
    }

    /// Indique si l'examen est verrouillé
    pub fn is_locked(&self) -> bool {
        self.is_locked.load(Ordering::SeqCst)
    }

    /// Initialise la session d'examen et place le token Moodle sous séquestre mémoire protégé
    pub fn init_session(
        &self,
        safe_url: String,
        wstoken: String,
        attempt_id: u64,
        policy: String,
        metadata: Option<ExamMetadata>,
    ) {
        self.attempt_id.store(attempt_id, Ordering::SeqCst);
        if let Ok(mut p) = self.policy.write() {
            *p = policy;
        }
        if let Some(meta) = metadata {
            if let Ok(mut m) = self.metadata.write() {
                *m = meta;
            }
        }

        let mut vault = self.moodle_vault.lock().unwrap_or_else(|p| p.into_inner());
        *vault = Some(MoodleSessionVault {
            safe_url,
            wstoken,
            attempt_id,
        });

        tracing::info!(
            attempt_id = attempt_id,
            "Session d'examen et séquestre Moodle initialisés dans Rust."
        );
    }

    /// Configure un code d'accès candidat obligatoire pour l'épreuve et verrouille l'entrée
    pub fn set_exam_access_code_hash(&self, hash: Option<String>) {
        let has_code = hash.as_ref().map(|h| !h.trim().is_empty()).unwrap_or(false);
        if let Ok(mut guard) = self.exam_access_code_hash.write() {
            *guard = hash.filter(|h| !h.trim().is_empty());
        }
        self.exam_access_unlocked.store(!has_code, Ordering::SeqCst);
    }

    /// Récupère le hash du code d'accès candidat configuré
    pub fn get_exam_access_code_hash(&self) -> Option<String> {
        self.exam_access_code_hash
            .read()
            .ok()
            .and_then(|g| g.clone())
    }

    /// Marque l'accès candidat comme déverrouillé après validation cryptographique du code
    pub fn mark_exam_access_unlocked(&self) {
        self.exam_access_unlocked.store(true, Ordering::SeqCst);
    }

    /// Définit le hash Argon2id du PIN surveillant pour la session active
    pub fn set_proctor_pin_hash(&self, phc_hash: String) {
        if let Ok(mut guard) = self.proctor_pin_hash.write() {
            *guard = Some(phc_hash);
        }
    }

    /// Récupère le hash Argon2id du PIN surveillant configuré
    pub fn get_proctor_pin_hash(&self) -> Option<String> {
        self.proctor_pin_hash
            .read()
            .ok()
            .and_then(|g| g.clone())
    }

    /// Signe cryptographiquement un payload canonique avec la clé privée Ed25519 de session
    pub fn sign_payload(&self, payload: &[u8]) -> (String, String) {
        use base64::{engine::general_purpose::STANDARD, Engine as _};
        let signature: Signature = self.signing_key.sign(payload);
        let pub_key_bytes = self.signing_key.verifying_key().to_bytes();
        (
            STANDARD.encode(signature.to_bytes()),
            STANDARD.encode(pub_key_bytes),
        )
    }

    /// Récupère les métadonnées d'examen actives
    pub fn get_metadata(&self) -> ExamMetadata {
        self.metadata
            .read()
            .map(|m| m.clone())
            .unwrap_or_default()
    }

    /// Récupère en toute sécurité une copie du séquestre Moodle pour un appel API
    pub fn get_moodle_vault(&self) -> Option<MoodleSessionVault> {
        let vault = self.moodle_vault.lock().unwrap_or_else(|p| p.into_inner());
        vault.clone()
    }

    /// Enregistre une infraction dans la Hash Chain cryptographique SHA-256 de Rust
    pub fn record_infraction(&self, reason: &str, evidence_path: Option<String>) -> (u8, bool, bool) {
        use sha2::{Digest, Sha256};

        let current_strike = self.strikes.fetch_add(1, Ordering::SeqCst) + 1;
        let now_str = chrono::Utc::now().to_rfc3339();

        if let Ok(mut list) = self.infractions.lock() {
            let previous_hash = list
                .last()
                .map(|r| r.entry_hash.clone())
                .unwrap_or_else(|| format!("GENESIS:{}", self.session_id));

            let chain_input = format!(
                "{}|{}|{}|{}",
                previous_hash, current_strike, reason, now_str
            );
            let entry_hash = format!("{:x}", Sha256::digest(chain_input.as_bytes()));

            list.push(InfractionRecord {
                strike_number: current_strike,
                reason: reason.to_string(),
                evidence_path,
                timestamp: now_str,
                previous_hash,
                entry_hash,
            });
        }

        let policy = self
            .policy
            .read()
            .map(|p| p.clone())
            .unwrap_or_else(|_| "hybrid".to_string());

        let is_expelled = current_strike >= 3 && policy == "strict";
        let is_proctor_alert = current_strike >= 3 && policy != "strict";

        (current_strike, is_proctor_alert, is_expelled)
    }

    /// Retourne le hash de tête de la chaîne d'audit des infractions
    pub fn get_audit_chain_head(&self) -> String {
        self.infractions
            .lock()
            .ok()
            .and_then(|l| l.last().map(|r| r.entry_hash.clone()))
            .unwrap_or_else(|| format!("GENESIS:{}", self.session_id))
    }

    pub fn get_strikes(&self) -> u8 {
        self.strikes.load(Ordering::SeqCst)
    }

    pub fn get_attempt_id(&self) -> u64 {
        self.attempt_id.load(Ordering::SeqCst)
    }

    pub fn get_policy(&self) -> String {
        self.policy
            .read()
            .map(|p| p.clone())
            .unwrap_or_else(|_| "hybrid".to_string())
    }

    pub fn get_infractions(&self) -> Vec<InfractionRecord> {
        self.infractions
            .lock()
            .map(|l| l.clone())
            .unwrap_or_default()
    }

    /// Vérifie si le rate-limiting PIN autorise une nouvelle tentative (CWE-307)
    pub fn check_pin_rate_limit(&self) -> Result<(), u64> {
        let mut limiter = self
            .pin_rate_limiter
            .lock()
            .unwrap_or_else(|p| p.into_inner());
        let now = Instant::now();

        if let Some(lockout_end) = limiter.lockout_until {
            if now < lockout_end {
                let remaining = lockout_end.duration_since(now).as_secs() + 1;
                return Err(remaining);
            } else {
                limiter.lockout_until = None;
                limiter.failed_attempts = 0;
            }
        }
        Ok(())
    }

    /// Enregistre le résultat de la validation PIN et applique le verrouillage si nécessaire (CWE-307)
    pub fn record_pin_result(&self, is_valid: bool) -> Result<bool, u64> {
        let mut limiter = self
            .pin_rate_limiter
            .lock()
            .unwrap_or_else(|p| p.into_inner());
        let now = Instant::now();

        if is_valid {
            limiter.failed_attempts = 0;
            limiter.lockout_until = None;
            tracing::info!("PIN surveillant validé : compteurs réinitialisés.");
            Ok(true)
        } else {
            limiter.failed_attempts += 1;
            tracing::warn!(
                attempts = limiter.failed_attempts,
                "Échec de vérification du code PIN surveillant."
            );
            if limiter.failed_attempts >= 3 {
                let lockout_secs = 60u64;
                limiter.lockout_until = Some(now + Duration::from_secs(lockout_secs));
                limiter.failed_attempts = 0;
                Err(lockout_secs)
            } else {
                Ok(false)
            }
        }
    }

    /// Ajoute une entrée dans le coffre-fort chiffré AES-256-GCM et retourne une copie pour persistance disque (Issue #14)
    pub fn append_vault_entry(&self, category: &str, payload_json: String) -> Vec<VaultAuditEntry> {
        let entry = VaultAuditEntry {
            id: format!("VAULT-{}", Uuid::new_v4().simple()),
            timestamp: chrono::Utc::now().to_rfc3339(),
            category: category.to_string(),
            payload_json,
        };
        let mut guard = self
            .vault_entries
            .lock()
            .unwrap_or_else(|p| p.into_inner());
        guard.push(entry);
        guard.clone()
    }

    /// Applique une décision d'arbitrage humain local authentifié par PIN (Issue #1 — Human-in-the-Loop)
    /// Retourne `(nouveau_nombre_strikes, expulsion_validee)`.
    pub fn apply_proctor_arbitration(&self, action: &str, note: &str) -> Result<(u8, bool), String> {
        let clean_action = action.trim().to_lowercase();
        let clean_note: String = note.trim().chars().take(500).collect();

        let (new_strikes, expelled) = match clean_action.as_str() {
            "dismiss" => {
                self.strikes.store(0, Ordering::SeqCst);
                (0u8, false)
            }
            "observe" => (self.strikes.load(Ordering::SeqCst), false),
            "expel" => (self.strikes.load(Ordering::SeqCst), true),
            _ => return Err("Action d'arbitrage non reconnue (dismiss, observe, expel)".into()),
        };

        let payload = serde_json::json!({
            "action": clean_action,
            "note": clean_note,
            "strikes_after": new_strikes,
            "expelled": expelled,
        })
        .to_string();
        let _ = self.append_vault_entry("proctor_arbitration", payload);

        Ok((new_strikes, expelled))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_navigation_url_whitelist_strict_https() {
        let state = ExamState::default();
        // Liste vide => tout est bloqué par défaut (Fail-Secure)
        assert!(!state.is_navigation_url_allowed("https://moodle.univ.edu/quiz"));

        state.set_allowed_domains(vec![
            "moodle.univ.edu".to_string(),
            "docs.python.org".to_string(),
        ]);

        // Domaines et sous-domaines HTTPS autorisés
        assert!(state.is_navigation_url_allowed("https://moodle.univ.edu/mod/quiz/attempt.php"));
        assert!(state.is_navigation_url_allowed("https://sub.moodle.univ.edu/resource"));
        assert!(state.is_navigation_url_allowed("https://docs.python.org/3/library/math.html"));

        // HTTP non chiffré refusé
        assert!(!state.is_navigation_url_allowed("http://moodle.univ.edu/quiz"));
        // Domaines hors liste ou usurpation de suffixe refusés
        assert!(!state.is_navigation_url_allowed("https://evil-moodle.univ.edu/"));
        assert!(!state.is_navigation_url_allowed("https://chatgpt.com/"));
        assert!(!state.is_navigation_url_allowed("javascript:alert(1)"));
    }

    #[test]
    fn test_proctor_arbitration_dismiss_observe_and_expel() {
        let state = ExamState::default();
        state.record_infraction("test_infraction_1", None);
        state.record_infraction("test_infraction_2", None);
        assert_eq!(state.get_strikes(), 2);

        // Maintenir sous observation conserve les strikes
        let (s1, exp1) = state
            .apply_proctor_arbitration("observe", "Reflet lunettes vérifié")
            .expect("observe ok");
        assert_eq!(s1, 2);
        assert!(!exp1);

        // Acquitter réinitialise les strikes à 0
        let (s2, exp2) = state
            .apply_proctor_arbitration("dismiss", "Faux positif confirmé")
            .expect("dismiss ok");
        assert_eq!(s2, 0);
        assert!(!exp2);

        // Action inconnue refusée (Fail-Secure)
        assert!(state.apply_proctor_arbitration("unknown", "").is_err());

        // Expulsion explicite
        let (_, exp3) = state
            .apply_proctor_arbitration("expel", "Fraude avérée")
            .expect("expel ok");
        assert!(exp3);
    }

    #[test]
    fn test_webview_url_guard_allows_app_origin_and_blocks_external() {
        let state = ExamState::default();
        state.set_allowed_domains(vec!["moodle.univ.edu".to_string()]);

        assert!(state.is_webview_url_permitted("tauri://localhost/index.html"));
        assert!(state.is_webview_url_permitted("http://tauri.localhost/"));
        assert!(state.is_webview_url_permitted("https://moodle.univ.edu/mod/quiz/view.php"));

        assert!(!state.is_webview_url_permitted("https://chatgpt.com/"));
        assert!(!state.is_webview_url_permitted("file:///etc/passwd"));
        assert!(!state.is_webview_url_permitted("javascript:alert(1)"));
    }
}
