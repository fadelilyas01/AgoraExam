/**
 * Détection des pilotes de webcams virtuelles (anti-injection vidéo pré-enregistrée / deepfake).
 */

const VIRTUAL_CAMERA_SIGNATURES = [
  "obs virtual",
  "obs-camera",
  "manycam",
  "droidcam",
  "iriun",
  "splitcam",
  "snap camera",
  "youcam",
  "xsplit",
  "vmix",
  "altercam",
  "nvidia broadcast",
  "epoccam",
  "camo studio",
  "virtual camera",
  "fake video",
];

export interface WebcamIntegrityResult {
  isPhysical: boolean;
  deviceLabel: string;
  matchedVirtualSignature?: string;
}

export function inspectWebcamIntegrity(stream: MediaStream | null): WebcamIntegrityResult {
  if (!stream) {
    return { isPhysical: false, deviceLabel: "Aucune caméra active" };
  }

  const videoTrack = stream.getVideoTracks()[0];
  if (!videoTrack) {
    return { isPhysical: false, deviceLabel: "Aucune piste vidéo" };
  }

  const label = (videoTrack.label || "").trim();
  const normalized = label.toLowerCase();

  for (const sig of VIRTUAL_CAMERA_SIGNATURES) {
    if (normalized.includes(sig)) {
      return {
        isPhysical: false,
        deviceLabel: label,
        matchedVirtualSignature: sig,
      };
    }
  }

  return {
    isPhysical: true,
    deviceLabel: label || "Caméra physique intégrée",
  };
}
