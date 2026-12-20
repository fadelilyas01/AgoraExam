export type PortalTab = "home" | "download" | "verify" | "docs" | "student";

export type DetectedOS = "windows" | "mac" | "linux";

export function detectUserOS(): DetectedOS {
  if (typeof navigator === "undefined") return "windows";
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes("mac")) return "mac";
  if (ua.includes("linux")) return "linux";
  return "windows";
}
