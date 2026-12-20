import { describe, it, expect } from "vitest";
import { inspectWebcamIntegrity } from "../webcamGuard";

function createFakeStream(label: string): MediaStream {
  return {
    getVideoTracks: () => [{ label } as MediaStreamTrack],
  } as unknown as MediaStream;
}

describe("inspectWebcamIntegrity (anti-webcam virtuelle)", () => {
  it("autorise une webcam physique standard", () => {
    const res = inspectWebcamIntegrity(createFakeStream("Integrated HD Webcam (04f2:b725)"));
    expect(res.isPhysical).toBe(true);
    expect(res.matchedVirtualSignature).toBeUndefined();
  });

  it("bloque OBS Virtual Camera, ManyCam et DroidCam", () => {
    expect(inspectWebcamIntegrity(createFakeStream("OBS Virtual Camera")).isPhysical).toBe(false);
    expect(inspectWebcamIntegrity(createFakeStream("ManyCam Virtual Webcam")).isPhysical).toBe(false);
    expect(inspectWebcamIntegrity(createFakeStream("DroidCam Source 3")).isPhysical).toBe(false);
    expect(inspectWebcamIntegrity(createFakeStream("NVIDIA Broadcast")).isPhysical).toBe(false);
  });

  it("refuse un flux nul ou sans piste vidéo (Fail-Secure)", () => {
    expect(inspectWebcamIntegrity(null).isPhysical).toBe(false);
  });
});
