"use client";

import { useEffect, useRef, useState } from "react";
import { streetViewLink, streetViewPicture, type StreetViewPicture } from "../../lib/building-photo";
import { countStreetViewPicture, streetViewBudget } from "../../lib/street-view-budget";

// 🏢 The building on the worker's job card (owner, 3 Dec: "I'm at the job card. I still don't see the picture of the
// building"): Google's Street View picture of the spot, inside the same free monthly count as the boss's card
// (lib/street-view-budget.ts). Tap it for the 360° view. No picture (no key, over the free count, the automatic tests):
// the 360° button only, as before.
export function WorkerBuilding({ at, label, seeLabel }: { at: { lat: number; lng: number } | null; label: string; seeLabel: string }) {
  const [pic, setPic] = useState<StreetViewPicture | null>(null);
  const counted = useRef("");
  const lat = at?.lat, lng = at?.lng;
  useEffect(() => {
    let cancelled = false;
    setPic(null);
    if (lat === undefined || lng === undefined) return;
    void streetViewBudget().then((b) => {
      if (!cancelled && b.allowed) return streetViewPicture({ lat, lng }).then((p) => { if (!cancelled) setPic(p); });
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [lat, lng]);
  const link = at ? streetViewLink(at, pic?.pano || "", pic?.heading) : null;
  if (!link) return null;
  if (!pic) return <a href={link} target="_blank" rel="noreferrer" data-hpd-smoke="worker-building" style={{ display: "block", padding: 16, borderRadius: 14, fontSize: 18, fontWeight: 700, textAlign: "center", textDecoration: "none", background: "#3a3a3c", color: "#fff", marginTop: 10 }}>{seeLabel}</a>;
  return (
    <a href={link} target="_blank" rel="noreferrer" data-hpd-smoke="worker-building" data-pic="1" style={{ display: "block", position: "relative", marginTop: 10, borderRadius: 14, overflow: "hidden", textDecoration: "none", color: "#fff" }}>
      <img src={pic.url} alt="" data-hpd-smoke="worker-building-pic" style={{ display: "block", width: "100%", aspectRatio: "16 / 10", objectFit: "cover", background: "#222" }}
        onLoad={() => { if (counted.current !== pic.url) { counted.current = pic.url; countStreetViewPicture(); } }} onError={() => setPic(null)} />
      <span style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: "8px 12px", background: "rgba(0,0,0,.65)", fontSize: 17, fontWeight: 800 }}>{label}</span>
    </a>
  );
}
