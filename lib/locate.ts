// 📍 Getting the phone's location, the iPhone way (owner, 3 Dec: "could not get my location on iphone").
// An iPhone often times out on a precise (GPS) fix indoors or right after the app opens, so: try precise first, and
// when that times out or isn't available, ask again for the normal (Wi-Fi / cell) location, which an iPhone gives
// in a second or two. When the phone says no (location blocked), say exactly where to switch it on.

export type Fix = { lat: number; lng: number; accuracy: number };
export type LocateFail = "denied" | "timeout" | "unavailable" | "none";

type GeoApi = Pick<Geolocation, "getCurrentPosition">;

export function failKind(code?: number): LocateFail {
  if (code === 1) return "denied";
  if (code === 3) return "timeout";
  return "unavailable";
}

export function isIphone(ua = typeof navigator !== "undefined" ? navigator.userAgent : "") {
  return /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && typeof navigator !== "undefined" && (navigator.maxTouchPoints || 0) > 1);
}

// What to do, in plain words, for this phone.
export function isHomeScreenApp(): boolean {
  if (typeof window === "undefined") return false;
  try { return Boolean(window.matchMedia?.("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone); } catch { return false; }
}

export function locateHelp(kind: LocateFail, ua = typeof navigator !== "undefined" ? navigator.userAgent : "", homeScreen = isHomeScreenApp()): string {
  if (kind === "none") return "This phone can't share its location.";
  if (kind !== "denied") return "The phone didn't find you yet. Step near a window or outside, then tap 📍 again.";
  if (isIphone(ua)) {
    // An app opened from the Home Screen icon runs on Safari underneath, even when it was added from Chrome: its
    // location switch is "Safari Websites", not Chrome.
    const app = homeScreen || !/CriOS|FxiOS|EdgiOS/i.test(ua) ? "Safari Websites" : /CriOS/i.test(ua) ? "Chrome" : /FxiOS/i.test(ua) ? "Firefox" : "Edge";
    return `Location is off for this app. iPhone Settings › Privacy & Security › Location Services: turn it on, tap ${app} › While Using the App, and turn on Precise Location. Then tap 📍 again.`;
  }
  if (/Android/i.test(ua)) return "Location is off for this app. Tap the lock next to the web address › Permissions › Location › Allow, then tap 📍 again.";
  return "Location is off for this app. Allow location in the browser, then tap 📍 again.";
}

function once(geo: GeoApi, options: PositionOptions): Promise<Fix> {
  return new Promise((resolve, reject) => {
    geo.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy || 0 }),
      (e) => reject(failKind(e?.code)),
      options,
    );
  });
}

// Precise first; on a timeout or "not available" ask for the normal location (a few minutes old is fine).
// A "no" from the phone is not asked twice (the iPhone would just say no again).
export async function getLocation(opts: { preciseMs?: number; normalMs?: number; maxAgeMs?: number } = {}, geo: GeoApi | undefined = typeof navigator !== "undefined" ? navigator.geolocation : undefined): Promise<Fix> {
  if (!geo) throw "none" as LocateFail;
  try {
    return await once(geo, { enableHighAccuracy: true, timeout: opts.preciseMs ?? 10000, maximumAge: opts.maxAgeMs ?? 15000 });
  } catch (kind) {
    if (kind === "denied") throw kind;
    return await once(geo, { enableHighAccuracy: false, timeout: opts.normalMs ?? 15000, maximumAge: 300000 });
  }
}
