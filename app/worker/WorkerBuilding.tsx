"use client";

import { useEffect, useRef, useState } from "react";
import { streetViewLink, streetViewPicture, type StreetViewPicture } from "../../lib/building-photo";
import { countStreetViewPicture, streetViewBudget } from "../../lib/street-view-budget";

// 🏢 The building on the worker's job card (owner, 3 Dec: "I'm at the job card. I still don't see the picture of the
// building"): Google's Street View picture of the spot, inside the same free monthly count as the boss's card
// (lib/street-view-budget.ts). Tap it for the 360° view. No picture (no key, over the free count, the automatic tests):
// the 360° button only, as before.
export function WorkerBuilding({ at, label, seeLabel, height = 92 }: { height?: number; at: { lat: number; lng: number } | null; label: string; seeLabel: string }) {
  const [pic, setPic] = useState<StreetViewPicture | null>(null);
  const [big, setBig] = useState(false);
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
  // 17 Dec (owner: "the photo just enough ... I click on the photo, it becomes big; I click, it becomes small"): a small
  // picture beside Navigate; one tap shows it full screen, one more tap closes it. The 360° view is its own small link.
  if (!pic) return <a href={link} target="_blank" rel="noreferrer" data-hpd-smoke="worker-building" style={{ display: "flex", alignItems: "center", justifyContent: "center", boxSizing: "border-box", minHeight: 60, padding: 12, borderRadius: 18, fontSize: 18, fontWeight: 800, textAlign: "center", textDecoration: "none", background: "#3a3a3c", color: "#fff" }}>{seeLabel}</a>;
  return (
    <div data-pic="1" style={{ position: "relative", borderRadius: 18, overflow: "hidden", minHeight: 60 }}>
      <button type="button" data-hpd-smoke="worker-building-pic-btn" onClick={() => setBig(true)} style={{ display: "block", width: "100%", padding: 0, border: 0, background: "#222", cursor: "zoom-in" }}>
        <img src={pic.url} alt="" data-hpd-smoke="worker-building-pic" style={{ display: "block", width: "100%", height, objectFit: "cover" }}
          onLoad={() => { if (counted.current !== pic.url) { counted.current = pic.url; countStreetViewPicture(); } }} onError={() => setPic(null)} />
      </button>
      <a href={link} target="_blank" rel="noreferrer" data-hpd-smoke="worker-building" style={{ position: "absolute", right: 6, bottom: 6, padding: "4px 9px", borderRadius: 999, background: "rgba(0,0,0,.75)", color: "#fff", fontSize: 14, fontWeight: 800, textDecoration: "none" }}>360°</a>
      {big ? <div role="dialog" aria-label={label} onClick={() => setBig(false)} style={{ position: "fixed", inset: 0, zIndex: 3000, background: "rgba(0,0,0,.92)", display: "grid", placeItems: "center", cursor: "zoom-out" }}><img src={pic.url} alt="" style={{ width: "100%", height: "auto" }} /></div> : null}
    </div>
  );
}
