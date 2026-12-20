import { FilesetResolver, FaceLandmarker } from "@mediapipe/tasks-vision";

export type GazeDirection = "center" | "left" | "right" | "down" | "unknown";

export interface FaceDetectionResult {
  hasFace: boolean;
  faceCount: number;
  confidence: number;
  gazeDirection: GazeDirection;
  isLookingAway: boolean;
  identityMismatch: boolean;
}

const LOCAL_WASM_PATH = "/mediapipe/wasm";
const LOCAL_MODEL_PATH = "/mediapipe/face_landmarker.task";
const PINNED_CDN_MODEL_PATH =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

export class ProctorVisionService {
  private landmarker: FaceLandmarker | null = null;
  private isInitializing: boolean = false;
  private lastTimestamp: number = -1;
  private referenceGeometry: number[] | null = null;

  public isReady(): boolean {
    return this.landmarker !== null;
  }

  private async hasLocalAssets(): Promise<boolean> {
    if (typeof window === "undefined") return false;
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 1500);
      const res = await fetch(LOCAL_MODEL_PATH, {
        method: "HEAD",
        signal: controller.signal,
      });
      window.clearTimeout(timeout);
      return res.ok;
    } catch {
      return false;
    }
  }

  async initialize(): Promise<void> {
    if (this.landmarker || this.isInitializing) return;
    this.isInitializing = true;

    try {
      const useLocalModel = await this.hasLocalAssets();
      // Le runtime WASM est embarqué localement dans public/mediapipe/wasm/ (zéro dépendance CDN)
      const wasmPath = LOCAL_WASM_PATH;
      const modelPath = useLocalModel ? LOCAL_MODEL_PATH : PINNED_CDN_MODEL_PATH;

      const filesetResolver = await FilesetResolver.forVisionTasks(wasmPath);

      try {
        this.landmarker = await FaceLandmarker.createFromOptions(filesetResolver, {
          baseOptions: {
            modelAssetPath: modelPath,
            delegate: "GPU",
          },
          runningMode: "VIDEO",
          numFaces: 2,
          minFaceDetectionConfidence: 0.5,
          minFacePresenceConfidence: 0.5,
        });
      } catch {
        this.landmarker = await FaceLandmarker.createFromOptions(filesetResolver, {
          baseOptions: {
            modelAssetPath: modelPath,
            delegate: "CPU",
          },
          runningMode: "VIDEO",
          numFaces: 2,
          minFaceDetectionConfidence: 0.5,
          minFacePresenceConfidence: 0.5,
        });
      }
    } catch {
      // Fail-Secure (CWE-636) : en cas d'échec d'initialisation, le détecteur reste null
      this.landmarker = null;
    } finally {
      this.isInitializing = false;
    }
  }

  /**
   * Estime l'orientation de la tête (yaw / pitch) à partir des landmarks MediaPipe (nez, joues, front, menton).
   */
  private estimateGazeDirection(landmarks: ReadonlyArray<{ x: number; y: number }>): GazeDirection {
    if (landmarks.length < 455) return "unknown";
    const nose = landmarks[1];
    const leftCheek = landmarks[234];
    const rightCheek = landmarks[454];
    const forehead = landmarks[10];
    const chin = landmarks[152];

    if (!nose || !leftCheek || !rightCheek || !forehead || !chin) {
      return "unknown";
    }

    const faceWidth = Math.max(0.001, rightCheek.x - leftCheek.x);
    const horizontalRatio = (nose.x - leftCheek.x) / faceWidth;

    const faceHeight = Math.max(0.001, chin.y - forehead.y);
    const verticalRatio = (nose.y - forehead.y) / faceHeight;

    if (horizontalRatio < 0.28) return "right";
    if (horizontalRatio > 0.72) return "left";
    if (verticalRatio > 0.68) return "down";
    return "center";
  }

  /**
   * Calcule un vecteur géométrique facial invariant à la distance (100% en mémoire locale, zéro cloud).
   */
  private computeGeometrySignature(landmarks: ReadonlyArray<{ x: number; y: number }>): number[] | null {
    if (landmarks.length < 455) return null;
    const leftEye = landmarks[33];
    const rightEye = landmarks[263];
    const nose = landmarks[1];
    const leftCheek = landmarks[234];
    const rightCheek = landmarks[454];
    const forehead = landmarks[10];
    const chin = landmarks[152];
    const mouthLeft = landmarks[61];
    const mouthRight = landmarks[291];

    if (!leftEye || !rightEye || !nose || !leftCheek || !rightCheek || !forehead || !chin || !mouthLeft || !mouthRight) {
      return null;
    }

    const faceWidth = Math.max(0.001, Math.hypot(rightCheek.x - leftCheek.x, rightCheek.y - leftCheek.y));
    const faceHeight = Math.max(0.001, Math.hypot(chin.x - forehead.x, chin.y - forehead.y));
    const eyeDistance = Math.hypot(rightEye.x - leftEye.x, rightEye.y - leftEye.y);
    const mouthWidth = Math.hypot(mouthRight.x - mouthLeft.x, mouthRight.y - mouthLeft.y);
    const noseToChin = Math.hypot(chin.x - nose.x, chin.y - nose.y);

    return [
      eyeDistance / faceWidth,
      mouthWidth / faceWidth,
      noseToChin / faceHeight,
      faceWidth / faceHeight,
    ];
  }

  private isIdentityConsistent(current: number[], reference: number[]): boolean {
    if (current.length !== reference.length) return true;
    let totalDiff = 0;
    for (let i = 0; i < current.length; i++) {
      totalDiff += Math.abs(current[i] - reference[i]);
    }
    // Seuil conservateur (anti-faux positifs) détectant une substitution franche de morphologie
    return totalDiff / current.length < 0.14;
  }

  public resetReferenceIdentity(): void {
    this.referenceGeometry = null;
  }

  detectFace(videoElement: HTMLVideoElement, timestampMs: number): FaceDetectionResult {
    // Principe Fail-Secure absolu (CWE-636) : si le capteur ou le modèle n'est pas prêt, refuser par défaut
    if (!this.landmarker || !videoElement || videoElement.readyState < 2 || videoElement.videoWidth === 0) {
      return {
        hasFace: false,
        faceCount: 0,
        confidence: 0.0,
        gazeDirection: "unknown",
        isLookingAway: false,
        identityMismatch: false,
      };
    }

    try {
      const safeTimestamp = Math.max(Math.floor(timestampMs), this.lastTimestamp + 1);
      this.lastTimestamp = safeTimestamp;

      const results = this.landmarker.detectForVideo(videoElement, safeTimestamp);
      const faceCount = results.faceLandmarks ? results.faceLandmarks.length : 0;

      if (faceCount === 1 && results.faceLandmarks[0]) {
        const gazeDirection = this.estimateGazeDirection(results.faceLandmarks[0]);
        let identityMismatch = false;

        if (gazeDirection === "center") {
          const sig = this.computeGeometrySignature(results.faceLandmarks[0]);
          if (sig) {
            if (!this.referenceGeometry) {
              this.referenceGeometry = sig;
            } else {
              identityMismatch = !this.isIdentityConsistent(sig, this.referenceGeometry);
            }
          }
        }

        return {
          hasFace: true,
          faceCount: 1,
          confidence: 0.95,
          gazeDirection,
          isLookingAway: gazeDirection !== "center" && gazeDirection !== "unknown",
          identityMismatch,
        };
      }

      return {
        hasFace: false,
        faceCount,
        confidence: faceCount > 0 ? 0.95 : 0.0,
        gazeDirection: "unknown",
        isLookingAway: false,
        identityMismatch: false,
      };
    } catch {
      return {
        hasFace: false,
        faceCount: 0,
        confidence: 0.0,
        gazeDirection: "unknown",
        isLookingAway: false,
        identityMismatch: false,
      };
    }
  }

  public dispose(): void {
    try {
      this.landmarker?.close();
    } catch {
      // Fermeture silencieuse
    }
    this.landmarker = null;
    this.lastTimestamp = -1;
  }
}

export const proctorVision = new ProctorVisionService();
