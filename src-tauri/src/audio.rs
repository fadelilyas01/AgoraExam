use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter};

/// Événement émis vers le frontend lorsqu'une activité vocale ou pic sonore soutenu est détecté (Issue #15)
/// Privacy-by-Design : aucun échantillon audio brut n'est conservé ni transmis.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioAnomalyEvent {
    pub db_level: f32,
    pub duration_ms: u64,
}

/// Analyseur acoustique pur Rust sans allocation dans la boucle chaude (RMS -> dBFS + calibration bruit ambiant)
#[derive(Debug, Clone)]
pub struct AcousticVadAnalyzer {
    noise_floor_db: f32,
    margin_db: f32,
    min_sustained_ms: u64,
    sustained_ms: u64,
    calibrated_frames: u32,
}

impl AcousticVadAnalyzer {
    pub fn new(margin_db: f32, min_sustained_ms: u64) -> Self {
        Self {
            noise_floor_db: -55.0,
            margin_db,
            min_sustained_ms,
            sustained_ms: 0,
            calibrated_frames: 0,
        }
    }

    /// Calcule le niveau RMS en décibels (dBFS) sans allocation mémoire
    pub fn compute_rms_db(samples: &[f32]) -> f32 {
        if samples.is_empty() {
            return -96.0;
        }
        let sum_sq: f32 = samples.iter().map(|s| s * s).sum();
        let rms = (sum_sq / samples.len() as f32).sqrt();
        if rms <= 1e-6 {
            -96.0
        } else {
            (20.0 * rms.log10()).clamp(-96.0, 0.0)
        }
    }

    /// Traite une trame audio de durée `frame_ms` et retourne une anomalie si le seuil vocal est soutenu
    pub fn process_frame(&mut self, samples: &[f32], frame_ms: u64) -> Option<AudioAnomalyEvent> {
        let db = Self::compute_rms_db(samples);

        // Phase de calibration initiale du bruit ambiant (ventilateur, climatisation)
        if self.calibrated_frames < 20 {
            let alpha = 0.25;
            self.noise_floor_db = self.noise_floor_db * (1.0 - alpha) + db * alpha;
            self.calibrated_frames += 1;
            return None;
        }

        let threshold = (self.noise_floor_db + self.margin_db).clamp(-48.0, -8.0);

        if db >= threshold {
            self.sustained_ms = self.sustained_ms.saturating_add(frame_ms);
            if self.sustained_ms >= self.min_sustained_ms {
                let detected_duration = self.sustained_ms;
                self.sustained_ms = 0;
                return Some(AudioAnomalyEvent {
                    db_level: (db * 10.0).round() / 10.0,
                    duration_ms: detected_duration,
                });
            }
        } else {
            // Adaptation lente du plancher sonore ambiant hors parole
            self.noise_floor_db = self.noise_floor_db * 0.98 + db * 0.02;
            self.sustained_ms = self.sustained_ms.saturating_sub(frame_ms);
        }

        None
    }
}

/// Démarre le moniteur acoustique natif CPAL dans un thread dédié (Fail-Safe si aucun micro présent)
pub fn demarrer_moniteur_audio_natif(
    app: AppHandle,
    active_flag: Arc<AtomicBool>,
) -> Result<bool, String> {
    if active_flag.swap(true, Ordering::SeqCst) {
        return Ok(true);
    }

    let host = cpal::default_host();
    let Some(device) = host.default_input_device() else {
        active_flag.store(false, Ordering::SeqCst);
        tracing::warn!("Aucun microphone natif détecté par CPAL (mode dégradé WebAudio).");
        return Ok(false);
    };

    let config = match device.default_input_config() {
        Ok(c) => c,
        Err(e) => {
            active_flag.store(false, Ordering::SeqCst);
            tracing::warn!(error = %e, "Configuration microphone CPAL indisponible.");
            return Ok(false);
        }
    };

    let (tx, mut rx) = tokio::sync::mpsc::channel::<AudioAnomalyEvent>(16);
    let app_clone = app.clone();
    let flag_dispatch = active_flag.clone();

    tauri::async_runtime::spawn(async move {
        while let Some(evt) = rx.recv().await {
            if !flag_dispatch.load(Ordering::SeqCst) {
                break;
            }
            let _ = app_clone.emit("audio-anomaly-detected", evt);
        }
    });

    let sample_rate = config.sample_rate().0.max(8000);
    let channels = config.channels().max(1) as u64;
    let flag_thread = active_flag.clone();

    std::thread::spawn(move || {
        let mut analyzer = AcousticVadAnalyzer::new(14.0, 450);
        let stream_config: cpal::StreamConfig = config.into();
        let err_fn = |err| {
            tracing::warn!(error = %err, "Erreur flux audio CPAL.");
        };

        let stream_res = device.build_input_stream(
            &stream_config,
            move |data: &[f32], _| {
                if !flag_thread.load(Ordering::SeqCst) {
                    return;
                }
                let frames = (data.len() as u64) / channels;
                let frame_ms = (frames.saturating_mul(1000)) / (sample_rate as u64);
                if let Some(anomaly) = analyzer.process_frame(data, frame_ms.max(10)) {
                    let _ = tx.try_send(anomaly);
                }
            },
            err_fn,
            None,
        );

        match stream_res {
            Ok(stream) => {
                if let Err(e) = stream.play() {
                    tracing::warn!(error = %e, "Démarrage flux CPAL échoué.");
                    active_flag.store(false, Ordering::SeqCst);
                    return;
                }
                while active_flag.load(Ordering::SeqCst) {
                    std::thread::sleep(std::time::Duration::from_millis(250));
                }
            }
            Err(e) => {
                tracing::warn!(error = %e, "Construction flux CPAL échouée.");
                active_flag.store(false, Ordering::SeqCst);
            }
        }
    });

    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_rms_db_silence_and_speech() {
        let silence = vec![0.0f32; 512];
        assert!(AcousticVadAnalyzer::compute_rms_db(&silence) <= -90.0);

        let loud = vec![0.5f32; 512];
        let db = AcousticVadAnalyzer::compute_rms_db(&loud);
        assert!(db > -10.0 && db <= 0.0);
    }

    #[test]
    fn test_vad_calibrates_ambient_noise_and_detects_sustained_speech() {
        let mut vad = AcousticVadAnalyzer::new(14.0, 300);
        let ambient = vec![0.005f32; 480]; // ~ -46 dB bruit ventilateur constant

        // Calibration sur 25 trames de bruit ambiant : aucun faux positif
        for _ in 0..25 {
            assert!(vad.process_frame(&ambient, 50).is_none());
        }

        // Bruit bref isolé (toux / frappe clavier 100ms) : aucun faux positif
        let voice = vec![0.25f32; 480]; // ~ -12 dB parole humaine
        assert!(vad.process_frame(&voice, 100).is_none());
        assert!(vad.process_frame(&ambient, 100).is_none());

        // Parole soutenue >= 300ms : alerte émise
        let mut triggered = None;
        for _ in 0..8 {
            if let Some(evt) = vad.process_frame(&voice, 50) {
                triggered = Some(evt);
                break;
            }
        }
        let evt = triggered.expect("activité vocale soutenue doit déclencher une alerte");
        assert!(evt.duration_ms >= 300);
        assert!(evt.db_level > -20.0);
    }
}
