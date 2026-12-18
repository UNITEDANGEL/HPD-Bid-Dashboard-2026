"use client";
// 📲 18 Dec (owner: "give me the worker app so I can download it on the worker's phone"): one big button on his page puts
// "My jobs" on his Home Screen. Android Chrome: one tap Install (beforeinstallprompt). iPhone: two short lines (Safari →
// Share ⬆ → Add to Home Screen). Hidden once the page runs as the installed app. His icon opens /worker/ with no link and
// the page brings back the list this phone keeps (hpd-worker-list), so his jobs show.
import { useEffect, useState } from "react";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice?: Promise<{ outcome: string }> };

export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (window.matchMedia?.("(display-mode: standalone)").matches) return true;
  } catch { /* old browser */ }
  return Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
}

const isIPhone = () => typeof navigator !== "undefined" && (/iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

export default function WorkerInstall({ t }: { t: (en: string) => string }) {
  const [show, setShow] = useState(false);
  const [ask, setAsk] = useState<InstallEvent | null>(null);
  const [help, setHelp] = useState(false);
  const [ios, setIos] = useState(false);
  useEffect(() => {
    if (isStandalone()) return;
    setShow(true);
    const iphone = isIPhone();
    setIos(iphone);
    setHelp(iphone);
    // iPhone keeps the Home Screen app's storage apart from Safari's: the icon itself carries this page's link (it stays
    // on his phone only), so it opens his jobs. The manifest is swapped for one whose start is this page.
    if (iphone && window.location.hash.length > 1) {
      try {
        const link = document.querySelector('link[rel="manifest"]');
        const m = { name: "HPD Worker", short_name: "My jobs", id: "/worker/", start_url: window.location.href, scope: `${window.location.origin}/worker/`, display: "standalone", background_color: "#000000", theme_color: "#000000",
          icons: [{ src: `${window.location.origin}/icons/icon-192.png`, sizes: "192x192", type: "image/png" }, { src: `${window.location.origin}/icons/icon-512.png`, sizes: "512x512", type: "image/png" }] };
        if (link) link.setAttribute("href", `data:application/manifest+json,${encodeURIComponent(JSON.stringify(m))}`);
      } catch { /* keep the normal manifest */ }
    }
    const got = (e: Event) => { e.preventDefault(); setAsk(e as InstallEvent); };
    const done = () => { setShow(false); setAsk(null); };
    window.addEventListener("beforeinstallprompt", got);
    window.addEventListener("appinstalled", done);
    return () => { window.removeEventListener("beforeinstallprompt", got); window.removeEventListener("appinstalled", done); };
  }, []);
  if (!show) return null;
  const tap = async () => {
    if (ask) {
      try { await ask.prompt(); const r = await ask.userChoice; if (r?.outcome === "accepted") setShow(false); } catch { setHelp(true); }
      setAsk(null);
      return;
    }
    setHelp((h) => !h);
  };
  return (
    <div data-hpd-smoke="worker-install" data-ios={ios ? "1" : "0"} style={{ margin: "0 0 12px", padding: 12, borderRadius: 14, background: "#000", border: "2px solid #30d158", maxWidth: "100%", boxSizing: "border-box", overflowWrap: "anywhere" }}>
      <button type="button" data-hpd-smoke="worker-install-btn" onClick={() => void tap()} style={{ display: "block", width: "100%", boxSizing: "border-box", padding: 14, borderRadius: 14, border: 0, background: "#30d158", color: "#000", fontSize: 21, fontWeight: 800, whiteSpace: "normal" }}>{t("📲 Put this app on your phone")}</button>
      <p style={{ margin: "8px 0 0", fontSize: 17, color: "#fff", fontWeight: 600 }}>{t("Your jobs open with one tap from your Home Screen.")}</p>
      {help ? (
        <div data-hpd-smoke="worker-install-help" style={{ marginTop: 10, color: "#fff", fontSize: 19, fontWeight: 700, lineHeight: 1.4 }}>
          <p style={{ margin: "0 0 6px" }}>1. {t("On iPhone: open this page in Safari.")}</p>
          <p style={{ margin: 0 }}>2. {t("Tap Share ⬆, then Add to Home Screen.")}</p>
          <button type="button" data-hpd-smoke="worker-install-close" onClick={() => setHelp(false)} style={{ marginTop: 10, padding: "8px 16px", borderRadius: 999, border: "2px solid #fff", background: "transparent", color: "#fff", fontSize: 17, fontWeight: 800 }}>{t("Close")}</button>
        </div>
      ) : null}
    </div>
  );
}
