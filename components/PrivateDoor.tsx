"use client";
import { useEffect, useState } from "react";

// 🔒 Signed out, the job list doesn't open (server/data-door.mjs). Instead of an empty map: one plain screen with the sign-in.
export default function PrivateDoor() {
  const [shut, setShut] = useState(false);
  const [back, setBack] = useState("/map/");
  useEffect(() => {
    const show = () => { if (!window.location.pathname.startsWith("/worker")) { setBack(`${window.location.pathname}${window.location.search}`); setShut(true); } };
    if ((window as unknown as { __hpdShut?: boolean }).__hpdShut) show();
    window.addEventListener("hpd-private", show);
    return () => window.removeEventListener("hpd-private", show);
  }, []);
  if (!shut) return null;
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="hpd-door-title" data-hpd-smoke="private-door" style={{ position: "fixed", inset: 0, zIndex: 2147483000, background: "#fff", color: "#111317", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, fontFamily: "system-ui, sans-serif" }}>
      <div style={{ width: "100%", maxWidth: 360, display: "grid", gap: 14, textAlign: "center" }}>
        <h1 id="hpd-door-title" style={{ margin: 0, fontSize: 28, lineHeight: "34px", fontWeight: 800, color: "#111317" }}>This app is private</h1>
        <p style={{ margin: 0, fontSize: 17, lineHeight: "25px", color: "#4b5563" }}>Sign in once with your Google account. This phone stays signed in.</p>
        <form method="post" action={`/api/drive/start?back=${encodeURIComponent(back)}`} style={{ margin: 0 }}>
          <button type="submit" data-hpd-smoke="private-door-go" style={{ width: "100%", height: 58, border: 0, borderRadius: 29, background: "#111317", color: "#fff", fontSize: 18, fontWeight: 800 }}>Sign in with Google</button>
        </form>
        <button type="button" onClick={() => window.location.reload()} style={{ height: 48, border: 0, background: "none", color: "#111317", fontSize: 16, fontWeight: 600 }}>I signed in. Try again</button>
        <p style={{ margin: 0, fontSize: 15, lineHeight: "22px", color: "#4b5563" }}>Worker? Open the link your boss sent you.</p>
      </div>
    </div>
  );
}
