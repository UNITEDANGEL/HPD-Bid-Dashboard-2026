"use client";

// 🗺 17 Dec (owner: "I need to have a look at a map ... a cut off for that area only and where the worker is going. He
// should be able to see himself on the map going"): a small map of the job's block with the 📍 job and his own blue dot,
// moving as he walks or drives, and how far he still is. His spot stays on this phone (nothing is sent from here).
import { useEffect, useRef, useState } from "react";
import { fetchRoadRoute } from "../../lib/road-route";

const TILES = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}";
const LABELS = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}";

function meters(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000, r = (d: number) => (d * Math.PI) / 180;
  const x = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const far = (m: number) => (m < 160 ? `${Math.round(m * 3.28)} ft` : `${(m / 1609).toFixed(m < 16000 ? 1 : 0)} mi`);

export default function WorkerMap({ at, label }: { at: { lat: number; lng: number }; label: string }) {
  const node = useRef<HTMLDivElement | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mapRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const meRef = useRef<any>(null);
  const [me, setMe] = useState<{ lat: number; lng: number } | null>(null);
  const [off, setOff] = useState("");
  const [ready, setReady] = useState(false); // the map is drawn (his dot can go on it)
  // 🛣 17 Dec (owner: "I should be able to see myself on the app moving around, not Google telling me go here and there"):
  // the road from him to the job on this map (free road router), redrawn as he moves; the map follows him until he drags it.
  const [route, setRoute] = useState<{ minutes: number; miles: number } | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const lineRef = useRef<any>(null);
  const routedFrom = useRef<{ lat: number; lng: number } | null>(null);
  const [follow, setFollow] = useState(true);

  useEffect(() => {
    let live = true;
    void import("leaflet").then((mod) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const L = (mod as any).default || mod;
      if (!live || !node.current || mapRef.current) return;
      const map = L.map(node.current, { zoomControl: false, attributionControl: false, dragging: true, scrollWheelZoom: false }).setView([at.lat, at.lng], 17);
      L.tileLayer(TILES, { maxZoom: 19, maxNativeZoom: 16 }).addTo(map);
      L.tileLayer(LABELS, { maxZoom: 19, maxNativeZoom: 16 }).addTo(map);
      L.marker([at.lat, at.lng], { icon: L.divIcon({ className: "", html: '<div style="font-size:34px;line-height:34px;transform:translate(-50%,-90%)">📍</div>', iconSize: [0, 0] }) }).addTo(map);
      map.on("dragstart", () => setFollow(false));
      mapRef.current = map;
      setReady(true);
    });
    return () => { live = false; try { mapRef.current?.remove(); } catch { /* gone */ } mapRef.current = null; meRef.current = null; };
  }, [at.lat, at.lng]);

  // His own dot, live while this page is open.
  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) { setOff("Location is off on this phone."); return; }
    const id = navigator.geolocation.watchPosition(
      (p) => { setOff(""); setMe({ lat: p.coords.latitude, lng: p.coords.longitude }); },
      (e) => setOff(e.code === 1 ? "Turn on location for this app to see yourself on the map." : "Looking for you…"),
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !me) return;
    void import("leaflet").then((mod) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const L = (mod as any).default || mod;
      if (!meRef.current) {
        meRef.current = L.marker([me.lat, me.lng], { icon: L.divIcon({ className: "", html: '<div style="width:22px;height:22px;border-radius:50%;background:#0a84ff;border:4px solid #fff;box-shadow:0 0 0 8px rgba(10,132,255,.3);transform:translate(-50%,-50%)"></div>', iconSize: [0, 0] }) }).addTo(map);
        map.fitBounds([[me.lat, me.lng], [at.lat, at.lng]], { padding: [36, 36], maxZoom: 17 });
      } else {
        meRef.current.setLatLng([me.lat, me.lng]);
        if (follow) map.panTo([me.lat, me.lng], { animate: true });
      }
      // The road: again when he has moved 120 m from where it was last drawn from.
      const from = routedFrom.current;
      if (meters(me, at) > 60 && (!from || meters(from, me) > 120)) {
        routedFrom.current = me;
        void fetchRoadRoute([me, at]).then((road) => {
          if (!road || road.path.length < 2 || mapRef.current !== map) return;
          if (lineRef.current) lineRef.current.setLatLngs(road.path);
          else lineRef.current = L.polyline(road.path, { color: "#0a84ff", weight: 6, opacity: 0.95, lineJoin: "round", interactive: false }).addTo(map);
          setRoute({ minutes: road.minutes, miles: road.miles });
        });
      }
    });
  }, [me, ready, at.lat, at.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  const d = me ? meters(me, at) : null;
  return (
    <div data-hpd-smoke="worker-map" style={{ position: "relative", margin: "10px 0", borderRadius: 18, overflow: "hidden", border: "1px solid #2c2c2e" }}>
      <div ref={node} style={{ height: 300, background: "#1b2733" }} aria-label={label} />
      {!follow ? <button type="button" data-hpd-smoke="worker-map-follow" onClick={() => { setFollow(true); if (me) mapRef.current?.panTo([me.lat, me.lng]); }} style={{ position: "absolute", right: 10, top: 10, zIndex: 500, padding: "8px 12px", borderRadius: 999, border: 0, background: "#0a84ff", color: "#fff", fontSize: 15, fontWeight: 800 }}>📍 Follow me</button> : null}
      <div data-hpd-smoke="worker-map-far" style={{ position: "absolute", left: 10, bottom: 10, zIndex: 500, padding: "6px 10px", borderRadius: 10, background: "rgba(0,0,0,.78)", color: "#fff", fontSize: 15, fontWeight: 800 }}>
        {d !== null ? (d < 60 ? "🔵 You're at the building" : route ? `🔵 You · ${route.minutes} min · ${route.miles.toFixed(1)} mi by road` : `🔵 You · ${far(d)} away`) : off || "Looking for you…"}
      </div>
    </div>
  );
}
