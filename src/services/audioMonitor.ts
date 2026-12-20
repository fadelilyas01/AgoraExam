/**
 * Service de détection d'activité vocale locale (VAD - Voice Activity Detection).
 * Fonctionne 100% en mémoire via Web Audio API, sans jamais enregistrer ni transmettre d'audio (RGPD).
 */

export interface AudioActivitySample {
  rmsLevel: number;
  isVoiceDetected: boolean;
  sustainedSeconds: number;
}

export class LocalAudioMonitor {
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private dataArray: Uint8Array<ArrayBuffer> | null = null;
  private sustainedMs: number = 0;
  private lastSampleTime: number = 0;

  public start(stream: MediaStream): boolean {
    this.stop();
    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) return false;

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    try {
      this.audioCtx = new AudioCtx();
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.smoothingTimeConstant = 0.8;

      this.source = this.audioCtx.createMediaStreamSource(stream);
      this.source.connect(this.analyser);
      this.dataArray = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
      this.sustainedMs = 0;
      this.lastSampleTime = performance.now();
      return true;
    } catch {
      this.stop();
      return false;
    }
  }

  public sample(threshold = 0.14): AudioActivitySample {
    if (!this.analyser || !this.dataArray) {
      return { rmsLevel: 0, isVoiceDetected: false, sustainedSeconds: 0 };
    }

    this.analyser.getByteTimeDomainData(this.dataArray);
    let sumSquares = 0;
    for (let i = 0; i < this.dataArray.length; i++) {
      const normalized = (this.dataArray[i] - 128) / 128;
      sumSquares += normalized * normalized;
    }
    const rmsLevel = Math.sqrt(sumSquares / this.dataArray.length);
    const now = performance.now();
    const delta = Math.max(0, now - this.lastSampleTime);
    this.lastSampleTime = now;

    const isVoiceDetected = rmsLevel >= threshold;
    if (isVoiceDetected) {
      this.sustainedMs += delta;
    } else {
      this.sustainedMs = Math.max(0, this.sustainedMs - delta * 1.5);
    }

    return {
      rmsLevel,
      isVoiceDetected,
      sustainedSeconds: Math.round((this.sustainedMs / 1000) * 10) / 10,
    };
  }

  public resetSustained(): void {
    this.sustainedMs = 0;
  }

  public stop(): void {
    try {
      this.source?.disconnect();
      this.analyser?.disconnect();
      if (this.audioCtx && this.audioCtx.state !== "closed") {
        void this.audioCtx.close();
      }
    } catch {
      // Nettoyage silencieux lors du démontage
    }
    this.source = null;
    this.analyser = null;
    this.audioCtx = null;
    this.dataArray = null;
    this.sustainedMs = 0;
  }
}

export const localAudioMonitor = new LocalAudioMonitor();
