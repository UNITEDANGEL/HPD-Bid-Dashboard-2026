"use client";

import { SKIP_REASONS, WORKER_OUTCOMES, skipNote, skipText, unskipText, workerOutcomeText, type WorkerOutcomeKey } from "../../lib/worker-outcome";
import { useEffect, useRef, useState } from "react";
import "../ios-app.css";
import "./worker-glow.css";
import "./worker-card.css";
import "../field-command/motion.css";
import Skeleton from "../field-command/Skeleton";
import { installTapFeel } from "../field-command/motion";
import { TEST_JOB, TEST_JOB_ID } from "../../lib/test-job";
import { addToWorkerList, readWorkerHash, readWorkerList, workerHashCut, workerJobHash, type WorkerJob, type WorkerListJob } from "../../lib/worker-link";
import { workFull, workOnePlace, workPlaces, workRooms, workWhere } from "../../lib/crew-share";
import { jobSummary, lineText } from "../../lib/job-summary";
import { judgePhoto } from "../../lib/worker-photo-quality";
import { finishByText, nyDay } from "../../lib/award-countdown";
import { labelWorkerPhoto } from "../../lib/field-photo-store";
import { keepLang, makeT, startLang, type Lang } from "../../lib/worker-lang";
import WorkerInstall from "./WorkerInstall";
import { dayOrder, groupStops, metersBetween as apart, milesText, routeUrl, type Stop } from "../../lib/worker-route";
import { keepLeft, leftPlaces, readLeft } from "../../lib/worker-left";
import { smsHref } from "../../lib/tenant-text";
import { buyText, materialList } from "../../lib/material-list";
import { loadMeasured } from "../../lib/measured-size";
import { HPD_STATUS_WORKER_URL } from "../../lib/paperwork";
import { WorkerBuilding } from "./WorkerBuilding";
import { WorkerAppointment } from "./WorkerAppointment";
import { workerResetText } from "../../lib/card-reset";
import { photoChecklist } from "../../lib/photo-checklist";
import { getLocation } from "../../lib/locate";
import WorkerMap from "./WorkerMap";
import WorkerPages from "./WorkerPages";
import { tenantFromDescription } from "../../lib/desc-tenant";
import { dropMedia, dropMsg, keepMedia, keepMsg, signalProblem, waitingMedia, waitingMsgs } from "../../lib/worker-outbox";
import { autoRegisterPush, pushState, turnOnPush, type PushState } from "../../lib/push";
// 🧪 21 Dec: the test job isn't in the public job list; its worker page reads the sample job.
const withTestJob = (rows: Record<string, unknown>[]) => (rows.some((x) => String(x.OMO || "") === TEST_JOB_ID) ? rows : [...rows, TEST_JOB as unknown as Record<string, unknown>]);

const tel = (p: string) => `tel:${String(p).replace(/[^\d+]/g, "")}`;
// 📅 Plan 30: a return visit (…&r=PLACE~PLACE) keeps its own progress on the phone, so the first visit's photos, steps
// and Can't do marks don't carry over (the first visit stays saved under the plain key).
let visitTag = "";
const key = (id: string) => `hpd-worker-${id}${visitTag}`;
// "" = at the door (not started) · "noaccess" = couldn't get in · "work" = started (before photos) · "finish" = after photos.
type Stage = "" | "noaccess" | "work" | "finish";
// 🚪 What happened at the door (owner, 2 Dec: "no access, refused access or work done by others ... ask him to take a picture;
// he might not be able to take a picture, that's OK, just write I could not take image").
type Gate = "no_access" | "refused_access" | "completed_by_others";
const GATES: { key: Gate; smoke: string; color: string; label: string; sent: string; title: string; photo: string }[] = [
  { key: "no_access", smoke: "noaccess", color: "#ff453a", label: "🚪 No access: nobody let me in", sent: "🚪 No access sent to your boss. Now take a photo of the door or the building.", title: "🚪 No access. Take a photo of the door or the building for HPD (below).", photo: "🚪 Photo of the door (no access)" },
  { key: "refused_access", smoke: "refused", color: "#bf5af2", label: "🚫 Refused access: they won't let me work", sent: "🚫 Refused access sent to your boss. Now take a photo of the door or the building.", title: "🚫 Refused access. Take a photo of the door or the building for HPD (below).", photo: "🚫 Photo of the door (refused access)" },
  { key: "completed_by_others", smoke: "others", color: "#8e8e93", label: "👷 Already done by someone else", sent: "👷 Done by someone else sent to your boss. Now take a photo of the work that is already done.", title: "👷 Done by someone else. Take a photo of the work that is already done (below).", photo: "👷 Photo of the work already done" },
];
const NO_SIGNAL = "📶 No signal: kept on this phone. It goes to your boss by itself when signal comes back.";
type Item = { key: string; side: "before" | "after"; file: File; url: string; video: boolean; state: "local" | "sending" | "sent" | "failed"; pct: number; n: number; spot: string };
// 📍 Where in the apartment / building the photo is taken (owner, 25 Nov: "are we able to label the location where the picture
// is taken? Then you can do the numbering"): the worker taps one before taking photos; it is on the photo and in its name.
const SPOTS = ["Kitchen", "Bathroom", "Bedroom", "Living room", "Hallway", "Ceiling", "Window", "Door", "Stairs", "Basement", "Boiler room", "Roof", "Outside"];
const cleanSpot = (v: string) => { const t = String(v || "").replace(/[^\p{L}\p{N} #'-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 48); return t ? t[0].toUpperCase() + t.slice(1) : ""; };

function metersBetween(a: number, b: number, c: number, d: number) {
  const r = Math.PI / 180, dLat = (c - a) * r, dLng = (d - b) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * 6371000 * Math.asin(Math.sqrt(h)));
}

// 🌅 28 Dec: keeps the places he left without an AFTER photo on this phone, for the red tag on "All my jobs". Waits (ready)
// until the chat, the photos and HPD's places are all loaded, so a slow signal never clears it.
function KeepLeft({ id, ready, at, places }: { id: string; ready: boolean; at: string; places: string }) {
  useEffect(() => { if (ready) keepLeft(id, at, places ? places.split("\n") : []); }, [id, ready, at, places]);
  return null;
}

export default function WorkerPage() {
  const [job, setJob] = useState<WorkerJob | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => installTapFeel(), []); // 15 Dec: every tap answers at once (soft press + tiny tick)
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [finished, setFinished] = useState(false);
  const [again, setAgain] = useState(false); // 🔄 22 Dec: reset: the photos stay, the steps start over
  const [resetAsk, setResetAsk] = useState(false);
  const [stage, setStage] = useState<Stage>("");
  const [gate, setGate] = useState<Gate>("no_access");
  const [noPhoto, setNoPhoto] = useState(false);
  const [closedOut, setClosedOut] = useState(false);
  const [waitAt, setWaitAt] = useState<"" | "outside" | "door">(""); // ⏳ 18 Dec: where he waits after clocking in // 🚪 18 Dec: No access / Refused / Done by others closed out by itself
  const [outcome, setOutcome] = useState<WorkerOutcomeKey | "">("");
  const [gateAt, setGateAt] = useState("");
  const [outcomeNote, setOutcomeNote] = useState("");
  const [outcomeBusy, setOutcomeBusy] = useState(false);
  // 🚫 11 Dec: places he can't do, with the reason ("#9 Bulkhead door" -> "Alarm on the door"), and the place whose reasons are open.
  const [skip, setSkip] = useState<Record<string, string>>({});
  const [skipPick, setSkipPick] = useState("");
  const [skipOther, setSkipOther] = useState("");
  const [msg, setMsg] = useState("");
  // ✏️ 17 Dec: "or something custom": what he found, in his own words.
  const [found, setFound] = useState("");
  // The visit is on as soon as he taps it, even with no signal (the clock-in waits in the outbox).
  const [visitOn, setVisitOn] = useState(false);
  const [zoomPic, setZoomPic] = useState(""); // 17 Dec: tap a photo = big, tap again = small
  useEffect(() => { setVisitOn(false); setFoundSent(""); setFound(""); }, [job?.id]); // each job has its own visit
  const [foundSent, setFoundSent] = useState("");
  // 📄 17 Dec: HPD's own pages for this job (opened with his link's pass, this job only).
  const [itbFile, setItbFile] = useState("");
  // 🗣 English / Español (30 Nov idea 4).
  const [lang, setLang] = useState<Lang>("en");
  useEffect(() => { setLang(startLang()); }, []);
  const t = makeT(lang);
  // "Mon, Nov 23 (7 days late)": the days part in Spanish too.
  const byLang = (x: string) => (lang === "es" ? x.replace(/\((\d+) days? late\)/, "($1 días de atraso)").replace(/\((\d+) days? left\)/, "(faltan $1 días)").replace(/\bdue today\b/i, "es hoy") : x);
  const langBtn = <button type="button" data-hpd-smoke="worker-lang" data-lang={lang} onClick={() => { const n = lang === "es" ? "en" : "es"; setLang(n); keepLang(n); }} style={{ float: "right", margin: "4px 16px 0", padding: "6px 12px", borderRadius: 999, border: "2px solid #0a84ff", background: "transparent", color: "#0a84ff", fontSize: 16, fontWeight: 800 }}>{lang === "es" ? "🌐 English" : "🌐 Español"}</button>;
  const [cut, setCut] = useState(false);
  const [lookup, setLookup] = useState<"" | "ok" | "missing">("");
  const [items, setItems] = useState<Item[]>([]);
  // 📶 3 Dec (owner: "no signal ... as soon as he receives signal he should be able to forward it back to me"): messages kept
  // on this phone until there is signal (lib/worker-outbox); photos / videos too (their item shows ⏳ Waiting for signal).
  const [waitMsgs, setWaitMsgs] = useState(0);
  const itemsNow = useRef<Item[]>([]);
  itemsNow.current = items;
  const flushing = useRef(false);
  const announcedAfter = useRef(false); // 📸 the first After photo of this visit: one phone alert "After photos in" (plan item 60)
  const announced = useRef(false); // 📸 the first photo of this visit tells the boss's map "new from worker" (plan item 43)
  const [spot, setSpot] = useState("");
  // 📍 4 Dec (owner: "you keep asking him too many questions"): when HPD's description names only one place, the photo place
  // is picked by itself and the place buttons stay folded away (✏️ Change place opens them).
  const [spotAuto, setSpotAuto] = useState(false);
  const [spotOpen, setSpotOpen] = useState(false);
  const [typing, setTyping] = useState(false);
  type Retake = { side: "before" | "after"; where: string; video: boolean; mark?: string };
  const [chat, setChat] = useState<{ at: string; from: "boss" | "worker"; text: string; retake?: Retake; clock?: { kind: "in" | "out" } }[]>([]);
  // 🔁 28 Nov (owner: "delete any photo that the worker sent and ask him to retake it"): the boss's retake requests (from the
  // chat) stay on top in red until a new photo / video for that side and spot is sent from this phone.
  const [retook, setRetook] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const chatNow = useRef(chat); // the newest chat, for an upload that started before it loaded
  const askedTold = useRef(""); // the boss's ask already answered with every photo
  const [chatBusy, setChatBusy] = useState(false);
  const [chatErr, setChatErr] = useState("");
  const [sentCount, setSentCount] = useState<{ before: number; after: number }>({ before: 0, after: 0 });
  // ✅ 30 Nov idea list (owner: "build all 5"): what reached the job card (room checklist, 👍 from the boss), photos the
  // check didn't like (the worker decides: retake or send anyway), clock in / out with the place, and one link for all jobs.
  type Sent = { mediaId: string; side: "before" | "after"; where: string; video: boolean; ok: boolean };
  const [remote, setRemote] = useState<Sent[] | null>(null);
  const [doubt, setDoubt] = useState<{ key: string; side: "before" | "after"; file: File; url: string; reason: string; spot: string }[]>([]);
  const [spotAt, setSpotAt] = useState<{ lat: number; lng: number } | null>(null);
  const [clockBusy, setClockBusy] = useState(false);
  // 🚪 Plan 10 Dec (clock-out check): Clock out with a place still missing its AFTER photo = the page names it first.
  const [outCheck, setOutCheck] = useState(false);
  const [list, setList] = useState<WorkerListJob[] | null>(null);
  const [listRows, setListRows] = useState<Record<string, { address: string; by: string; where: string; award?: string; lat?: number; lng?: number }>>({});
  // 📲 18 Dec: when the boss sent each job (from the boss's Start visit / Send), for "🆕 came in today" and the order.
  const [sentMap, setSentMap] = useState<Record<string, string>>({});
  // 🗺 1 Dec idea 5: the day in order (nearest first from where the phone is) and one route button.
  const [order, setOrder] = useState<{ ids: string[]; from: { lat: number; lng: number } | null } | null>(null);
  const [orderBusy, setOrderBusy] = useState(false);
  // 🚗 1 Dec idea 1: On my way.
  const [wayBusy, setWayBusy] = useState(false);
  const [listHash, setListHash] = useState("");
  // 🔔 13 Dec plan item 4: his phone rings when the boss sends him a new job (alerts turned on from his My jobs icon;
  // never on the boss's own phone). ?new=<OMO> = he tapped that alert.
  const [alertState, setAlertState] = useState<PushState | "boss" | "">("");
  const [alertMsg, setAlertMsg] = useState("");
  const [alertBusy, setAlertBusy] = useState(false);
  const [newJob, setNewJob] = useState("");
  useEffect(() => {
    let boss = false;
    try { boss = localStorage.getItem("hpd-boss-phone") === "1"; } catch { /* private mode */ }
    if (boss) { setAlertState("boss"); return; }
    void pushState().then((st) => { setAlertState(st); if (st === "on" || (typeof Notification !== "undefined" && Notification.permission === "granted")) void autoRegisterPush(fetch, "worker"); });
  }, []);
  const alertsBox = alertState === "" || alertState === "boss" || alertState === "unsupported" ? null : (
    <div data-hpd-smoke="worker-alerts" data-state={alertState} style={{ margin: "0 0 12px", padding: 12, borderRadius: 14, background: alertState === "on" ? "rgba(48,161,78,.15)" : "rgba(10,132,255,.12)" }}>
      {alertState === "on"
        ? <p style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>{t("🔔 Alerts on: your phone rings when your boss sends you a new job.")}</p>
        : <button type="button" disabled={alertBusy} data-hpd-smoke="worker-alerts-on" onClick={async () => { setAlertBusy(true); try { const r = await turnOnPush(fetch, "worker"); setAlertMsg(r.ok ? "" : r.message); setAlertState(r.ok ? "on" : await pushState()); } catch (e) { setAlertMsg(String((e as Error)?.message || e)); } setAlertBusy(false); }} style={{ display: "block", width: "100%", padding: 14, borderRadius: 14, border: 0, background: "#0a84ff", color: "#fff", fontSize: 20, fontWeight: 700 }}>{alertBusy ? t("Turning on…") : t("🔔 Ring my phone for new jobs")}</button>}
      {alertMsg ? <p data-hpd-smoke="worker-alerts-msg" style={{ margin: "8px 0 0", fontSize: 16 }}>{alertMsg}</p> : null}
    </div>
  );
  const newJobBox = newJob ? <p data-hpd-smoke="worker-new-job" style={{ margin: "0 0 12px", padding: 12, borderRadius: 14, background: "rgba(255,159,10,.18)", fontSize: 19, fontWeight: 700 }}>🆕 {newJob}: {t("your boss sent you this job. Open his message and tap the link in it.")}</p> : null;

  useEffect(() => {
    // 30 Nov (owner: "once the Worker clicks on the link, the job should be automatically added to the list"): every job
    // link opened here joins this phone's job list (and a list link adds its jobs to it), so "‹ All my jobs" has them all.
    let stored = "";
    try { stored = localStorage.getItem("hpd-worker-list") || ""; } catch { /* private mode */ }
    // 📲 13 Dec (owner: "the worker gets his own app icon"): his Home Screen icon opens /worker/ with no link in it, so it
    // opens the job list this phone keeps.
    // 🔔 He tapped the New job alert (/worker/?new=<OMO>): the job opens if this phone already has its link, otherwise
    // his list (or this page) says to open the boss's message.
    const fresh = (new URLSearchParams(window.location.search).get("new") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);
    let freshLink = "";
    try { freshLink = fresh ? localStorage.getItem(`hpd-worker-link-${fresh}`) || "" : ""; } catch { /* private mode */ }
    if (fresh && freshLink.startsWith("#")) history.replaceState(null, "", `/worker/${freshLink}`);
    else if (fresh) setNewJob(fresh);
    if (window.location.hash.length < 2 && stored.startsWith("#")) history.replaceState(null, "", `/worker/${stored}`);
    const incoming = readWorkerList(window.location.hash);
    const one = incoming ? null : readWorkerHash(window.location.hash);
    const merged = addToWorkerList(stored, incoming || (one?.pass ? [{ id: one.id, pass: one.pass, apt: one.apt, phone: one.tenant?.phone, name: one.tenant?.name }] : []));
    try {
      if (merged) localStorage.setItem("hpd-worker-list", merged);
      // The job's own link (with the tenant and the super) is kept, so opening it from the list shows them too.
      const linkKey = one ? `hpd-worker-link-${one.id}` : "";
      if (one?.pass && window.location.hash.length >= (localStorage.getItem(linkKey) || "").length) localStorage.setItem(linkKey, window.location.hash);
    } catch { /* private mode */ }
    const all = incoming ? readWorkerList(merged) || incoming : null;
    setListHash(all ? "" : merged);
    if (all) {
      setList(all);
      setReady(true);
      void fetch("/data/COA_Fetcher_2026.json").then((r) => r.json()).then((d) => {
        const rows: Record<string, unknown>[] = withTestJob(Array.isArray(d) ? d : d?.jobs || []);
        const out: Record<string, { address: string; by: string; where: string; award?: string; lat?: number; lng?: number }> = {};
        for (const x of all) {
          const row = rows.find((y) => String(y.OMO || "") === x.id);
          if (!row) { out[x.id] = { address: "", by: "", where: "" }; continue; }
          const s = (k: string) => String(row[k] || "").trim();
          const text = ["ItbPage3Description", "JobDescription", "Job_Description"].map(s).sort((a, b) => b.length - a.length)[0];
          const lat = Number(row.Latitude ?? row.latitude), lng = Number(row.Longitude ?? row.longitude);
          out[x.id] = { address: s("BuildingAddress").replace(/,\s*\d{5}$/, ""), by: s("WorkCompletionDate"), award: s("AwardDate"), where: workWhere(text, x.apt) || "", ...(Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng) ? { lat, lng } : {}) };
        }
        setListRows(out);
        try { localStorage.setItem("hpd-worker-rows", JSON.stringify(out)); } catch { /* private mode / full */ }
      }).catch(() => {
        // 📶 15 Dec: no signal: the addresses this phone saw last time (the job numbers still show without them).
        try { const kept = JSON.parse(localStorage.getItem("hpd-worker-rows") || "null"); if (kept && typeof kept === "object") setListRows(kept); } catch { /* private mode */ }
      });
      return;
    }
    const j = readWorkerHash(window.location.hash);
    visitTag = j?.revisit?.length ? `-rv-${j.revisit.join("~").toLowerCase().replace(/[^a-z0-9~]+/g, "_").slice(0, 80)}` : "";
    setJob(j);
    setCut(workerHashCut(window.location.hash));
    setReady(true);
    if (j) { try { const s = JSON.parse(localStorage.getItem(key(j.id)) || "{}"); setDone(s.done || {}); setFinished(!!s.finished); setAgain(!!s.again); if (["noaccess", "work", "finish"].includes(s.stage)) setStage(s.stage); if (GATES.some((g) => g.key === s.gate)) setGate(s.gate); if (typeof s.gateAt === "string") setGateAt(s.gateAt); setNoPhoto(!!s.noPhoto); if (s.spot) setSpot(cleanSpot(s.spot)); if (s.sent) setSentCount({ before: Number(s.sent.before) || 0, after: Number(s.sent.after) || 0 }); if (Array.isArray(s.retook)) setRetook(s.retook.map(String)); if (s.skip && typeof s.skip === "object") setSkip(Object.fromEntries(Object.entries(s.skip).filter(([p, r]) => p && typeof r === "string").map(([p, r]) => [String(p), String(r)]))); } catch { /* private mode */ } }
    // The short link has only the job number (+ apartment / tenant / super): the address, the work, where it is and HPD's
    // full description come from the site's public job list (no tenant data there).
    // 📶 15 Dec (owner: "Works with no signal: his job is saved on his phone"): what the job list gave is kept on this phone
    // (hpd-worker-job-<OMO>), so the job opens with its address and work even with no signal in the basement.
    type Got = { full?: string; address?: string; apt?: string; by?: string; work?: string[]; where?: string; lat?: number; lng?: number };
    const fill = (g: Got) => {
      if (Number.isFinite(g.lat) && Number.isFinite(g.lng) && (g.lat || g.lng)) setSpotAt({ lat: Number(g.lat), lng: Number(g.lng) });
      setJob((cur) => (cur && j && cur.id === j.id ? { ...cur, full: cur.full || g.full || undefined, address: cur.address || g.address || "", apt: cur.apt || g.apt || undefined,
        by: cur.by || g.by || undefined, work: cur.work.length ? cur.work : (g.work || []).slice(0, 8),
        where: cur.where || g.where || undefined } : cur));
      setLookup("ok");
    };
    const savedKey = j ? `hpd-worker-job-${j.id}` : "";
    let saved: Got | null = null;
    try { saved = savedKey ? JSON.parse(localStorage.getItem(savedKey) || "null") : null; } catch { /* private mode */ }
    if (j && (!j.full || !j.address) && saved) fill(saved);
    if (j && (!j.full || !j.address)) {
      void fetch("/data/COA_Fetcher_2026.json").then((r) => r.json()).then((d) => {
        const rows: Record<string, unknown>[] = withTestJob(Array.isArray(d) ? d : d?.jobs || []);
        const row = rows.find((x) => String(x.OMO || "") === j.id);
        if (!row) { if (!j.address && !saved) setLookup("missing"); return; }
        const s = (k: string) => String(row[k] || "").trim();
        const lat = Number(row.Latitude ?? row.latitude), lng = Number(row.Longitude ?? row.longitude);
        const text = ["ItbPage3Description", "JobDescription", "Job_Description"].map(s).sort((a, b) => b.length - a.length)[0];
        const apt = j.apt || s("ApartmentUnit") || s("ItbTenantApartment") || undefined;
        const got: Got = { full: workFull(text) || undefined, address: s("BuildingAddress") || s("Location"), apt, by: s("WorkCompletionDate") || undefined,
          work: jobSummary(text).lines.map(lineText).slice(0, 8), where: workWhere(text, apt) || undefined,
          ...(Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng) ? { lat, lng } : {}) };
        try { localStorage.setItem(savedKey, JSON.stringify(got)); } catch { /* private mode / full */ }
        fill(got);
      }).catch(() => { if (!j.address && !saved) setLookup("missing"); });
    }
  }, []);
  // 📄 HPD's invitation file for this job (public job list), shown as pages with his link's pass.
  useEffect(() => {
    if (!job?.id || !job.pass) return;
    let live = true;
    void fetch("/data/COA_Fetcher_2026.json").then((r) => r.json()).then((d) => {
      const rows: Record<string, unknown>[] = withTestJob(Array.isArray(d) ? d : d?.jobs || []);
      const row = rows.find((x) => String(x.OMO || "") === job.id);
      const f = String(row?.ITBFile || row?.itbFile || "");
      if (live && f.startsWith(`${job.id}_`)) setItbFile(f);
    }).catch(() => {});
    return () => { live = false; };
  }, [job?.id, job?.pass]);
  // 📏 The size the owner measured on the bid (kept with the job) replaces HPD's in What to buy.
  const [measuredHere, setMeasuredHere] = useState<Record<string, number>>({});
  useEffect(() => { const id = job?.id; if (!id) return; let live = true; void loadMeasured(HPD_STATUS_WORKER_URL, job?.pass && !navigator.webdriver ? { job: id, pass: job.pass } : undefined).then((m) => { if (live) setMeasuredHere(m[id] || {}); }); return () => { live = false; }; }, [job?.id]);
  const onePlace = (() => { if (!job) return ""; return workOnePlace(workRooms(job.full || job.work.join("\n"))); })();
  useEffect(() => {
    if (!onePlace) return;
    setSpot((cur) => { if (cur) return cur; setSpotAuto(true); return onePlace; });
  }, [onePlace]);
  // 🏷 Plan item 4 (7 Dec): several places in HPD's description = the page asks one place at a time ("📍 Bathroom: before?"),
  // the first place still missing that side; once its photo is taken it moves on to the next. A place he picks himself stays.
  const [spotAsk, setSpotAsk] = useState("");
  const askPlaces = (() => {
    if (!job) return [] as string[];
    // 📅 Return visit: only the places the boss sent back (HPD's spelling when it matches).
    if (job.revisit?.length) { const all = onePlace ? [onePlace] : workPlaces(workRooms(job.full || job.work.join("\n"))); return job.revisit.map((r) => all.find((p) => p.toLowerCase() === r.toLowerCase()) || r); }
    if (onePlace) return [] as string[];
    const p = workPlaces(workRooms(job.full || job.work.join("\n"))); return p.length > 1 ? p : [];
  })();
  const askSide: "before" | "after" = finished || stage === "finish" || items.some((x) => x.side === "after") || sentCount.after > 0 ? "after" : "before";
  const shotIn = (p: string, side: "before" | "after") => items.some((x) => x.side === side && (x.spot || "").toLowerCase() === p.toLowerCase()) || (remote || []).some((f) => f.side === side && (f.where || "").toLowerCase() === p.toLowerCase());
  const skipped = (p: string) => Object.keys(skip).some((k) => k.toLowerCase() === p.toLowerCase());
  const askLeft = askPlaces.filter((p) => !shotIn(p, askSide) && !skipped(p));
  const askNext = askLeft[0] || "";
  // 📍 Plan 9 Dec item 16: with 2+ places in HPD's job, every Take photo button also says which place it is for.
  const placeTag = (k: string) => (askPlaces.length > 1 && spot ? <small data-hpd-smoke={`worker-place-tag-${k}`} style={{ display: "block", fontSize: 15, fontWeight: 800, marginTop: 2 }}>📍 {spot}</small> : null);
  useEffect(() => {
    if (!askNext) return;
    setSpot((cur) => (cur && cur !== spotAsk ? cur : askNext));
    setSpotAsk(askNext);
    setSpotOpen(false);
  }, [askNext]); // eslint-disable-line react-hooks/exhaustive-deps
  // 📸 28 Dec (auto upgrade): the boss asked for an after photo ("Send the after photo of: ..."): once this one is on Drive,
  // the server checks whether every place he asked for is in and his phone rings. Asked once more 5 s later (Drive's list can lag).
  async function tellAskedIn(head: Record<string, string>) {
    const seen = chatNow.current;
    const ask = seen.filter((m) => m.from === "boss" && m.text.startsWith("Send the after photo of:")).pop();
    // 📅 29 Dec: on a return visit (this link, or one opened on this phone before) the server also checks the boss's 🚫 places.
    let back = !!job?.revisit?.length;
    try { back = back || Object.keys(localStorage).some((k) => k.startsWith(`hpd-worker-${job?.id}-rv-`)); } catch { /* private mode */ }
    if (!back && ((seen.length && !ask) || (ask && askedTold.current === ask.at))) return;
    for (let i = 0; i < 2; i++) {
      try {
        const r = await fetch("/api/drive/worker-chat", { method: "POST", headers: { ...head, "Content-Type": "application/json" }, body: JSON.stringify({ askedIn: true, ...(back ? { revisit: true } : {}) }) });
        const d = await r.json().catch(() => ({}));
        if (d.told && ask) askedTold.current = ask.at;
        const visitOk = !back || d.visit?.told || d.visit?.asked === false;
        if (r.ok && (d.told || d.asked === false) && visitOk) return;
      } catch { /* no signal: the second try */ }
      if (!i) await new Promise((ok) => setTimeout(ok, 5000));
    }
  }
  // 📤 Each photo / video goes to the job card as soon as it's taken (with the link's pass), in 4 MB pieces, so a video
  // doesn't need a strong signal all at once. Without a pass (an older link) they wait for the WhatsApp button.
  async function send(x: Item): Promise<boolean> {
    if (!job?.pass) return false;
    const set = (patch: Partial<Item>) => setItems((all) => all.map((y) => (y.key === x.key ? { ...y, ...patch } : y)));
    set({ state: "sending", pct: 0 });
    const head = { "X-HPD-Job": job.id, "X-HPD-Pass": job.pass };
    const type = x.file.type || (x.video ? "video/mp4" : "image/jpeg");
    try {
      const r = await fetch("/api/drive/worker-start", { method: "POST", headers: { ...head, "Content-Type": "application/json" }, body: JSON.stringify({ mediaId: x.key, size: x.file.size, mimeType: type, side: x.side, where: x.spot, n: x.n, takenAt: new Date(x.file.lastModified || Date.now()).toISOString(), address: job.address || "", apt: job.apt || "", labeled: !x.video && /\blabeled\b/i.test(x.file.name), ...(announced.current ? {} : { announce: true }), ...(x.side === "after" && !announcedAfter.current ? { afterIn: true } : {}) }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { set({ state: "failed" }); setMsg(signalProblem(r.status) ? t(NO_SIGNAL) : d.error || "Not sent. Tap ↻ Send again."); return false; }
      announced.current = true;
      if (x.side === "after") announcedAfter.current = true;
      if (!d.done) {
        const PIECE = 4 * 1024 * 1024;
        let at = 0;
        for (let tries = 0; at < x.file.size && tries < 400; tries++) {
          const piece = x.file.slice(at, Math.min(at + PIECE, x.file.size));
          const p = await fetch("/api/drive/worker-piece", { method: "POST", headers: { ...head, "Content-Type": "application/octet-stream", "X-HPD-Session": encodeURIComponent(d.session), "X-HPD-Start": String(at), "X-HPD-Total": String(x.file.size) }, body: piece });
          const q = await p.json().catch(() => ({}));
          if (q.done) { at = x.file.size; break; }
          if (!p.ok || typeof q.saved !== "number") { set({ state: "failed" }); setMsg(signalProblem(p.status) ? t(NO_SIGNAL) : q.error || "Not sent. Tap ↻ Send again."); return false; }
          at = q.saved;
          set({ pct: Math.round((at / x.file.size) * 100) });
        }
      }
      set({ state: "sent", pct: 100 });
      void dropMedia(x.key);
      if (x.side === "after") void tellAskedIn(head);
      const fixed = openRetakes.current.filter((m) => m.retake!.side === x.side && m.retake!.video === x.video && (!m.retake!.where || m.retake!.where.toLowerCase() === x.spot.toLowerCase())).slice(0, 1).map((m) => m.at);
      if (fixed.length) setRetook((o) => { const next = [...o, ...fixed].slice(-100); try { const k = key(job.id); const s0 = JSON.parse(localStorage.getItem(k) || "{}"); localStorage.setItem(k, JSON.stringify({ ...s0, retook: next })); } catch { /* private mode */ } return next; });
      setSentCount((c) => { const next = { ...c, [x.side]: c[x.side] + 1 }; try { const k = key(job.id); const o = JSON.parse(localStorage.getItem(k) || "{}"); localStorage.setItem(k, JSON.stringify({ ...o, sent: next })); } catch { /* private mode */ } return next; });
      return true;
    } catch { set({ state: "failed" }); setMsg(t(NO_SIGNAL)); return false; }
  }
  // 💬 Chat with the boss (owner, 26 Nov: "instead of WhatsApp can we communicate ... a chat or an app"): on this page, with
  // the link's pass; the boss answers from the job card. Looks for new messages every 15 seconds while the page is open.
  async function talk(text = "", clock?: Record<string, unknown>, done = false) {
    if (!job?.pass) return false;
    try {
      const r = await fetch("/api/drive/worker-chat", { method: "POST", headers: { "X-HPD-Job": job.id, "X-HPD-Pass": job.pass, "Content-Type": "application/json" }, body: JSON.stringify({ ...(text ? { text } : {}), ...(clock ? { clock } : {}), ...(done ? { done: true } : {}), files: true }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { if ((text || clock || done) && signalProblem(r.status)) return queue(text, clock, done); setChatErr(d.error || "No signal? Try again."); return false; }
      setChat(Array.isArray(d.messages) ? d.messages : []);
      if (Array.isArray(d.files)) setRemote(d.files);
      setChatErr("");
      return true;
    } catch { if (text || clock || done) return queue(text, clock, done); setChatErr("No signal? Try again."); return false; }
  }
  function queue(text: string, clock?: Record<string, unknown>, done = false) {
    if (!job) return false;
    setWaitMsgs(keepMsg(job.id, { ...(text ? { text } : {}), ...(clock ? { clock } : {}), ...(done ? { done: true } : {}) }));
    return true;
  }
  // Sends what waits on this phone: messages first (in order), then photos / videos. Every 20 s, when signal comes back
  // (online) and when the page is opened again.
  async function flush() {
    if (!job?.pass || flushing.current) return;
    flushing.current = true;
    try {
      const kept = () => waitingMsgs(job.id).length + itemsNow.current.filter((y) => y.state === "failed" && !went.has(y.key)).length;
      // 30 Dec: a photo in the middle of a try ("sending") isn't in or out yet: no number is told until it's settled (a check
      // landing right as a try failed told the boss's card 0 while the photo was still here). The next check tells it.
      const went = new Set<string>();
      const settled = () => !itemsNow.current.some((y) => y.state === "sending" && !went.has(y.key));
      if (kept() > 0) await reportWaiting(kept());
      for (const m of waitingMsgs(job.id)) {
        try {
          const r = await fetch("/api/drive/worker-chat", { method: "POST", headers: { "X-HPD-Job": job.id, "X-HPD-Pass": job.pass, "Content-Type": "application/json" }, body: JSON.stringify({ ...(m.text ? { text: m.text } : {}), ...(m.clock ? { clock: m.clock } : {}), ...(m.done ? { done: true } : {}), files: true }) });
          const d = await r.json().catch(() => ({}));
          if (!r.ok && signalProblem(r.status)) break;
          dropMsg(job.id, m.id);
          if (Array.isArray(d.messages)) setChat(d.messages);
        } catch { break; }
      }
      setWaitMsgs(waitingMsgs(job.id).length);
      for (const x of itemsNow.current.filter((y) => y.state === "failed")) if (await send(x)) went.add(x.key);
      if (settled()) await reportWaiting(kept());
    } finally { flushing.current = false; }
  }
  // 📶 15 Dec (owner: "Your card shows N waiting on his phone"): whenever this phone reaches the internet it tells the boss's
  // job card how many photos / messages are still kept here (0 once all are in). Only when the number changed, so the
  // shared record isn't written every 20 seconds.
  async function reportWaiting(n: number) {
    if (!job?.pass) return;
    const k = `hpd-worker-waiting-${job.id}`;
    let last = -1;
    try { last = Number(localStorage.getItem(k) ?? -1); } catch { /* private mode */ }
    if (last === n || (last < 0 && n === 0)) return;
    try {
      const r = await fetch("/api/drive/worker-chat", { method: "POST", headers: { "X-HPD-Job": job.id, "X-HPD-Pass": job.pass, "Content-Type": "application/json" }, body: JSON.stringify({ waiting: n }) });
      if (r.ok) { try { localStorage.setItem(k, String(n)); } catch { /* private mode */ } }
    } catch { /* no signal: the next try */ }
  }
  useEffect(() => {
    if (!job?.pass) return;
    const id = job.id;
    setWaitMsgs(waitingMsgs(id).length);
    void waitingMedia(id).then((kept) => {
      const back: Item[] = kept.map((m) => { const file = new File([m.blob], m.name, { type: m.type, lastModified: m.lastModified }); return { key: m.key, side: m.side, file, url: URL.createObjectURL(file), video: m.video, state: "failed", pct: 0, n: m.n, spot: m.spot }; });
      if (back.length) setItems((o) => [...o, ...back.filter((b) => !o.some((y) => y.key === b.key))]);
      window.setTimeout(() => void flush(), 500);
    });
    const tick = window.setInterval(() => void flush(), 20000);
    const now = () => { if (document.visibilityState === "visible") void flush(); };
    window.addEventListener("online", now);
    document.addEventListener("visibilitychange", now);
    return () => { window.clearInterval(tick); window.removeEventListener("online", now); document.removeEventListener("visibilitychange", now); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.id, job?.pass]);
  // 👀 Opened (11 Dec): tell the boss once per 30 minutes per job; on the boss's own phone it isn't counted.
  const [bossPhone, setBossPhone] = useState(false);
  useEffect(() => {
    if (!job?.pass) return;
    let boss = false;
    try { boss = localStorage.getItem("hpd-boss-phone") === "1"; } catch {}
    setBossPhone(boss);
    const k = `hpd-worker-opened-${job.id}`;
    let last = 0;
    try { last = Number(localStorage.getItem(k)) || 0; } catch {}
    if (Date.now() - last < 30 * 60000) return;
    void fetch("/api/drive/worker-chat", { method: "POST", headers: { "X-HPD-Job": job.id, "X-HPD-Pass": job.pass, "Content-Type": "application/json" }, body: JSON.stringify({ opened: true, ...(boss ? { boss: true } : {}) }) })
      .then((r) => r.json().catch(() => ({})).then((d: { counted?: boolean; boss?: boolean }) => { if (d.boss) setBossPhone(true); if (r.ok && (d.counted || d.boss)) { try { localStorage.setItem(k, String(Date.now())); } catch {} } }))
      .catch(() => {});
  }, [job?.id, job?.pass]);
  useEffect(() => {
    if (!job?.pass) return;
    void talk();
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void talk(); }, 15000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.id, job?.pass]);
  // 🕘 Clock in / out: the phone's place (when the worker allows it) and how far it is from the building.
  async function clockIt(kind: "in" | "out", left: string[] = []) {
    if (clockBusy) return;
    setClockBusy(true);
    // iPhone: precise first, then the normal location when GPS times out (lib/locate).
    const pos = await getLocation({ preciseMs: 10000, maxAgeMs: 60000 }).catch(() => null);
    // 🚪 Clock out anyway (plan item 22): the places still missing an after photo go too, so the boss's alert names them.
    const c: Record<string, unknown> = { kind, ...(kind === "out" && left.length ? { left } : {}) };
    if (pos) {
      c.lat = pos.lat; c.lng = pos.lng;
      if (spotAt) c.dist = metersBetween(pos.lat, pos.lng, spotAt.lat, spotAt.lng);
    }
    const ok = await talk("", c);
    setClockBusy(false);
    setMsg(ok ? `${t(kind === "in" ? "🟢 Clocked in: your boss sees it" : "🔴 Clocked out: your boss sees it")} ${t(pos ? "with your place." : "(your place wasn't shared).")}` : t("Not sent: no signal? Tap again."));
  }
  // 🚗 On my way (1 Dec idea 1): the tenant gets one text from the business number (or the phone's Messages opens with
  // it), and the boss sees it in the chat.
  async function onMyWay(minutes: number) {
    if (!job?.pass || wayBusy) return;
    setWayBusy(true);
    const phone = job.tenant?.phone || "";
    const fallback = `Hello, this is the repair worker for the NYC HPD repair${job.address ? ` at ${job.address.replace(/,\s*\d{5}$/, "")}` : ""} (HPD work order ${job.id}). I'm on my way, about ${minutes} minutes. Please make sure someone is home to let me in. Thank you!`;
    let d: { messages?: typeof chat; texted?: boolean; why?: string; text?: string; error?: string } = {};
    try {
      const r = await fetch("/api/drive/worker-chat", { method: "POST", headers: { "X-HPD-Job": job.id, "X-HPD-Pass": job.pass, "Content-Type": "application/json" }, body: JSON.stringify({ onway: true, minutes, phone, address: addr }) });
      d = await r.json().catch(() => ({}));
      if (!r.ok) d = { error: d.error || "No signal? Try again." };
    } catch { d = { error: "No signal? Try again." }; }
    setWayBusy(false);
    if (Array.isArray(d.messages)) setChat(d.messages);
    if (d.texted) { setMsg(`${t("✓ The tenant got a text: you're on the way.")} (${minutes} min)`); return; }
    if (d.why === "already") { setMsg(t("Already told in the last 2 hours.")); return; }
    if (phone) { window.location.href = smsHref(phone, d.text || fallback); setMsg(t("Messages opened with the text: tap Send.")); return; }
    setMsg(d.error ? t("Not sent: no signal? Tap again.") : t("✓ Your boss knows you're on the way."));
  }
  const lastClockMsg = [...chat].reverse().find((m) => m.clock);
  const lastClock = lastClockMsg?.clock?.kind || "";
  const visitStarted = !job?.pass || lastClock === "in" || (visitOn && lastClock !== "out");
  // ⏱ Clocked-in timer (owner, 2 Dec: "when it's clocked in we need a timer over there ... he's walking to the job"):
  // counts from the clock in, every second, until he clocks out.
  const clockInAt = lastClock === "in" ? Date.parse(lastClockMsg?.at || "") : NaN;
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!Number.isFinite(clockInAt)) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [clockInAt]);
  const clockedFor = Number.isFinite(clockInAt) ? (() => { const s = Math.max(0, Math.floor((nowMs - clockInAt) / 1000)); return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; })() : "";
  // 👷 Live spot (plan, 2 Dec item 3): while clocked in, the phone's place goes to the boss's map every 2 minutes (only while
  // this page is open; kept in the boss's own Google Drive, cleared at clock out).
  // 🚗 11 Dec (owner: "once he opens the link we should have established connection ... I should know ... the location"):
  // also from his 🚗 On my way (newer than his last clock in / out, in the last 2 hours) until he clocks in, so the job card
  // shows how far he is. Those spots don't count as "at the building" time and never send the "left the building" alert.
  const lastWay = [...chat].reverse().find((m) => m.from === "worker" && /^🚗 On my way/.test(m.text || ""));
  const onWay = !bossPhone && lastClock !== "in" && !!lastWay && Date.now() - Date.parse(lastWay.at) < 2 * 3600000 && (!lastClockMsg || lastWay.at > lastClockMsg.at);
  const spotMode = lastClock === "in" ? "in" : onWay ? "way" : "";
  useEffect(() => {
    if (!job?.pass || !spotMode) return;
    let last = 0;
    const send = async () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 30000) return;
      last = Date.now();
      const pos = await getLocation({ preciseMs: 10000, maxAgeMs: 60000 }).catch(() => null);
      if (!pos) return;
      try { await fetch("/api/drive/worker-chat", { method: "POST", headers: { "X-HPD-Job": job.id, "X-HPD-Pass": job.pass, "Content-Type": "application/json" }, body: JSON.stringify({ spot: { lat: pos.lat, lng: pos.lng, ...(spotAt ? { dist: Math.round(metersBetween(pos.lat, pos.lng, spotAt.lat, spotAt.lng)) } : {}), ...(spotMode === "way" ? { way: true } : {}) } }) }); } catch { /* no signal: next time */ }
    };
    // 🚶 (plan 6 Dec item 6) The distance to the building goes with it: far while clocked in -> one alert on the boss's phone.
    if (spotMode === "way") void send();
    const t = window.setInterval(() => void send(), 120000);
    const back = () => { if (document.visibilityState === "visible") void send(); };
    document.addEventListener("visibilitychange", back);
    return () => { window.clearInterval(t); document.removeEventListener("visibilitychange", back); };
  }, [job?.id, job?.pass, spotMode, spotAt]);
  const retakes = chat.filter((m) => m.from === "boss" && m.retake && !retook.includes(m.at));
  const openRetakes = useRef(retakes);
  chatNow.current = chat;
  // 📳 A new redo from the boss: the phone buzzes and the page goes to the red box (his camera is one tap away).
  const seenRetakes = useRef(-1);
  useEffect(() => {
    if (seenRetakes.current >= 0 && retakes.length > seenRetakes.current) {
      try { navigator.vibrate?.([200, 100, 200]); } catch { /* not on iPhone */ }
      window.setTimeout(() => document.querySelector('[data-hpd-smoke="worker-retake"]')?.scrollIntoView({ block: "start", behavior: "smooth" }), 50);
    }
    seenRetakes.current = retakes.length;
  }, [retakes.length]);
  openRetakes.current = retakes;
  // 🏷 The label printed on each photo (owner, 25 Nov): OMO, where in the building (from HPD's description: apartment /
  // bathroom / public hallway...), the address and the day it was taken.
  const buildingSpot = (j: WorkerJob) => j.where || (j.apt ? `Apt ${j.apt.replace(/^apt\.?\s*/i, "")}` : "");
  const place = (j: WorkerJob) => `${j.address.replace(/,\s*\d{5}$/, "")}${j.apt ? `, apt ${j.apt.replace(/^apt\.?\s*/i, "")}` : ""}`;
  // 18 Dec: a room's own 📷 button passes its room, so the photo is filed there even if another room was picked last.
  function addFiles(side: "before" | "after", e: React.ChangeEvent<HTMLInputElement>, room?: string) {
    const here = room || spot;
    if (room) { setSpot(room); setSpotAuto(false); }
    const fl = Array.from(e.target.files || []);
    e.target.value = "";
    void (async () => {
      const good: Item[] = [];
      const bad: typeof doubt = [];
      for (const f0 of fl) {
        const video = f0.type.startsWith("video/") || /\.(mov|mp4|m4v|3gp|webm)$/i.test(f0.name);
        // 🌑 Too dark / blurry (30 Nov): shown with the reason; the worker retakes it or sends it anyway (a dark basement).
        if (!video) { const v = await judgePhoto(f0); if (!v.ok) { bad.push({ key: `${f0.size}-${f0.lastModified}-${Math.random().toString(36).slice(2, 7)}`, side, file: f0, url: URL.createObjectURL(f0), reason: v.reason || "Not clear.", spot: here }); continue; } }
        good.push(await makeItem(side, f0, video, here, good));
      }
      if (bad.length) setDoubt((o) => [...o, ...bad]);
      if (good.length) { setItems((o) => [...o, ...good]); save({ ...done, [side === "before" ? "Before photos" : "After photos"]: true }, finished); }
      setMsg(bad.length ? `📷 ${t(bad[0].reason.replace(/, then retake\.$/, "."))} ${t("Look at it below: 📷 Retake or Send anyway.")}` : good.length ? `✓ ${good.length} ${side.toUpperCase()}${here ? ` (${here})` : ""} ${t("added.")}` : "");
      if (job?.pass) { for (const x of good) await keepItem(x); for (const x of good) await send(x); }
    })();
  }
  async function makeItem(side: "before" | "after", f0: File, video: boolean, where: string, more: Item[] = []): Promise<Item> {
    let f = f0;
    if (!video && job) { try { f = await labelWorkerPhoto(f, { jobId: job.id, side, address: place(job), location: where ? `${where.toUpperCase()} · ${buildingSpot(job)}`.replace(/ · $/, "") : buildingSpot(job) }); } catch { /* kept as taken: the job card labels it */ } }
    const n = items.filter((y) => y.side === side && y.video === video && y.spot === where).length + more.filter((y) => y.video === video).length + 1;
    return { key: `${job?.id}-${side}-${where}-${f.size}-${f.lastModified}-${n}`.replace(/[^\w:.+-]/g, "").slice(0, 100), side, file: f, url: URL.createObjectURL(f), video, state: "local", pct: 0, n, spot: where };
  }
  async function sendAnyway(d: (typeof doubt)[number]) {
    setDoubt((o) => o.filter((x) => x.key !== d.key));
    const x = await makeItem(d.side, d.file, false, d.spot);
    setItems((o) => [...o, x]);
    setMsg(`${t("✓ Sent anyway:")} ${d.side.toUpperCase()}${d.spot ? ` (${d.spot})` : ""}.`);
    if (job?.pass) { await keepItem(x); await send(x); }
  }
  async function keepItem(x: Item) {
    if (job) await keepMedia({ key: x.key, jobId: job.id, side: x.side, spot: x.spot, n: x.n, video: x.video, name: x.file.name || `${x.key}.${x.video ? "mp4" : "jpg"}`, type: x.file.type || (x.video ? "video/mp4" : "image/jpeg"), lastModified: x.file.lastModified || Date.now(), blob: x.file });
  }
  function save(d: Record<string, boolean>, f: boolean) { setDone(d); setFinished(f); if (job) { try { localStorage.setItem(key(job.id), JSON.stringify({ ...JSON.parse(localStorage.getItem(key(job.id)) || "{}"), done: d, finished: f, sent: sentCount, spot, stage, gate, noPhoto, skip })); } catch { /* private mode */ } } }
  const skipWhy = (p: string) => Object.entries(skip).find(([k]) => k.toLowerCase() === p.toLowerCase())?.[1] || "";
  // 🚫 11 Dec: mark a place Can't do with its reason (empty reason = back on the list). The boss gets one chat line.
  async function markSkip(r: string, reason: string) {
    if (!job) return;
    const next = { ...Object.fromEntries(Object.entries(skip).filter(([k]) => k.toLowerCase() !== r.toLowerCase())), ...(reason ? { [r]: reason } : {}) };
    setSkip(next); setSkipPick(""); setSkipOther("");
    try { const k = key(job.id); const o = JSON.parse(localStorage.getItem(k) || "{}"); localStorage.setItem(k, JSON.stringify({ ...o, skip: next })); } catch { /* private mode */ }
    // ↩ 14 Dec plan: taking it back tells the boss too, so his card drops the 🚫 (only if this place was marked Can't do).
    if (!reason) { const was = !!skipWhy(r); const ok = was && job.pass ? await talk(unskipText(job.id, r)) : false; setMsg(`↩ ${r}: ${t("back on the list.")}${ok ? ` ${t("✓ Your boss sees it in the chat.")}` : ""}`); return; }
    const ok = job.pass ? await talk(skipText(job.id, r, reason)) : false;
    setMsg(`🚫 ${t("Can't do")} ${r}: ${t(reason)}.${ok ? ` ${t("✓ Your boss sees it in the chat.")}` : ""} ${t("📷 Now take 1 photo of it (proof for HPD).")}`);
  }
  // ▶ The job's steps (owner, 2 Dec: "being at the location is visiting, not starting ... he might have no access, then ask
  // him to take a picture; when he starts the job, the before pictures; when he says finish, the after pictures").
  // 🔄 22 Dec (owner: "reset job card at bottom ... if we make mistake we can go back and correct it"): the steps start over;
  // photos, notes, the appointment and the clock stay, and the boss's card takes back what was tapped by mistake.
  async function resetCard() {
    if (!job) return;
    if (!resetAsk) { setResetAsk(true); return; }
    setResetAsk(false);
    if (job.pass && !(await talk(workerResetText(job.id)))) { setMsg(t("Not sent: no signal? Tap again.")); return; }
    setStage(""); setGate("no_access"); setGateAt(""); setNoPhoto(false); setClosedOut(false); setOutcome(""); setOutcomeNote(""); setFinished(false); setDone({}); setSkip({}); setSkipPick(""); setSkipOther(""); setWaitAt(""); setOutCheck(false); setAgain(true);
    try { const k = key(job.id); const o = JSON.parse(localStorage.getItem(k) || "{}"); localStorage.setItem(k, JSON.stringify({ ...o, stage: "", gate: "no_access", gateAt: "", noPhoto: false, closedOut: false, finished: false, done: {}, skip: {}, again: true })); } catch { /* private mode */ }
    setMsg(t("✅ Reset. Start again from step 1; your photos and notes are still here."));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function goStage(s: Stage, note = "", g: Gate = gate) {
    setStage(s); setGate(g);
    const at = s === "noaccess" ? new Date().toISOString() : "";
    if (s === "noaccess") setGateAt(at);
    if (job) { try { const k = key(job.id); const o = JSON.parse(localStorage.getItem(k) || "{}"); localStorage.setItem(k, JSON.stringify({ ...o, stage: s, gate: g, ...(at ? { gateAt: at } : {}) })); } catch { /* private mode */ } }
    if (note && job?.pass) void talk(note);
  }

  // Opening a job from the list (or going back) only changes the # part: start the page fresh for it.
  const savedLink = (id: string) => { try { const h = localStorage.getItem(`hpd-worker-link-${id}`) || ""; return /^#o=/.test(h) ? h : ""; } catch { return ""; } };
  const go = (e: React.MouseEvent<HTMLAnchorElement>) => { e.preventDefault(); window.location.hash = new URL(e.currentTarget.href).hash; window.location.reload(); };
  // 🚪 18 Dec (owner: "when the worker takes a picture and says no access, you need to automatically check him out ... if it's
  // refused he takes a picture or he says refused, just close out the job, send me the message, I'll take care of the rest"):
  // once his photo has reached the boss (or he said he couldn't take one), he is clocked out and the boss gets one line.
  const photoIn = sentCount.before > 0 || items.some((x) => x.side === "before" && x.state === "sent");
  useEffect(() => {
    if (!job?.pass || stage !== "noaccess" || finished || items.some((x) => x.side === "after") || closedOut || clockBusy || !(photoIn || noPhoto)) return;
    try { if (JSON.parse(localStorage.getItem(key(job.id)) || "{}").closedOut) { setClosedOut(true); return; } } catch { /* private mode */ }
    setClosedOut(true);
    void (async () => {
      if (lastClock === "in") await clockIt("out");
      const what = gate === "refused_access" ? "Refused access" : gate === "completed_by_others" ? "Done by others" : "No access";
      const n = Math.max(items.filter((x) => x.side === "before").length, sentCount.before);
      await talk(`✅ HPD job ${job.id}: visit closed · ${what} · ${noPhoto && !n ? "no photo" : `${n} photo${n === 1 ? "" : "s"} sent`}. Boss, the rest is yours.`);
      try { const k = key(job.id); const o = JSON.parse(localStorage.getItem(k) || "{}"); localStorage.setItem(k, JSON.stringify({ ...o, closedOut: true })); } catch { /* private mode */ }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.id, stage, photoIn, noPhoto, closedOut]);
  // 📲 18 Dec (owner: "Start the visit means the job is sent to the worker ... it should automatically go to the worker's page,
  // he should see which job came in today"): his phone asks for the jobs the boss sent him (with a pass it already has),
  // adds them to his list by itself, and keeps when each one came in. On open and every 10 minutes.
  useEffect(() => {
    try { const m = JSON.parse(localStorage.getItem("hpd-worker-sent") || "{}"); if (m && typeof m === "object") setSentMap(m); } catch { /* private mode */ }
    const pull = async () => {
      let stored = "";
      try { stored = localStorage.getItem("hpd-worker-list") || ""; } catch { return; }
      const one = readWorkerHash(window.location.hash);
      const have = readWorkerList(stored) || [];
      const auth = one?.pass ? { id: one.id, pass: one.pass } : have[have.length - 1];
      if (!auth) return;
      const r = await fetch("/api/drive/worker-jobs", { method: "POST", headers: { "X-HPD-Job": auth.id, "X-HPD-Pass": auth.pass, "Content-Type": "application/json" }, body: "{}" }).catch(() => null);
      if (!r?.ok) return;
      const d = await r.json().catch(() => null) as { jobs?: { id: string; pass: string; sentAt: string }[] } | null;
      const jobs = Array.isArray(d?.jobs) ? d!.jobs!.filter((j) => j && typeof j.id === "string" && typeof j.pass === "string") : [];
      if (!jobs.length) return;
      const merged = addToWorkerList(stored, jobs.map((j) => ({ id: j.id, pass: j.pass })));
      let map: Record<string, string> = {};
      try {
        map = { ...(JSON.parse(localStorage.getItem("hpd-worker-sent") || "{}") || {}), ...Object.fromEntries(jobs.map((j) => [j.id, String(j.sentAt || "")])) };
        if (merged) localStorage.setItem("hpd-worker-list", merged);
        localStorage.setItem("hpd-worker-sent", JSON.stringify(map));
      } catch { /* private mode */ }
      setSentMap(map);
      setList((prev) => (prev ? readWorkerList(merged) || prev : prev));
    };
    void pull();
    const t = window.setInterval(() => void pull(), 10 * 60000);
    return () => window.clearInterval(t);
  }, []);
  // New jobs in the list: their address, where and dates from the public job list.
  useEffect(() => {
    if (!list || list.every((x) => listRows[x.id])) return;
    void fetch("/data/COA_Fetcher_2026.json").then((r) => r.json()).then((d) => {
      const rows: Record<string, unknown>[] = withTestJob(Array.isArray(d) ? d : d?.jobs || []);
      const add: typeof listRows = {};
      for (const x of list) {
        if (listRows[x.id]) continue;
        const row = rows.find((y) => String(y.OMO || "") === x.id);
        if (!row) { add[x.id] = { address: "", by: "", where: "" }; continue; }
        const s = (k: string) => String(row[k] || "").trim();
        const text = ["ItbPage3Description", "JobDescription", "Job_Description"].map(s).sort((a, b) => b.length - a.length)[0];
        const lat = Number(row.Latitude ?? row.latitude), lng = Number(row.Longitude ?? row.longitude);
        add[x.id] = { address: s("BuildingAddress").replace(/,\s*\d{5}$/, ""), by: s("WorkCompletionDate"), award: s("AwardDate"), where: workWhere(text, x.apt) || "", ...(Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng) ? { lat, lng } : {}) };
      }
      setListRows((old) => ({ ...old, ...add }));
    }).catch(() => undefined);
  }, [list]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ready) return <main className="ios-app" data-hpd-smoke="worker-loading"><Skeleton rows={4} photo label="Opening your jobs" /></main>;
  if (list) return (
    <main className="ios-app" data-hpd-smoke="worker-list">
      <div className="ios-statusbar-spacer" />
      <header className="ios-navbar">{langBtn}<span className="ios-navbar-eyebrow">{t("Your jobs")}</span><h1 className="ios-large-title">{list.length} {t(list.length === 1 ? "job" : "jobs")}</h1></header>
      <div className="ios-content" style={{ fontSize: 20, lineHeight: 1.45 }}>
        {newJobBox}
        {alertsBox}
        <WorkerInstall t={t} />
        <p style={{ fontSize: 17, opacity: 0.8, marginTop: 0 }}>{t("Tap a job to see the work and send its before and after photos.")}</p>
        {(() => {
          // 🗺 1 Dec idea 5: nearest first from where the phone is (straight-line), then one route button for the open jobs.
          const finishedOf = (id: string) => { try { return Boolean(JSON.parse(localStorage.getItem(key(id)) || "{}").finished); } catch { return false; } };
          const stops: Stop[] = list.map((x) => ({ id: x.id, lat: listRows[x.id]?.lat, lng: listRows[x.id]?.lng, by: listRows[x.id]?.by, address: listRows[x.id]?.address, finished: finishedOf(x.id), first: leftPlaces(readLeft(), x.id).length > 0 }));
          const url = order ? routeUrl(order.ids.map((id) => stops.find((s) => s.id === id)!).filter(Boolean)) : "";
          const openN = groupStops(stops.filter((s) => !s.finished)).length;
          return (
            <div data-hpd-smoke="worker-day" style={{ display: "grid", gap: 8, margin: "4px 0 10px" }}>
              <button type="button" disabled={orderBusy || list.length < 2} data-hpd-smoke="worker-day-order" onClick={() => {
                setOrderBusy(true);
                const done = (from: { lat: number; lng: number } | null) => { setOrder({ ids: dayOrder(from, stops).map((s) => s.id), from }); setOrderBusy(false); };
                if (!navigator.geolocation) { done(null); return; }
                navigator.geolocation.getCurrentPosition((p) => done({ lat: p.coords.latitude, lng: p.coords.longitude }), () => done(null), { enableHighAccuracy: false, timeout: 12000, maximumAge: 120000 });
              }} style={{ minHeight: 54, borderRadius: 14, border: 0, background: "linear-gradient(135deg,#0a84ff,#5e5ce6)", color: "#fff", fontSize: 19, fontWeight: 900, opacity: list.length < 2 ? 0.5 : 1 }}>{orderBusy ? t("Finding where you are…") : t("🗺 Put my day in order")}</button>
              {order ? <small data-hpd-smoke="worker-day-how" style={{ fontSize: 15, opacity: 0.85 }}>{order.from ? t("Nearest first from where you are.") : t("Your place wasn't shared: soonest due first.")}</small> : null}
              {order && url ? <a href={url} target="_blank" rel="noopener noreferrer" data-hpd-smoke="worker-day-route" style={{ display: "block", padding: 14, borderRadius: 14, textAlign: "center", background: "#30a14e", color: "#fff", fontSize: 19, fontWeight: 900, textDecoration: "none" }}>{t("🧭 Drive the whole route")} ({Math.min(openN, 10)} {t("stops")})</a> : null}
            </div>
          );
        })()}
        {(() => {
          const inOrder = (order ? order.ids.map((id) => list.find((x) => x.id === id)!).filter(Boolean) : [...list].sort((a, b) => String(sentMap[b.id] || "").localeCompare(String(sentMap[a.id] || ""))));
          // 🌅 28 Dec (auto upgrade): a job he left on an earlier day without an AFTER photo comes first, with a red tag.
          const leftMap = readLeft();
          const leftOf = (id: string) => { try { if (JSON.parse(localStorage.getItem(key(id)) || "{}").finished) return []; } catch { /* private mode */ } return leftPlaces(leftMap, id); };
          inOrder.sort((a, b) => Number(leftOf(b.id).length > 0) - Number(leftOf(a.id).length > 0));
          // 🏢 22 Dec (auto upgrade): open jobs in the same building sit together in one box, as one stop.
          const stopsOf = groupStops(inOrder.map((x) => { let done = false; try { done = Boolean(JSON.parse(localStorage.getItem(key(x.id)) || "{}").finished); } catch { /* private mode */ } const at = listRows[x.id]; return { id: x.id, lat: at?.lat, lng: at?.lng, address: at?.address, finished: done }; }));
          const shown = stopsOf.flat().map((s) => inOrder.find((x) => x.id === s.id)!);
          const card = (x: (typeof list)[number], stopNo: number) => {
          const i = shown.indexOf(x);
          const r = listRows[x.id];
          let st: { finished?: boolean; sent?: { before?: number; after?: number } } = {};
          try { st = JSON.parse(localStorage.getItem(key(x.id)) || "{}"); } catch { /* private mode */ }
          const b = Number(st.sent?.before) || 0, a = Number(st.sent?.after) || 0;
          const left = leftOf(x.id);
          return (
            <a key={x.id} href={`/worker/${savedLink(x.id) || workerJobHash(x)}`} onClick={go} data-hpd-smoke="worker-list-job" data-job={x.id} style={{ display: "block", margin: "10px 0", padding: 14, borderRadius: 16, border: `3px solid ${st.finished ? "#30a14e" : left.length ? "#ff453a" : "#0a84ff"}`, color: "inherit", textDecoration: "none" }}>
              {left.length ? <strong data-hpd-smoke="worker-list-left" style={{ display: "block", margin: "0 0 8px", padding: "8px 12px", borderRadius: 12, background: "#c5221b", color: "#fff", fontSize: 18, lineHeight: 1.3 }}>🌅 {t("Go here first. AFTER photo missing")}: {left.join(" · ")}</strong> : null}
              {/* 🗂 18 Dec (owner: "label those jobs with the dates ... a little job card in that job list"). */}
              {(() => {
                const sent = sentMap[x.id] ? new Date(sentMap[x.id]) : null;
                const nyd = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(d);
                const today = sent && nyd(sent) === nyd(new Date());
                return (
                  <span style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <b style={{ fontSize: 22 }}>{st.finished ? "✅ " : ""}{x.id}</b>
                    {sent ? <span data-hpd-smoke="worker-list-sent" data-today={today ? "1" : "0"} style={{ padding: "3px 10px", borderRadius: 999, fontSize: 15, fontWeight: 900, background: today ? "#ff9f0a" : "rgba(10,132,255,.22)", color: today ? "#1c1300" : "inherit" }}>{today ? t("🆕 Came in today") : `📅 ${t("Sent")} ${sent.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric" })}`}</span> : null}
                  </span>
                );
              })()}
              <span style={{ display: "block" }}>📍 {r ? r.address || t("Tap to open the job") : "…"}{x.apt ? `, apt ${x.apt}` : ""}</span>
              {order && r?.lat !== undefined && r?.lng !== undefined ? (() => { const prev = i ? listRows[shown[i - 1].id] : null; const from = i ? (prev?.lat !== undefined && prev?.lng !== undefined ? { lat: prev.lat, lng: prev.lng } : null) : order.from; return from ? <small data-hpd-smoke="worker-day-dist" style={{ display: "block", fontSize: 16, fontWeight: 800, color: "#30d158" }}>{stopNo}. 🚗 {milesText(apart(from, { lat: r.lat!, lng: r.lng! }))}</small> : null; })() : null}
              {r?.where ? <span style={{ display: "block", fontSize: 17 }}>🚪 {r.where}</span> : null}
              {r?.award ? <small data-hpd-smoke="worker-list-award" style={{ display: "block", fontSize: 16, opacity: 0.85 }}>🏆 {t("Awarded")} {r.award.replace(/^(\d{4})-(\d{2})-(\d{2}).*/, "$2/$3/$1").replace(/(\d+\/\d+)\/\d{2}(\d{2})$/, "$1/$2")}</small> : null}
              <small style={{ display: "block", fontSize: 16, opacity: 0.8 }}>{r?.by ? `⏰ ${finishByText(r.by, nyDay())} · ` : ""}📸 {b} {t("before")} · {a} {t("after")} {t("sent")}{st.finished ? ` · ${t("done")}` : ""}</small>
            </a>
          );
          };
          return stopsOf.map((g, n) => {
            const cards = g.map((s) => card(list.find((x) => x.id === s.id)!, n + 1));
            return g.length < 2 ? cards[0] : (
              <section key={`stop-${g[0].id}`} data-hpd-smoke="worker-same-building" style={{ margin: "14px 0", padding: "12px 10px 2px", borderRadius: 20, border: "2px solid #ff9f0a", background: "rgba(255,159,10,.10)" }}>
                <b data-hpd-smoke="worker-same-building-note" style={{ display: "block", fontSize: 20 }}>🏢 {t("Same building")}: {g.length} {t("jobs, one stop")}</b>
                <span style={{ display: "block", fontSize: 17 }}>{t("Do them all before you leave.")}</span>
                {cards}
              </section>
            );
          });
        })()}
        <p style={{ opacity: 0.6, fontSize: 15, marginTop: 24 }}>{t("Only the jobs your boss gave you are shown here.")}</p>
      </div>
    </main>
  );
  if (!job) return (
    <main className="ios-app" data-hpd-smoke="worker-empty">
      <div className="ios-statusbar-spacer" />
      <header className="ios-navbar"><h1 className="ios-large-title">Worker</h1></header>
      <div className="ios-content">{cut
        ? <p style={{ fontSize: 20, lineHeight: 1.4 }} data-hpd-smoke="worker-cut">{t("⚠️ This link got cut off on the way, so the job can't show. Ask your boss to send it again.")}</p>
        : <p style={{ fontSize: 20, lineHeight: 1.4 }}>{t("Open the link your boss sent you. It shows the job: the address, the work and the photos to take.")}</p>}{newJobBox}{alertsBox}<WorkerInstall t={t} /></div>
    </main>
  );
  const addr = `${job.address.replace(/,\s*\d{5}$/, "")}${job.apt ? `, apt ${job.apt.replace(/^apt\.?\s*/i, "")}` : ""}`;
  const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${job.address}, NY`)}`;
  const hpdRooms = workRooms(job.full || job.work.join("\n"));
  const extra = job.photos.filter((p) => !/before|after/i.test(p));
  const nB = Math.max(items.filter((x) => x.side === "before").length, sentCount.before), nA = Math.max(items.filter((x) => x.side === "after").length, sentCount.after);
  // 🚪 HPD's places still without an AFTER photo, once the job is started (not on No access); Can't do places don't count.
  const afterMissing = stage === "noaccess" || !(stage === "work" || stage === "finish" || nB > 0 || (remote || []).length > 0) ? [] : (askPlaces.length ? askPlaces : onePlace ? [onePlace] : []).filter((p) => !shotIn(p, "after") && !skipped(p));
  const step: Stage = finished || (nA > 0 && !again) || stage === "finish" ? "finish" : stage === "work" ? "work" : stage;
  // 17 Dec (owner: "redo the buttons ... make them more nicer"): rounder, bolder, a soft shadow, at least 60 px tall.
  const big: React.CSSProperties = { display: "block", boxSizing: "border-box", minHeight: 60, padding: "17px 16px", borderRadius: 18, fontSize: 20, fontWeight: 800, letterSpacing: 0.2, textAlign: "center", textDecoration: "none", background: "#0a84ff", color: "#fff", border: "1px solid rgba(255,255,255,.14)", boxShadow: "0 8px 20px -10px rgba(0,0,0,.7)", width: "100%", marginTop: 10 };
  return (
    <main className="ios-app" data-hpd-smoke="worker-job">
      <KeepLeft id={job.id} ready={Boolean(job.pass && lastClock && remote && (stage === "noaccess" || askPlaces.length || onePlace))} at={lastClockMsg?.at || ""} places={lastClock === "out" ? afterMissing.join("\n") : ""} />
      <div className="ios-statusbar-spacer" />
      {(() => {
        // ➡ 18 Dec (owner: "he should be able to click the next job and it should pop up"): the next job on his board, not done yet.
        const all = (listHash ? readWorkerList(listHash) : null) || [];
        const doneOf = (id: string) => { try { const o = JSON.parse(localStorage.getItem(key(id)) || "{}"); return Boolean(o.finished || o.closedOut); } catch { return false; } };
        const nx = [...all].sort((a, c) => String(sentMap[c.id] || "").localeCompare(String(sentMap[a.id] || ""))).find((x) => x.id !== job.id && !doneOf(x.id));
        return (
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8, margin: "4px 16px 0" }}>
      {listHash ? <a href={`/worker/${listHash}`} onClick={go} data-hpd-smoke="worker-back-list" style={{ display: "inline-block", fontSize: 18, fontWeight: 700, color: "#0a84ff", textDecoration: "none" }}>{t("‹ All my jobs")}</a> : null}
            {nx ? <a href={`/worker/${savedLink(nx.id) || workerJobHash(nx)}`} onClick={go} data-hpd-smoke="worker-next-job" data-job={nx.id} style={{ padding: "10px 14px", borderRadius: 14, background: "#0a84ff", color: "#fff", fontSize: 18, fontWeight: 900, textDecoration: "none", whiteSpace: "nowrap" }}>{t("Next job")} ➡ {nx.id}</a> : null}
            <span style={{ marginLeft: "auto", display: "flex" }}>{langBtn}</span>
          </div>
        );
      })()}
      {zoomPic ? <div role="dialog" data-hpd-smoke="worker-zoom" onClick={() => setZoomPic("")} style={{ position: "fixed", inset: 0, zIndex: 3000, background: "rgba(0,0,0,.92)", display: "grid", placeItems: "center", cursor: "zoom-out" }}><img src={zoomPic} alt="" style={{ maxWidth: "100%", maxHeight: "100%" }} /></div> : null}
      <header className="ios-navbar"><span className="ios-navbar-eyebrow">{t("Your job")}</span><h1 className="ios-large-title" data-hpd-smoke="worker-id">{job.id}</h1>{job.address ? <span className="wj-top-address" data-hpd-smoke="worker-top-address">{addr}</span> : null}</header>
      {bossPhone ? <p data-hpd-smoke="worker-boss-phone" style={{ margin: "0 16px 8px", padding: "8px 12px", borderRadius: 12, background: "rgba(255, 204, 0, 0.18)", fontSize: 15 }}>👑 Your phone (the boss): opening the link here does not count as the worker.</p> : null}
      <div className="ios-content" style={{ fontSize: 20, lineHeight: 1.45 }}>
        {/* 🏢 The building (on top since 13 Dec; owner, 2 Dec: "the location of the building ... should be on the Job card, the image"): Google's free
            Street View of the spot, so the worker knows the front door before getting there. A link, no paid picture. */}
        <p data-hpd-smoke="worker-address"><strong style={{ display: "block", fontSize: 27, lineHeight: 1.2 }}>📍 {job.address ? addr : lookup === "missing" ? t("Address not found: call your boss") : t("Loading the job…")}</strong>{job.by ? <><br /><span data-hpd-smoke="worker-finish-by">{t("⏰ HPD expects it done by")} {byLang(/\(\d+ days? (left|late)\)|due today/.test(job.by) ? job.by : finishByText(job.by, nyDay()))}</span></> : null}</p>
        {/* 🚪 18 Dec (owner: "if it's a public hallway job write it clearly ... if it's an apartment put nice clear big words
            apartment number, right on the top with the tenant's name and contact, under the address"). */}
        {(() => {
          const txt = `${job.where || ""} ${(job.full || "").slice(0, 700)}`;
          const pub = !job.apt && /PUBLIC\s+HALL|HALLWAY|STAIR|COMMON\s+AREA|LOBBY|CELLAR|BASEMENT|BOILER\s+ROOM|ROOF|COURTYARD|BULKHEAD/i.test(txt);
          const pubWord = /HALL/i.test(txt) ? "PUBLIC HALLWAY" : /STAIR/i.test(txt) ? "PUBLIC STAIRS" : /CELLAR|BASEMENT/i.test(txt) ? "BASEMENT" : /ROOF|BULKHEAD/i.test(txt) ? "ROOF" : "PUBLIC AREA";
          const apt = (job.apt || "").replace(/^apt\.?\s*/i, "");
          const fromDesc = job.tenant?.phone ? null : tenantFromDescription(job.full || "");
          const tn = job.tenant?.phone ? { name: job.tenant.name || "", phone: job.tenant.phone } : fromDesc?.phone ? { name: fromDesc.name || "", phone: fromDesc.phone } : null;
          if (!pub && !apt && !tn) return null;
          const d = (p: string) => { const x = p.replace(/\D/g, "").slice(-10); return x.length === 10 ? `(${x.slice(0, 3)}) ${x.slice(3, 6)}-${x.slice(6)}` : p; };
          return (
            <div data-hpd-smoke="worker-unit" data-kind={pub ? "public" : "apt"} style={{ margin: "0 0 10px", padding: "12px 14px", borderRadius: 16, background: pub ? "rgba(191,90,242,.16)" : "rgba(10,132,255,.16)", border: `3px solid ${pub ? "#bf5af2" : "#0a84ff"}` }}>
              <b data-hpd-smoke="worker-unit-label" style={{ display: "block", fontSize: 28, lineHeight: 1.15, letterSpacing: 0.3 }}>{pub ? `🏢 ${t(pubWord)}` : apt ? `🚪 ${t("APARTMENT")} ${apt.toUpperCase()}` : ""}</b>
              {tn && !pub ? <a href={tel(tn.phone)} data-hpd-smoke="worker-unit-tenant" style={{ display: "block", marginTop: 6, fontSize: 21, fontWeight: 800, color: "inherit", textDecoration: "none", overflowWrap: "anywhere" }}>👤 {tn.name || t("Tenant")} · 📞 <u>{d(tn.phone)}</u></a> : null}
            </div>
          );
        })()}
        {/* 🏢 22 Dec: the building picture full width, right before the next step (same order as the boss's card). */}
        <WorkerBuilding height={190} at={spotAt} label={t("🏢 The building · tap for the 360° view")} seeLabel={t("🏢 Street View")} />
        {/* 🌅 18 Dec (auto upgrade, "his missing photos first, the next day"): he clocked out anyway on an earlier day with
            places still missing their AFTER photo = they sit at the very top of his page, each with its camera button,
            so he takes them before anything else. Each one goes away as its photo comes in. */}
        {(() => {
          const nyD = (ms: number) => new Date(ms).toLocaleDateString("en-US", { timeZone: "America/New_York" });
          const outAt = lastClock === "out" ? Date.parse(lastClockMsg?.at || "") : NaN;
          if (!job.pass || !afterMissing.length || !Number.isFinite(outAt) || nyD(outAt) === nyD(nowMs || Date.now())) return null;
          return (
            <div data-hpd-smoke="worker-left-first" data-left={afterMissing.length} style={{ margin: "6px 0 8px", padding: 12, borderRadius: 18, border: "3px solid #ff453a", background: "rgba(255,69,58,.14)" }}>
              <b style={{ display: "block", fontSize: 21 }}>{t("🌅 First today: the AFTER photos you didn't take")}</b>
              <small style={{ display: "block", fontSize: 16, opacity: 0.9, margin: "2px 0 6px" }}>{t("You left without them. Take them before anything else.")}</small>
              {afterMissing.map((p) => (
                <label key={p} data-hpd-smoke="worker-left-place" data-place={p} onClick={() => { setSpot(p); setSpotAuto(false); }} style={{ ...big, marginTop: 6, background: "#ff9f0a", color: "#111", fontSize: 20, padding: 14 }}>📷 {p}
                  <input type="file" accept="image/*" capture="environment" multiple hidden data-hpd-smoke="worker-left-file" onChange={(e) => addFiles("after", e)} />
                </label>
              ))}
            </div>
          );
        })()}
        {/* 👉 15 Dec (app request 20261215160245, owner: "your worker's page, redesigned: clear steps with big buttons"): ONE big
            button on top always says what to do now, and does it (clock in, before photo of the next place, start, finish,
            after photo of the next place, job done). Everything below stays as it was. */}
        {(() => {
          const press = (sel: string) => (document.querySelector(`[data-hpd-smoke=${sel}]`) as HTMLElement | null)?.click();
          const keepSpot = (p: string) => { setSpot(p); setSpotAuto(false); try { const k = key(job.id); const o = JSON.parse(localStorage.getItem(k) || "{}"); localStorage.setItem(k, JSON.stringify({ ...o, spot: p })); } catch { /* private mode */ } };
          const places = (askPlaces.length ? askPlaces : onePlace ? [onePlace] : []).filter((p) => !skipped(p));
          const beforeNext = places.find((p) => !shotIn(p, "before")) || "";
          const shoot = (side: "before" | "after", p: string) => {
            if (p) keepSpot(p);
            else if (!spot) { setMsg(t("📍 First tap where you are (Kitchen, Bathroom…), then take the photo.")); document.querySelector("[data-hpd-smoke=worker-spots]")?.scrollIntoView({ block: "center", behavior: "smooth" }); return; }
            press(`worker-photo-file-${side}`);
          };
          type Next = { k: string; n: number; label: string; color: string; go?: () => void };
          const next: Next | null = step === "noaccess" && nB === 0 && !noPhoto ? { k: "door", n: 3, label: t("📷 Take the photo of the door"), color: "#ff453a", go: () => press("worker-noaccess-photo-file") }
            : finished || outcome || step === "noaccess" ? { k: "done", n: 6, label: t("✅ Done: your boss has it"), color: "#30a14e" }
            // 📍 17 Dec (owner: "start a visit ... then it could be started the job, no access, refused access, completed by others ...
            // or something custom"): first the visit (time + where he is), then what he found.
            : step === "" && !visitStarted ? { k: "visit", n: 1, label: t("📍 I'm here: start the visit"), color: "#30a14e", go: () => { setVisitOn(true); void clockIt("in"); } }
            : step === "" ? { k: "found", n: 2, label: t("👇 What did you find?"), color: "#0a84ff", go: () => document.querySelector("[data-hpd-smoke=worker-gate]")?.scrollIntoView({ block: "start", behavior: "smooth" }) }
            : step === "work" && beforeNext ? { k: "before", n: 3, label: `${t("📷 Take the BEFORE photo")} · ${beforeNext}`, color: "#ff9f0a", go: () => shoot("before", beforeNext) }
            : step === "work" && nB === 0 ? { k: "before", n: 3, label: t("📷 Take the BEFORE photo"), color: "#ff9f0a", go: () => shoot("before", "") }
            : step === "work" ? { k: "finish", n: 4, label: t("🏁 I finished the work: take AFTER photos"), color: "#30a14e", go: () => press("worker-finish") }
            : nA === 0 || afterMissing.length ? { k: "after", n: 5, label: `${t("📷 Take the AFTER photo")}${afterMissing[0] ? ` · ${afterMissing[0]}` : ""}`, color: "#30a14e", go: () => shoot("after", afterMissing[0] || "") }
            : { k: "jobdone", n: 6, label: t("✅ Job done: tell my boss"), color: "#ff9f0a", go: () => press("worker-done") };
          if (!next) return null;
          return (
            <div className="wj-flow" data-hpd-smoke="worker-next" data-next={next.k}>
              <ol className="wj-road" data-hpd-smoke="worker-road">{["Arrive", "Look", "Before", "Work", "After", "Close out"].map((r, i) => <li key={r} className={next.k === "done" || i + 1 < next.n ? "is-on" : i + 1 === next.n ? "is-now" : ""}><i />{t(r)}</li>)}</ol>
              <small data-hpd-smoke="worker-next-step" style={{ display: "block", fontSize: 16, fontWeight: 800, opacity: 0.8 }}>{lang === "es" ? `Paso ${next.n} de 6 · ahora:` : `Step ${next.n} of 6 · do this now:`}</small>
              <div className="wj-act">
              {next.go ? <button type="button" data-hpd-smoke="worker-next-go" onClick={next.go} style={{ ...big, boxSizing: "border-box", marginTop: 6, background: next.color, color: next.color === "#ff9f0a" ? "#111" : "#fff", fontSize: 24, padding: "20px 14px", borderRadius: 16 }}>{next.label}</button>
                : <b data-hpd-smoke="worker-next-go" style={{ display: "block", marginTop: 6, fontSize: 24, color: next.color }}>{next.label}</b>}
              {job.tenant?.phone ? <>
                <a className="wj-talk is-call" href={tel(job.tenant.phone)} data-hpd-smoke="worker-call-tenant" aria-label={`${t("📞 Call tenant")} ${job.tenant.name || ""}`}><span aria-hidden="true">📞</span>{t("Call")}{job.tenant.name ? <small>{job.tenant.name}</small> : null}</a>
                <a className="wj-talk is-text" href={`sms:${job.tenant.phone.replace(/[^\d+]/g, "")}`} data-hpd-smoke="worker-text-tenant"><span aria-hidden="true">💬</span>{t("Text")}</a>
              </> : null}
              </div>
              
            </div>
          );
        })()}
        {/* 📜 17 Dec (owner: "the time has to be there. The timeline is the most important thing, should be on the top"):
            every visit, what he found and what he sent, with the day and the time, newest at the bottom. */}
        {(() => {
          const ev = chat.filter((m) => m.from === "worker" && (m.clock || /^(🟢|🔴|🚗|▶|🏁|✅|🚪|🚫|👷|🔁|📝|⛔|↩|📵|⏳|🛎|📅|🔄)/u.test(m.text))).slice(-12);
          if (!ev.length && !nB && !nA) return null;
          const tm = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }); };
          const dy = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(lang === "es" ? "es-US" : "en-US", { weekday: "short", month: "numeric", day: "numeric" }); };
          const say = (m: (typeof chat)[number]) => m.clock ? t(m.clock.kind === "in" ? "📍 Visit started" : "🔴 Left the building") : m.text.replace(/^(\S+)\s+HPD job (?:[A-Z]{2}\d{5,6}|TEST-0001)\s*[·:]\s*/u, "$1 ").replace(/\. Before photos: \d+, after: \d+\./, ".").slice(0, 140);
          let last = "";
          return (
            <section data-hpd-smoke="worker-timeline" style={{ margin: "10px 0", padding: "10px 12px", borderRadius: 18, background: "#0b1220", border: "1px solid #334155", color: "#e2e8f0" }}>
              <b style={{ display: "block", fontSize: 18, marginBottom: 6 }}>{t("📜 Timeline")}</b>
              <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 2 }}>
                {ev.map((m, i) => { const d = dy(m.at); const head = d !== last ? (last = d) : ""; return (
                  <li key={i} data-hpd-smoke="worker-timeline-row">
                    {head ? <small style={{ display: "block", marginTop: i ? 8 : 0, fontSize: 13, fontWeight: 900, color: "#93c5fd", textTransform: "uppercase", letterSpacing: 0.6 }}>{head}</small> : null}
                    <span style={{ display: "grid", gridTemplateColumns: "72px 1fr", gap: 8, fontSize: 16, lineHeight: 1.35, padding: "3px 0", borderLeft: "3px solid #1d4ed8", paddingLeft: 8 }}><em style={{ fontStyle: "normal", fontWeight: 800, color: "#cbd5e1" }}>{tm(m.at)}</em><span>{say(m)}</span></span>
                  </li>
                ); })}
                {nB || nA ? <li data-hpd-smoke="worker-timeline-photos" style={{ marginTop: 6, fontSize: 16, fontWeight: 800, color: "#fbbf24" }}>📷 {nB} {t("before")} · {nA} {t("after")}</li> : null}
              </ol>
            </section>
          );
        })()}
        {/* 17 Dec (owner: "the buttons right next to each other, nice and big"): Navigate, under the next step. */}
        <div data-hpd-smoke="worker-nav-row" style={{ display: "grid", gridTemplateColumns: "1fr", gap: 8, marginTop: 10, alignItems: "stretch" }}>
          <a style={{ ...big, marginTop: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18 }} href={maps} data-hpd-smoke="worker-nav">{t("🧭 Navigate")}</a>
        </div>
        {/* 📅 22 Dec (owner: "save the appointment also ... the calendar ... good for the notes"). */}
        <WorkerAppointment id={job.id} address={addr} tenantPhone={job.tenant?.phone} chat={chat} send={async (text) => (job.pass ? talk(text) : true)} t={t} lang={lang} />
        {/* 📄 17 Dec (owner: "the description page needs to be there ... it could be multiple pages ... where the tenant's contact
            information is"): HPD's own pages, as HPD wrote them; the typed words stay under them. */}
        {itbFile && job.pass ? <div data-hpd-smoke="worker-itb" style={{ margin: "10px 0" }}><WorkerPages links loading={t("📄 Getting HPD's work description page…")} pdfUrl={`/api/private/itb/${encodeURIComponent(itbFile)}?job=${encodeURIComponent(job.id)}&pass=${encodeURIComponent(job.pass)}`} label={(n) => `${t("Work description page")} ${n}`} pages={(job.full || "").length > 1600 ? [2, 3, 4] : [2, 3]} /></div> : null}
        {spotAt && step === "" ? <WorkerMap at={spotAt} label={t("Map: you and the job")} /> : null}
        {/* 🧭 13 Dec (owner: "building photo on top ... then what to do and where, then big buttons in order"): after Navigate, the work and the spot. */}
        {job.work.length ? <><h2>{t("The work")}</h2><ul data-hpd-smoke="worker-work">{job.work.map((w, i) => <li key={i}>{w}</li>)}</ul></> : null}
        {job.revisit?.length ? <div data-hpd-smoke="worker-revisit" data-places={job.revisit.length} style={{ margin: "0 0 12px", padding: "12px 14px", borderRadius: 14, border: "3px solid #ff9f0a", background: "rgba(255,159,10,.14)" }}><b style={{ display: "block", fontSize: 21 }}>{t("📅 Return visit: only these places are left")}</b><span style={{ display: "block", fontSize: 21, fontWeight: 800, margin: "4px 0" }}>{askPlaces.join(" · ")}</span><span style={{ fontSize: 17 }}>{t("Take a before and an after photo of each one.")}</span></div> : null}
        {job.where ? <p data-hpd-smoke="worker-where" style={{ padding: "12px 14px", borderRadius: 12, background: "rgba(10,132,255,.12)", fontWeight: 700 }}>{t("🚪 Where:")} {job.where}</p> : null}
        {/* 🚗 18 Dec (owner: "take out the On my way, tell the tenant. I don't need to tell the tenant anything"): gone. */}
        {job.pass && (visitStarted || step !== "") ? (
          <div data-hpd-smoke="worker-clock" data-state={lastClock || "none"} style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 10 }}>
            <button type="button" disabled={clockBusy} data-hpd-smoke="worker-clock-in" onClick={() => void clockIt("in")} style={{ ...big, marginTop: 0, fontSize: 18, padding: 14, background: lastClock === "in" ? "#6e6e73" : "#30a14e" }}>{clockBusy ? "…" : lastClock === "in" ? <>{t("🟢 Clocked in")}{clockedFor ? <span data-hpd-smoke="worker-clock-timer" style={{ display: "block", fontSize: 24, fontVariantNumeric: "tabular-nums" }}>⏱ {clockedFor}</span> : null}</> : t("🟢 Clock in: start my time")}</button>
            <button type="button" disabled={clockBusy || lastClock !== "in"} data-hpd-smoke="worker-clock-out" onClick={() => { if (afterMissing.length) { setOutCheck(true); setMsg(""); window.setTimeout(() => document.querySelector("[data-hpd-smoke=worker-out-check]")?.scrollIntoView({ block: "center", behavior: "smooth" }), 50); return; } setOutCheck(false); void clockIt("out"); }} style={{ ...big, marginTop: 0, fontSize: 18, padding: 14, background: lastClock === "in" ? "#ff453a" : "#6e6e73", opacity: lastClock === "in" ? 1 : 0.6 }}>{t("🔴 Leaving: clock out")}</button>
          </div>
        ) : null}
        {/* 🚪 Plan 10 Dec (clock-out check): the job was started and one of HPD's places has no AFTER photo (and isn't marked
            Can't do) = Clock out shows which place first, each with its camera button. He can still clock out (a 2-day job). */}
        {job.pass && outCheck && lastClock === "in" ? (
          <div data-hpd-smoke="worker-out-check" data-left={afterMissing.length} style={{ marginTop: 10, padding: 12, borderRadius: 14, border: `3px solid ${afterMissing.length ? "#ff9f0a" : "#30a14e"}`, background: afterMissing.length ? "rgba(255,159,10,.12)" : "rgba(48,161,78,.12)" }}>
            {afterMissing.length ? <>
              <b style={{ display: "block", fontSize: 20 }}>{t("🚪 Before you go: no AFTER photo yet for")}</b>
              <small style={{ display: "block", fontSize: 16, opacity: 0.85, margin: "2px 0 6px" }}>{t("Tap a place to take its AFTER photo now.")}</small>
              {afterMissing.map((p) => (
                <label key={p} data-hpd-smoke="worker-out-place" data-place={p} onClick={() => { setSpot(p); setSpotAuto(false); }} style={{ ...big, marginTop: 6, background: "#ff9f0a", color: "#111", fontSize: 20, padding: 14 }}>📷 {p}
                  <input type="file" accept="image/*" capture="environment" multiple hidden data-hpd-smoke="worker-out-file" onChange={(e) => addFiles("after", e)} />
                </label>
              ))}
            </> : <b style={{ display: "block", fontSize: 20 }} data-hpd-smoke="worker-out-ok">{t("✅ Every place has its after photo.")}</b>}
            <button type="button" disabled={clockBusy} data-hpd-smoke="worker-out-anyway" onClick={() => { setOutCheck(false); void clockIt("out", afterMissing); }} style={{ ...big, marginTop: 8, fontSize: 18, padding: 14, background: "#ff453a" }}>{t(afterMissing.length ? "🔴 Clock out anyway" : "🔴 Clock out now")}</button>
          </div>
        ) : null}
        {/* 📷 Plan 9 Dec item 14 (before-photo reminder): clocked in 15 minutes or more and no BEFORE photo yet = a big orange
            button on his own page, so the boss doesn't have to call him. It goes away as soon as one before photo is taken. */}
        {job.pass && lastClock === "in" && Number.isFinite(clockInAt) && nowMs - clockInAt >= 15 * 60000 && nB === 0 && !noPhoto ? (
          <label data-hpd-smoke="worker-before-nudge" style={{ ...big, background: "#ff9f0a", color: "#111", fontSize: 24, padding: 18, border: "3px solid #fff" }}>{t("📷 Take the before photo now")}{placeTag("nudge")}
            <small style={{ display: "block", fontSize: 17, fontWeight: 700, marginTop: 4 }}>{t("You clocked in 15 minutes ago. Your boss needs the BEFORE photo.")}</small>
            <input type="file" accept="image/*" capture="environment" multiple hidden data-hpd-smoke="worker-before-nudge-file" onChange={(e) => addFiles("before", e)} />
          </label>
        ) : null}
        {job.contact ? <div data-hpd-smoke="worker-call-row" style={{ display: "grid", gridTemplateColumns: "1fr", gap: 8, marginTop: 10 }}>
        {job.contact ? <a style={{ ...big, marginTop: 0, background: "#30a14e", fontSize: 18, display: "flex", alignItems: "center", justifyContent: "center" }} href={tel(job.contact.phone)} data-hpd-smoke="worker-call-super">{t("📞 Call")} {job.contact.name}{job.contact.note ? ` (${job.contact.note})` : ""}</a> : null}
        </div> : null}
        {step === "" && visitStarted ? (
          <section data-hpd-smoke="worker-gate" style={{ margin: "8px 0 12px", padding: 14, borderRadius: 16, border: "3px solid #0a84ff", background: "rgba(10,132,255,.08)" }}>
            <b style={{ display: "block", fontSize: 22 }}>{t("📍 Visit started: what did you find?")}</b>
            <p style={{ margin: "6px 0 0", fontSize: 17, opacity: 0.85 }}>{t("Pick one. It goes in the job's timeline for your boss.")}</p>
            {/* ⏳ 18 Dec (owner: "I see he's clocked in but I have no clue where he's at ... waiting outside, or inside but can't
                get to the apartment door"): where he is while he waits, one tap, the boss sees it live on the job card. */}
            <div data-hpd-smoke="worker-wait-row" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 10 }}>
              {([["outside", "⏳", "⏳ Waiting outside the building", "waiting outside the building to get in"], ["door", "🛎", "🛎 Inside, at the apartment door", "inside the building, waiting at the apartment door"]] as const).map(([k, icon, label, words]) => (
                <button key={k} type="button" data-hpd-smoke={`worker-wait-${k}`} aria-pressed={waitAt === k} disabled={outcomeBusy} style={{ ...big, marginTop: 0, fontSize: 16, padding: "12px 8px", background: waitAt === k ? "#ff9f0a" : "#3a3a3c", color: waitAt === k ? "#111" : "#fff", display: "flex", alignItems: "center", justifyContent: "center" }} onClick={async () => {
                  const ok = job.pass ? await talk(`${icon} HPD job ${job.id}: ${words}`) : true;
                  if (ok) { setWaitAt(k); setMsg(t("✓ Your boss sees where you are.")); } else setMsg(t("Not sent: no signal? Tap again."));
                }}>{t(label)}</button>
              ))}
            </div>
            <b style={{ display: "block", fontSize: 18, marginTop: 12 }}>{t("Then:")}</b>
            <button type="button" data-hpd-smoke="worker-start" style={{ ...big, background: "#30a14e" }} onClick={() => { goStage("work", `▶ HPD job ${job.id}: I got in, starting the work.`); setMsg(t(nB > 0 ? "▶ Job started. Do the work, then tap 🏁 I finished." : spot ? "▶ Started. Take the BEFORE photos first: tap 📷 Photo." : "▶ Started. Take the BEFORE photos first: tap where you are, then 📷.")); }}>{t("▶ I got in: start the work")}</button>
            <div data-hpd-smoke="worker-gate-row" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 10 }}>
            {GATES.map((g) => (
              <button key={g.key} type="button" data-hpd-smoke={`worker-gate-${g.smoke}`} disabled={outcomeBusy} style={{ ...big, marginTop: 0, background: g.color, fontSize: 17, padding: "14px 10px", display: "flex", alignItems: "center", justifyContent: "center" }} onClick={async () => {
                goStage("noaccess", "", g.key); setSpot(g.key === "completed_by_others" ? "Work already done" : "Entrance door");
                let ok = !job.pass;
                if (job.pass) { setOutcomeBusy(true); ok = await talk(workerOutcomeText(job.id, g.key, 0, 0, "")); setOutcomeBusy(false); }
                if (ok) setOutcome(g.key);
                setMsg(t(ok ? g.sent : "Not sent: no signal? Tap again."));
              }}>{t(g.label)}</button>
            ))}
            </div>
            <form data-hpd-smoke="worker-found-other" style={{ marginTop: 10, display: "grid", gap: 6 }} onSubmit={async (e) => {
              e.preventDefault();
              const v = found.replace(/\s+/g, " ").trim().slice(0, 300);
              if (!v) { setMsg(t("Write what you found first.")); return; }
              const ok = job.pass ? await talk(`📝 HPD job ${job.id} · Visit: ${v}`) : true;
              if (ok) { setFoundSent(v); setFound(""); setMsg(t("📝 Sent to your boss. It's in the job's timeline.")); } else setMsg(t("Not sent: no signal? Tap again."));
            }}>
              <b style={{ fontSize: 18 }}>{t("✏️ Something else")}</b>
              <textarea rows={2} value={found} onChange={(e) => setFound(e.target.value)} data-hpd-smoke="worker-found-text" placeholder={t("e.g. Super says come back Monday")} style={{ fontSize: 18, padding: 10, borderRadius: 12, border: "1px solid #8e8e93" }} />
              <button type="submit" data-hpd-smoke="worker-found-send" style={{ ...big, marginTop: 0, background: "#3a3a3c", fontSize: 18, padding: 12 }}>{t("📝 Send to my boss")}</button>
              {foundSent ? <small data-hpd-smoke="worker-found-sent" style={{ fontSize: 16, color: "#30a14e", fontWeight: 800 }}>✓ {foundSent}</small> : null}
            </form>
          </section>
        ) : null}
        {job.full ? <details open data-hpd-smoke="worker-full"><summary style={{ fontWeight: 700 }}>{t("📄 HPD's full description")}</summary><p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 17 }}>{job.full}</p></details> : null}
        {/* 🛒 3 Dec (plan): the same store list as the boss's job card, so the worker brings the right material without calling. */}
        {(() => { const buy = materialList(job.full || job.work.join(". "), measuredHere); return buy.length ? <details open data-hpd-smoke="worker-buy"><summary style={{ fontWeight: 700 }}>{t("🛒 What to buy")}</summary><small data-hpd-smoke="worker-buy-from">{Object.keys(measuredHere).length ? t("From the size the boss measured, rounded up with 10% extra.") : t("From HPD's sizes (about), rounded up with 10% extra.")}</small><ul style={{ fontSize: 17 }}>{buy.map((b) => <li key={b.item + b.unit}>{buyText(b)}</li>)}</ul></details> : null; })()}
        {/* 📸 Before / After (owner, 25 Nov): a Before and an After part, each with Photo, Video and From phone, as many as
            needed; each one is labeled BEFORE or AFTER and, with the link's pass, goes straight to the boss's job card. */}
        {step !== "" ? <h2 style={{ marginBottom: 4 }}>{t("📸 Before and after")}</h2> : null}
        {/* ①②③④ 3 Dec (owner: "He needs to click that he is clocked in ... you ask him to take the before pictures so then we'll
            do the outcome ... then click start the job"): the steps in order, the one to do now in blue. */}
        {step === "" ? null : (() => {
          const marks = [
            // 📍 17 Dec order: the visit, what he found (started / no access ...), then before and after.
            { k: "visit", label: t("Visit"), ok: true },
            { k: "start", label: t(step === "noaccess" ? "No access" : "Started"), ok: step === "work" || step === "finish" || step === "noaccess" },
            { k: "before", label: t("Before"), ok: nB > 0 },
            { k: "after", label: t("After"), ok: nA > 0 },
          ];
          const at = marks.findIndex((x) => !x.ok);
          return <ol data-hpd-smoke="worker-steps" data-now={at < 0 ? "done" : marks[at].k} style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, padding: 0, margin: "6px 0 10px", listStyle: "none" }}>
            {marks.map((x, i) => <li key={x.k} data-step={x.k} style={{ padding: "8px 4px", borderRadius: 12, textAlign: "center", fontSize: 15, fontWeight: 800, background: x.ok ? "#30a14e" : i === at ? "#0a84ff" : "rgba(120,120,128,.2)", color: x.ok || i === at ? "#fff" : "inherit" }}>{x.ok ? "✓" : ["①", "②", "③", "④"][i]}<br />{x.label}</li>)}
          </ol>;
        })()}
        {step === "" && nB > 0 ? <p data-hpd-smoke="worker-before-first" style={{ margin: "4px 0 10px", padding: "12px 14px", borderRadius: 14, background: "rgba(255,159,10,.15)", border: "2px solid #ff9f0a", fontSize: 18, fontWeight: 800 }}>{t(nB > 0 ? "✓ Before photos taken. Now tell your boss below: did you get in?" : spot ? "📷 At the door: take the BEFORE photos first: tap 📷 Photo." : "📷 At the door: take the BEFORE photos first. Tap where you are, then 📷.")}</p> : null}
        {step === "noaccess" ? (
          <section data-hpd-smoke="worker-noaccess" data-gate={gate} style={{ margin: "8px 0 12px", padding: 14, borderRadius: 16, border: `3px solid ${(GATES.find((g) => g.key === gate) || GATES[0]).color}`, background: "rgba(255,69,58,.08)" }}>
            <b style={{ display: "block", fontSize: 20 }}>{t((GATES.find((g) => g.key === gate) || GATES[0]).title)}</b>
            {closedOut ? <p data-hpd-smoke="worker-closed-out" style={{ margin: "10px 0 0", padding: "12px 14px", borderRadius: 14, background: "rgba(48,161,78,.18)", border: "2px solid #30a14e", fontSize: 20, fontWeight: 800 }}>{t("✅ Closed out. You are clocked out; your boss takes it from here.")}</p> : null}
            {/* 🔁 3 Dec (plan): after No access the worker sees the day of the 2nd try (3 days later, like the affidavit). */}
            {gate === "no_access" ? (() => {
              const d0 = gateAt && Number.isFinite(Date.parse(gateAt)) ? new Date(gateAt) : new Date();
              const ny = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(d0).split("-").map(Number);
              const due = new Date(Date.UTC(ny[0], ny[1] - 1, ny[2] + 3, 12));
              const label = due.toLocaleDateString(lang === "es" ? "es-US" : "en-US", { timeZone: "UTC", weekday: "long", month: "short", day: "numeric" });
              return <p data-hpd-smoke="worker-second-try-day" style={{ margin: "8px 0 0", padding: "10px 12px", borderRadius: 12, background: "rgba(255,159,10,.15)", fontSize: 18, fontWeight: 800 }}>{t("🔁 2nd try:")} {label} {t("(72 hours later). Come back that day.")}</p>;
            })() : null}
            {/* 📷 2 Dec (owner: "they should ask me to take the image ... give me the option to take the image or upload the image,
                better to take the image, and if I couldn't take it then ... I couldn't take the image. You did the opposite"):
                the camera comes first, then From phone, and only last "I could not take a photo". */}
            {nB > 0 ? <p data-hpd-smoke="worker-noaccess-taken" style={{ margin: "8px 0 0", fontSize: 18, fontWeight: 800, color: "#30a14e" }}>✓ {nB} {t(nB === 1 ? "photo taken" : "photos taken")}</p> : null}
            <label style={{ ...big, background: (GATES.find((g) => g.key === gate) || GATES[0]).color, fontSize: 22 }} data-hpd-smoke="worker-noaccess-photo">{t(nB > 0 ? "📷 Take another photo" : "📷 Take the photo now")}
              <input type="file" accept="image/*" capture="environment" multiple hidden data-hpd-smoke="worker-noaccess-photo-file" onChange={(e) => addFiles("before", e)} />
            </label>
            <label style={{ ...big, background: "#3a3a3c", fontSize: 18 }} data-hpd-smoke="worker-noaccess-upload">{t("🖼 Upload a photo from the phone")}
              <input type="file" accept="image/*,video/*" multiple hidden data-hpd-smoke="worker-noaccess-upload-file" onChange={(e) => addFiles("before", e)} />
            </label>
            {/* Can't take a photo (owner, 2 Dec: "he might not be able to take a picture, that's OK"): one tap tells the boss. */}
            {nB > 0 ? null : <button type="button" data-hpd-smoke="worker-nophoto" disabled={noPhoto || outcomeBusy} style={{ ...big, background: noPhoto ? "#636366" : "transparent", color: "inherit", border: "2px solid #8e8e93", fontSize: 17 }} onClick={async () => {
              let ok = !job.pass;
              if (job.pass) { setOutcomeBusy(true); ok = await talk(`📵 HPD job ${job.id}: I could not take a picture.`); setOutcomeBusy(false); }
              if (!ok) { setMsg(t("Not sent: no signal? Tap again.")); return; }
              setNoPhoto(true);
              try { const k = key(job.id); const o = JSON.parse(localStorage.getItem(k) || "{}"); localStorage.setItem(k, JSON.stringify({ ...o, noPhoto: true })); } catch { /* private mode */ }
              setMsg(t("📵 OK. Your boss knows you could not take a photo."));
            }}>{t(noPhoto ? "✓ Told your boss: no photo" : "📵 I could not take a photo")}</button>}
            <button type="button" data-hpd-smoke="worker-start" style={{ ...big, background: "#30a14e", fontSize: 18 }} onClick={() => { goStage("work", `▶ HPD job ${job.id}: I got in after all, starting the work.`); setMsg(t("▶ Started. Take the BEFORE photos first: tap where you are, then 📷.")); }}>{t("▶ I got in after all: start the job")}</button>
          </section>
        ) : null}
        {retakes.map((m) => (
          <div key={m.at} data-hpd-smoke="worker-retake" data-side={m.retake!.side} style={{ scrollMarginTop: 130, margin: "8px 0", padding: 12, borderRadius: 14, background: "rgba(255,69,58,.16)", border: "2px solid #ff453a" }}>
            <p style={{ margin: 0, fontWeight: 800 }}>{m.text}</p>
            {/* ⭕ 15 Dec (owner: "tell him where to take the picture ... his app should automatically go there"): the boss's
                photo with a red circle on the spot, and ONE tap opens the camera for that item (the spot is set first). */}
            {m.retake!.mark ? <img src={m.retake!.mark} alt={t("Where your boss wants the new photo")} data-hpd-smoke="worker-retake-mark" style={{ display: "block", width: "100%", maxHeight: 260, objectFit: "contain", borderRadius: 10, margin: "8px 0", background: "#000" }} /> : null}
            <label data-hpd-smoke="worker-retake-go" style={{ ...big, display: "block", textAlign: "center", boxSizing: "border-box", background: "#ff453a", fontSize: 18, padding: 12, cursor: "pointer" }} onClick={() => {
              if (m.retake!.where) { setSpot(m.retake!.where); try { const k = key(job.id); const o = JSON.parse(localStorage.getItem(k) || "{}"); localStorage.setItem(k, JSON.stringify({ ...o, spot: m.retake!.where })); } catch { /* private mode */ } }
              setMsg(`🔁 Now take the ${m.retake!.side.toUpperCase()} ${m.retake!.video ? "video" : "photo"} again${m.retake!.where ? ` (${m.retake!.where})` : ""}.`);
              document.querySelector(`[data-hpd-smoke=worker-side-${m.retake!.side}]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
            }}>{t(m.retake!.video ? "🎥 Take it again" : "📷 Take it again")}{m.retake!.where ? ` · ${m.retake!.where}` : ""}
              <input type="file" accept={m.retake!.video ? "video/*" : "image/*"} capture="environment" hidden data-hpd-smoke="worker-retake-file" onChange={(e) => addFiles(m.retake!.side, e)} />
            </label>
          </div>
        ))}
        <p style={{ opacity: 0.75, marginTop: 0, fontSize: 17 }}>{t("Same spot before and after, lights on. Take as many photos and videos as you need.")}{extra.length ? ` ${t("Also:")} ${extra.join(", ")}.` : ""}</p>
        {(() => {
          // ✅ Room checklist: every room HPD's description names (and any spot already used), with what reached the job card.
          const sentKeys = new Set((remote || []).map((f) => f.mediaId));
          const all = [...(remote || []).map((f) => ({ side: f.side, where: f.where, ok: f.ok })), ...items.filter((x) => x.state === "sent" && !sentKeys.has(x.key)).map((x) => ({ side: x.side, where: x.spot, ok: false }))];
          // HPD's description often names one spot several ways ("Building entrance door", "Entrance door", "Entrance"):
          // the shorter names inside a longer one are left out, unless photos were already taken under that name.
          const used = new Set(all.map((f) => f.where.toLowerCase()));
          const words = (x: string) => ` ${x.toLowerCase().split(/\s+/).join(" ")} `;
          const inside = (r: string) => hpdRooms.some((o) => o.length > r.length && words(o).includes(words(r)));
          // 📅 A return visit lists only the places sent back.
          const rooms = job.revisit?.length ? askPlaces : [...hpdRooms.filter((r) => used.has(r.toLowerCase()) || !inside(r)), ...all.map((f) => f.where)].filter((v, i, a) => v && a.findIndex((y) => y.toLowerCase() === v.toLowerCase()) === i);
          if (!rooms.length) return null;
          const of = (r: string) => all.filter((f) => f.where.toLowerCase() === r.toLowerCase());
          const full = (r: string) => of(r).some((f) => f.side === "before") && of(r).some((f) => f.side === "after");
          const left = rooms.filter((r) => !full(r) && !skipped(r)).length;
          return (
            <div data-hpd-smoke="worker-rooms" style={{ margin: "8px 0 12px", padding: 12, borderRadius: 16, border: "2px solid #30a14e" }}>
              <p style={{ margin: "0 0 6px", fontWeight: 800 }} data-hpd-smoke="worker-rooms-left">{left ? (lang === "es" ? `${t("✅ Rooms still needing photos:")} ${left}` : `✅ Rooms: ${left} still need${left === 1 ? "s" : ""} photos`) : t("✅ Every room has a before and an after")}</p>
              {rooms.map((r) => {
                const f = of(r), b = f.filter((y) => y.side === "before").length, a = f.filter((y) => y.side === "after").length, ok = f.filter((y) => y.ok).length;
                const why = skipWhy(r);
                return (
                  <div key={r} data-hpd-smoke="worker-room-row" data-room={r} style={{ margin: "4px 0" }}>
                    <div style={{ display: "flex", gap: 6, alignItems: "stretch" }}>
                    {why ? <div data-hpd-smoke="worker-room" data-room={r} data-skip={why} style={{ flex: 1, padding: "8px 10px", borderRadius: 12, fontSize: 17, background: "rgba(255,69,58,.12)" }}><b>🚫 {r}</b> <span style={{ display: "block", fontWeight: 700, color: "#ff453a" }}>{t("Can't do:")} {t(why)}</span></div> : <>
                      <button type="button" data-hpd-smoke="worker-room" data-room={r} data-before={b} data-after={a} onClick={() => { setSpot(r); setTyping(false); setMsg(`📍 Taking photos in: ${r}`); try { const k = key(job.id); const o = JSON.parse(localStorage.getItem(k) || "{}"); localStorage.setItem(k, JSON.stringify({ ...o, spot: r })); } catch { /* private mode */ } }}
                        style={{ display: "flex", flexWrap: "wrap", minWidth: 0, width: "100%", alignItems: "center", gap: 8, flex: 1, margin: 0, padding: "8px 10px", borderRadius: 12, border: 0, fontSize: 17, textAlign: "left", background: spot.toLowerCase() === r.toLowerCase() ? "rgba(10,132,255,.18)" : "rgba(120,120,128,.12)", color: "inherit" }}>
                        <b style={{ flex: 1 }}>{b && a ? "✅" : "⬜"} {r}</b>
                        <span style={{ color: b ? "#30a14e" : "#ff9f0a", fontWeight: 700 }}>{b ? `✓ ${t("Before")} ${b}` : t("Before")}</span>
                        <span style={{ color: a ? "#30a14e" : "#8e8e93", fontWeight: 700 }}>{a ? `✓ ${t("After")} ${a}` : t("After")}</span>
                        {ok ? <span data-hpd-smoke="worker-room-ok">👍{ok}</span> : null}
                      </button>
                      {/* 📷 15 Dec (worker page redesign): one camera button per HPD item: before until it has one, after once he finished. */}
                      {(() => { const camSide: "before" | "after" | "" = !b ? "before" : step === "finish" && !a ? "after" : ""; return camSide ? (
                        <label data-hpd-smoke="worker-room-cam" data-room={r} data-side={camSide} onClick={() => { setSpot(r); setSpotAuto(false); setTyping(false); try { const k = key(job.id); const o = JSON.parse(localStorage.getItem(k) || "{}"); localStorage.setItem(k, JSON.stringify({ ...o, spot: r })); } catch { /* private mode */ } }}
                          style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minWidth: 70, borderRadius: 12, fontSize: 24, lineHeight: 1.1, fontWeight: 800, background: camSide === "before" ? "#ff9f0a" : "#30a14e", color: camSide === "before" ? "#111" : "#fff", cursor: "pointer" }}>📷<small style={{ fontSize: 13 }}>{t(camSide === "before" ? "Before" : "After")}</small>
                          <input type="file" accept="image/*" capture="environment" multiple hidden data-hpd-smoke="worker-room-cam-file" onChange={(e) => addFiles(camSide, e, r)} />
                        </label>
                      ) : null; })()}
                    </>}
                    {why ? <button type="button" data-hpd-smoke="worker-room-unskip" onClick={() => void markSkip(r, "")} style={{ minWidth: 76, borderRadius: 12, border: 0, fontSize: 15, fontWeight: 800, background: "rgba(120,120,128,.2)", color: "inherit" }}>↩ {t("Undo")}</button>
                      : !full(r) ? <button type="button" data-hpd-smoke="worker-room-skip" aria-expanded={skipPick === r} onClick={() => { setSkipPick(skipPick === r ? "" : r); setSkipOther(""); }} style={{ minWidth: 76, borderRadius: 12, border: skipPick === r ? "2px solid #ff453a" : 0, fontSize: 15, fontWeight: 800, background: "rgba(255,69,58,.14)", color: "#ff453a" }}>⏭ {t("Not today")}</button> : null}
                    </div>
                    {/* 📷 Plan 14 Dec: a Can't do place asks for one photo of it (the alarm, the lock): proof for HPD's partial-work affidavit. */}
                    {why ? (b + a ? <small data-hpd-smoke="worker-skip-proof-ok" style={{ display: "block", margin: "2px 0 0 4px", fontSize: 15, fontWeight: 700, color: "#30a14e" }}>✓ {t("Photo of it sent")} ({b + a})</small> : (
                      <label data-hpd-smoke="worker-skip-proof" data-room={r} onClick={() => { setSpot(r); setSpotAuto(false); }} style={{ ...big, marginTop: 6, background: "#ff9f0a", color: "#111", fontSize: 19, padding: 12 }}>📷 {t("Take 1 photo of it (proof for HPD)")}
                        <input type="file" accept="image/*" capture="environment" multiple hidden data-hpd-smoke="worker-skip-proof-file" onChange={(e) => addFiles("before", e)} />
                      </label>
                    )) : null}
                    {skipPick === r ? (
                      <div data-hpd-smoke="worker-skip-reasons" style={{ margin: "6px 0 10px", padding: 10, borderRadius: 12, border: "2px solid #ff453a" }}>
                        <b style={{ display: "block", fontSize: 18, marginBottom: 6 }}>{t("Why can't you do it?")} ({r})</b>
                        <div style={{ display: "grid", gap: 6 }}>
                          {SKIP_REASONS.map((why2) => <button key={why2} type="button" data-hpd-smoke="worker-skip-reason" data-reason={why2} onClick={() => void markSkip(r, why2)} style={{ minHeight: 48, borderRadius: 12, border: "1px solid #8e8e93", background: "transparent", color: "inherit", fontSize: 18, fontWeight: 800, textAlign: "left", padding: "0 12px" }}>{why2 === "Refused access" ? "🚫" : why2 === "Alarm on the door" ? "🚨" : "🔒"} {t(why2)}</button>)}
                        </div>
                        <form style={{ display: "flex", gap: 6, marginTop: 6 }} onSubmit={(e) => { e.preventDefault(); const v = skipOther.replace(/\s+/g, " ").trim(); if (v) void markSkip(r, v.slice(0, 80)); }}>
                          <input value={skipOther} onChange={(e) => setSkipOther(e.target.value)} maxLength={80} placeholder={t("Other reason…")} data-hpd-smoke="worker-skip-other" style={{ flex: 1, fontSize: 17, padding: 10, borderRadius: 10, border: "1px solid #8e8e93" }} />
                          <button type="submit" disabled={!skipOther.trim()} data-hpd-smoke="worker-skip-send" style={{ padding: "0 14px", borderRadius: 10, border: 0, background: "#ff453a", color: "#fff", fontSize: 17, fontWeight: 800, opacity: skipOther.trim() ? 1 : 0.5 }}>{t("Send")}</button>
                        </form>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          );
        })()}
        {step !== "" && <div data-hpd-smoke="worker-spots" style={{ padding: 12, borderRadius: 16, background: "rgba(10,132,255,.10)", border: spot ? "2px solid transparent" : "2px dashed #0a84ff" }}>
          {(() => { const asking = Boolean(spotAsk) && spot === spotAsk && spot === askNext; const then = askLeft.filter((p) => p !== spot); return asking ? (
          <p style={{ margin: "0 0 8px", fontWeight: 800, fontSize: 22 }} data-hpd-smoke="worker-spot-now" data-ask={askSide}>📍 <span style={{ color: "#0a84ff" }}>{spot}</span>: {askSide === "after" ? t("after?") : t("before?")}<span style={{ display: "block", fontSize: 15, fontWeight: 600, opacity: 0.8 }} data-hpd-smoke="worker-spot-then">{t("📄 From the work description.")}{then.length ? ` ${t("Next:")} ${then.join(", ")}` : ""}</span></p>
          ) : (
          <p style={{ margin: "0 0 8px", fontWeight: 800 }} data-hpd-smoke="worker-spot-now" data-auto={spotAuto && spot === onePlace ? "1" : undefined}>📍 {spot ? <>{t("Taking photos in:")} <span style={{ color: "#0a84ff" }}>{spot}</span>{spotAuto && spot === onePlace ? <span style={{ display: "block", fontSize: 15, fontWeight: 600, opacity: 0.8 }}>{t("📄 From the work description: nothing to pick.")}</span> : null}</> : t("First tap where you are (📄 = from HPD's description):")}</p>
          ); })()}
          {/* 📸 18 Dec (owner: "at least 2 photos and 2 videos, more is better, different angles"): this spot's count for
              the side he is on; every spot with 2 + 2 gets a ✅ on its button. */}
          {spot ? (() => { const side = step === "finish" ? "after" : "before"; const here = items.filter((x) => x.side === side && x.spot === spot); const ph = here.filter((x) => !x.video).length, vd = here.filter((x) => x.video).length; return (
            <p data-hpd-smoke="worker-spot-count" data-photos={ph} data-videos={vd} style={{ margin: "0 0 8px", fontSize: 18, fontWeight: 800, color: ph >= 2 && vd >= 2 ? "#30d158" : "#ffd60a" }}>{t("Here:")} 📷 {Math.min(ph, 99)} {t("of")} 2 · 🎥 {Math.min(vd, 99)} {t("of")} 2{ph >= 2 && vd >= 2 ? " ✅" : ""}</p>
          ); })() : null}
          {((spotAuto && spot === onePlace) || (Boolean(spotAsk) && spot === spotAsk && spot === askNext)) && !spotOpen ? <button type="button" data-hpd-smoke="worker-spot-change" onClick={() => setSpotOpen(true)} style={{ padding: "10px 14px", borderRadius: 999, border: 0, fontSize: 17, fontWeight: 700, background: "rgba(120,120,128,.2)", color: "inherit" }}>{t("✏️ Change place")}</button> : <>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {/* HPD's description names the spots first (owner, 26 Nov: "the description tells you where you are ... the kitchen window"). */}
            {[...hpdRooms, ...(hpdRooms.length ? ["Building front"] : SPOTS)].filter((v, i, a) => v && a.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === i).map((v) => (
              <button key={v} type="button" data-hpd-smoke="worker-spot" data-spot={v} aria-pressed={spot === v} data-from-hpd={hpdRooms.includes(v) ? "1" : undefined} onClick={() => { setSpot(v); setTyping(false); setMsg(""); try { const k = key(job.id); const o = JSON.parse(localStorage.getItem(k) || "{}"); localStorage.setItem(k, JSON.stringify({ ...o, spot: v })); } catch { /* private mode */ } }}
                style={{ padding: "10px 12px", borderRadius: 999, border: 0, fontSize: 17, fontWeight: 700, background: spot === v ? "#0a84ff" : "rgba(120,120,128,.2)", color: spot === v ? "#fff" : "inherit" }}>{hpdRooms.includes(v) ? `📄 ${v}` : v}{(() => { const side = step === "finish" ? "after" : "before"; const here = items.filter((x) => x.side === side && x.spot === v); return here.filter((x) => !x.video).length >= 2 && here.filter((x) => x.video).length >= 2 ? <span data-hpd-smoke="worker-spot-full"> ✅</span> : null; })()}</button>
            ))}
            <button type="button" data-hpd-smoke="worker-spot-other" onClick={() => setTyping(true)} style={{ padding: "10px 12px", borderRadius: 999, border: 0, fontSize: 17, fontWeight: 700, background: spot && !SPOTS.includes(spot) && !hpdRooms.includes(spot) ? "#0a84ff" : "rgba(120,120,128,.2)", color: spot && !SPOTS.includes(spot) && !hpdRooms.includes(spot) ? "#fff" : "inherit" }}>{t("✏️ Other")}</button>
          </div>
          {typing ? <input autoFocus data-hpd-smoke="worker-spot-type" placeholder={t("e.g. Back bedroom closet")} maxLength={30} style={{ marginTop: 8, width: "100%", fontSize: 18, padding: 10, borderRadius: 10, border: "1px solid #8e8e93" }}
            onBlur={(e) => { const v = cleanSpot(e.target.value); if (v) { setSpot(v); try { const k = key(job.id); const o = JSON.parse(localStorage.getItem(k) || "{}"); localStorage.setItem(k, JSON.stringify({ ...o, spot: v })); } catch { /* private mode */ } } setTyping(false); }}
            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} /> : null}
          <p style={{ margin: "8px 0 0", fontSize: 15, opacity: 0.75 }}>{t("Moving to another room? Tap it first. Use the same spot for its before and after.")}</p>
          </>}
        </div>}
        {/* 📸 Same photo box as the job card (plan 2026-12-06-a): what is still needed and one big Take photo button, so the
            boss and the worker see the same thing. After photos only once he taps 🏁 I finished. */}
        {step !== "noaccess" && step !== "" ? (() => {
          const vids = (side: "before" | "after") => items.filter((x) => x.side === side && x.video).length;
          const all = photoChecklist({ before: Math.max(nB, vids("before")), after: Math.max(nA, vids("after")), beforeVideos: vids("before"), afterVideos: vids("after") });
          const list = all.filter((it) => it.kind === "before" || step === "finish");
          const missing = list.find((it) => !it.done);
          const video = Boolean(missing && /video/.test(missing.key));
          const side = missing ? missing.kind : step === "finish" ? "after" : "before";
          const take = () => {
            if (!spot) { setMsg(t("📍 First tap where you are (Kitchen, Bathroom…), then take the photo.")); document.querySelector("[data-hpd-smoke=worker-spots]")?.scrollIntoView({ block: "center", behavior: "smooth" }); return; }
            (document.querySelector(`[data-hpd-smoke=worker-${video ? "video" : "photo"}-file-${side}]`) as HTMLInputElement | null)?.click();
          };
          const head = missing ? `${t("Still to take:")} ${list.filter((it) => !it.done).map((it) => t(it.label).toLowerCase()).join(", ")}` : step === "finish" ? t("All photos and videos HPD needs are taken ✓") : t("Before done ✓. Do the work, then tap 🏁 I finished.");
          return (
            <section data-hpd-smoke="worker-photo-box" data-left={list.filter((it) => !it.done).length} style={{ margin: "12px 0", padding: 12, borderRadius: 16, border: `3px solid ${missing ? "#0a84ff" : "#30a14e"}`, background: missing ? "rgba(10,132,255,.08)" : "rgba(48,161,78,.1)" }}>
              <b data-hpd-smoke="worker-photo-head" style={{ display: "block", fontSize: 20 }}>📸 {head}</b>
              {missing || step === "finish" ? <button type="button" data-hpd-smoke="worker-photo-take" data-side={side} data-video={video ? "1" : "0"} style={{ ...big, background: missing ? (side === "before" ? "#ff9f0a" : "#30a14e") : "#3a3a3c", fontSize: 22 }} onClick={take}>{missing ? `${video ? "🎥" : "📷"} ${t(`Take ${missing.label.toLowerCase().replace(/ photos$/, " photo")}`)}` : t("📷 Add more photos")}{missing ? placeTag("take") : null}</button> : null}
              <ul style={{ listStyle: "none", padding: 0, margin: "10px 0 0", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, fontSize: 17 }}>
                {list.map((it) => <li key={it.key} data-hpd-smoke={`worker-photo-box-${it.key}`} data-done={it.done ? "1" : "0"} style={{ fontWeight: 700, opacity: it.done ? 0.75 : 1 }}>{it.done ? "✅" : "⬜"} {t(it.label)}</li>)}
              </ul>
            </section>
          );
        })() : null}
        {(["before", "after"] as const).filter((side) => step !== "" && (side === "before" ? true : step === "finish")).map((side) => {
          const mine = items.filter((x) => x.side === side);
          const color = side === "before" ? "#ff9f0a" : "#30a14e";
          return (
            <section key={side} data-hpd-smoke={`worker-side-${side}`} style={{ margin: "12px 0", padding: 12, borderRadius: 16, border: `3px solid ${color}` }}>
              <h3 style={{ margin: "0 0 8px", fontSize: 22, color }}>{t(side === "before" ? (step === "noaccess" ? (GATES.find((g) => g.key === gate) || GATES[0]).photo : "1️⃣ BEFORE the work") : "2️⃣ AFTER the work")}{mine.length || sentCount[side] ? <span style={{ fontSize: 16, marginLeft: 8, color: "inherit", opacity: 0.8 }} data-hpd-smoke={`worker-count-${side}`}>{Math.max(mine.length, sentCount[side])} {t("taken")}</span> : null}</h3>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
                <label style={{ ...big, marginTop: 0, padding: "14px 4px", fontSize: 18, background: color }} data-hpd-smoke={`worker-photo-${side}`} onClick={(e) => { if (!spot) { e.preventDefault(); setMsg(t("📍 First tap where you are (Kitchen, Bathroom…), then take the photo.")); document.querySelector("[data-hpd-smoke=worker-spots]")?.scrollIntoView({ block: "center", behavior: "smooth" }); } }}>{t("📷 Photo")}{placeTag(`photo-${side}`)}
                  <input type="file" accept="image/*" capture="environment" multiple hidden data-hpd-smoke={`worker-photo-file-${side}`} onChange={(e) => addFiles(side, e)} />
                </label>
                <label style={{ ...big, marginTop: 0, padding: "14px 4px", fontSize: 18, background: color }} data-hpd-smoke={`worker-video-${side}`} onClick={(e) => { if (!spot) { e.preventDefault(); setMsg(t("📍 First tap where you are (Kitchen, Bathroom…), then take the photo.")); document.querySelector("[data-hpd-smoke=worker-spots]")?.scrollIntoView({ block: "center", behavior: "smooth" }); } }}>{t("🎥 Video")}{placeTag(`video-${side}`)}
                  <input type="file" accept="video/*" capture="environment" hidden data-hpd-smoke={`worker-video-file-${side}`} onChange={(e) => addFiles(side, e)} />
                </label>
                <label style={{ ...big, marginTop: 0, padding: "14px 4px", fontSize: 16, background: "#3a3a3c" }} onClick={(e) => { if (!spot) { e.preventDefault(); setMsg(t("📍 First tap where you are (Kitchen, Bathroom…), then take the photo.")); document.querySelector("[data-hpd-smoke=worker-spots]")?.scrollIntoView({ block: "center", behavior: "smooth" }); } }}>{t("🖼 From phone")}
                  <input type="file" accept="image/*,video/*" multiple hidden data-hpd-smoke={`worker-lib-${side}`} onChange={(e) => addFiles(side, e)} />
                </label>
              </div>
              {doubt.filter((d) => d.side === side).map((d) => (
                <div key={d.key} data-hpd-smoke="worker-doubt" data-side={side} style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 10, padding: 10, borderRadius: 12, background: "rgba(255,159,10,.15)", border: "2px solid #ff9f0a" }}>
                  <img src={d.url} alt="" style={{ width: 84, height: 84, objectFit: "cover", borderRadius: 8, flex: "none" }} />
                  <div style={{ flex: 1 }}>
                    <b style={{ display: "block", fontSize: 17 }} data-hpd-smoke="worker-doubt-why">⚠️ {t(d.reason.replace(/, then retake\.$/, "."))}</b>
                    <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                      <button type="button" data-hpd-smoke="worker-doubt-retake" style={{ flex: 1, padding: 10, borderRadius: 10, border: 0, fontSize: 16, fontWeight: 800, background: color, color: "#fff" }} onClick={() => {
                        setDoubt((o) => o.filter((x) => x.key !== d.key));
                        if (d.spot) setSpot(d.spot);
                        (document.querySelector(`[data-hpd-smoke=worker-photo-file-${side}]`) as HTMLInputElement | null)?.click();
                      }}>{t("📷 Retake")}</button>
                      <button type="button" data-hpd-smoke="worker-doubt-send" style={{ flex: 1, padding: 10, borderRadius: 10, border: 0, fontSize: 16, fontWeight: 800, background: "#3a3a3c", color: "#fff" }} onClick={() => void sendAnyway(d)}>{t("Send anyway")}</button>
                    </div>
                  </div>
                </div>
              ))}
              <small data-hpd-smoke={`worker-label-${side}`} style={{ display: "block", marginTop: 8, fontSize: 15, fontWeight: 700, opacity: 0.85 }}>{t("🏷 Printed on each photo:")} {side.toUpperCase()} · OMO {job.id}{spot || buildingSpot(job) ? ` · ${[spot.toUpperCase(), buildingSpot(job)].filter(Boolean).join(" · ")}` : ""}{job.address ? ` · ${place(job)}` : ""} · {t("date taken")}</small>
              {mine.length ? <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, marginTop: 10 }}>
                {mine.map((x) => (
                  <figure key={x.key} data-hpd-smoke="worker-item" data-side={side} data-state={x.state} style={{ margin: 0, position: "relative", borderRadius: 10, overflow: "hidden", background: "#000", aspectRatio: "1" }}>
                    {x.video ? <video src={x.url} muted playsInline style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <img src={x.url} alt="" data-hpd-smoke="worker-item-pic" onClick={() => setZoomPic(x.url)} style={{ width: "100%", height: "100%", objectFit: "cover", cursor: "zoom-in" }} />}
                    {remote?.some((f) => f.mediaId === x.key && f.ok) ? <b data-hpd-smoke="worker-item-ok" style={{ position: "absolute", right: 4, top: 4, padding: "2px 6px", borderRadius: 8, background: "#30a14e", color: "#fff", fontSize: 12 }}>{t("👍 Boss OK")}</b> : null}
                    <b style={{ position: "absolute", left: 4, bottom: 26, maxWidth: "calc(100% - 8px)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", padding: "1px 5px", borderRadius: 6, background: color, color: "#fff", fontSize: 11 }}>{side.toUpperCase()}{x.video ? " 🎥" : ""}{x.spot ? ` · ${x.spot}` : ""}</b>
                    <figcaption style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: "3px 4px", background: "rgba(0,0,0,.65)", color: "#fff", fontSize: 13, fontWeight: 700, textAlign: "center" }}>
                      {x.state === "sent" ? t("✓ Sent") : x.state === "sending" ? `${t("Sending")} ${x.pct}%` : x.state === "failed" ? <button type="button" data-hpd-smoke="worker-item-wait" onClick={() => void send(x)} style={{ border: 0, background: "#b45309", color: "#fff", borderRadius: 6, fontWeight: 800 }}>{t("⏳ Waiting for signal")}</button> : t("On this phone")}
                    </figcaption>
                  </figure>
                ))}
              </div> : null}
            </section>
          );
        })}
        {/* 🚪 3 Dec: did you get in? comes AFTER the before photos at the door (owner: "we have the before images, we can say we
            got refused access or we got no access, or then click start the job"). */}
        {step === "work" ? <button type="button" data-hpd-smoke="worker-finish" style={{ ...big, background: "#30a14e" }} onClick={() => { goStage("finish", `🏁 HPD job ${job.id}: work finished, taking the after photos.`); setMsg(t("🏁 Now take the AFTER photos: same spots as before, lights on.")); window.setTimeout(() => document.querySelector("[data-hpd-smoke=worker-side-after]")?.scrollIntoView({ block: "center", behavior: "smooth" }), 100); }}>{t("🏁 I finished the work: take AFTER photos")}</button> : null}
        {job.pass && (waitMsgs || items.some((x) => x.state === "failed")) ? (() => { const n = items.filter((x) => x.state === "failed").length; return (
          <p data-hpd-smoke="worker-outbox" data-photos={n} data-msgs={waitMsgs} style={{ margin: "8px 0", padding: 12, borderRadius: 14, background: "rgba(180,83,9,.18)", border: "2px solid #b45309", fontSize: 18, fontWeight: 800 }}>
            📶 {lang === "es" ? `Sin señal: ${n} foto(s) y ${waitMsgs} mensaje(s) guardados en este teléfono. Se mandan solos cuando vuelva la señal.` : `No signal: ${n ? `${n} photo${n === 1 ? "" : "s"}` : ""}${n && waitMsgs ? " and " : ""}${waitMsgs ? `${waitMsgs} message${waitMsgs === 1 ? "" : "s"}` : ""} kept on this phone. They go to your boss by themselves when signal comes back.`}
            <button type="button" data-hpd-smoke="worker-outbox-now" onClick={() => void flush()} style={{ display: "block", marginTop: 8, padding: "8px 14px", borderRadius: 10, border: 0, background: "#b45309", color: "#fff", fontSize: 16, fontWeight: 800 }}>{t("↻ Try now")}</button>
          </p>); })() : null}
        {job.pass && items.length ? <p data-hpd-smoke="worker-sent-line" style={{ fontSize: 17, fontWeight: 700 }}>{lang === "es" ? t(items.every((x) => x.state === "sent") ? "✓ All are on the job card for your boss." : "Sending to the job card… keep this page open.") : items.every((x) => x.state === "sent") ? `✓ All ${items.length} are on job ${job.id}'s card for your boss.` : `Sending to job ${job.id}'s card… keep this page open.`}</p> : null}
        {job.pass ? (
          <section data-hpd-smoke="worker-chat" style={{ margin: "16px 0", padding: 12, borderRadius: 16, border: "2px solid #0a84ff" }}>
            <h3 style={{ margin: "0 0 8px", fontSize: 22 }}>{t("💬 Chat with your boss")}</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 320, overflowY: "auto" }} data-hpd-smoke="worker-chat-list">
              {chat.length ? chat.map((m, i) => (
                <p key={i} data-hpd-smoke="worker-chat-msg" data-from={m.from} style={{ margin: 0, maxWidth: "85%", alignSelf: m.from === "worker" ? "flex-end" : "flex-start", padding: "8px 12px", borderRadius: 14, background: m.from === "worker" ? "#0a84ff" : "rgba(120,120,128,.22)", color: m.from === "worker" ? "#fff" : "inherit", fontSize: 17, whiteSpace: "pre-wrap" }}>
                  <small style={{ display: "block", opacity: 0.75, fontSize: 12 }}>{t(m.from === "worker" ? "You" : "Boss")} · {new Date(m.at).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</small>{m.text}
                </p>
              )) : <small style={{ opacity: 0.7 }}>{t("Ask your boss anything about this job here (no WhatsApp needed).")}</small>}
            </div>
            <form style={{ display: "flex", gap: 8, marginTop: 10 }} onSubmit={async (e) => { e.preventDefault(); const t = draft.trim(); if (!t || chatBusy) return; setChatBusy(true); if (await talk(t)) setDraft(""); setChatBusy(false); }}>
              <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={2} maxLength={1000} placeholder={t("Write to your boss…")} data-hpd-smoke="worker-chat-input" style={{ flex: 1, fontSize: 17, padding: 10, borderRadius: 12, border: "1px solid #8e8e93", resize: "vertical" }} />
              <button type="submit" disabled={chatBusy || !draft.trim()} data-hpd-smoke="worker-chat-send" style={{ ...big, width: "auto", marginTop: 0, padding: "0 18px", fontSize: 18, opacity: chatBusy || !draft.trim() ? 0.5 : 1 }}>{chatBusy ? "…" : t("Send")}</button>
            </form>
            {chatErr ? <small role="status" style={{ color: "#ff453a" }} data-hpd-smoke="worker-chat-error">{t(chatErr)}</small> : null}
          </section>
        ) : null}
        {/* No WhatsApp step (owner, 25 Nov: "I don't need them to send me back on WhatsApp ... they're not labeled"): the
            photos only go to the job card; an old link without the upload pass says so. */}
        {!job.pass ? <p data-hpd-smoke="worker-old-link" style={{ padding: "12px 14px", borderRadius: 12, background: "rgba(255,69,58,.15)", fontWeight: 700, fontSize: 18 }}>{t("⚠️ This is an old link: your photos can't reach the job card from it. Ask your boss to send you the job again, then take the photos from the new link.")}</p> : null}
        <button type="button" style={{ ...big, background: finished ? "#6e6e73" : "#ff9f0a" }} data-hpd-smoke="worker-done" onClick={async () => {
          const f = !finished; save(done, f);
          if (!f) { if (outcome === "partial_work_completed") setOutcome(""); return; }
          const b = Math.max(items.filter((x) => x.side === "before").length, sentCount.before), a = Math.max(items.filter((x) => x.side === "after").length, sentCount.after);
          // 🚫 11 Dec: places marked Can't do = the job is sent as Partial work, with each place not done and why.
          const part = Object.keys(skip).length > 0;
          const text = part ? workerOutcomeText(job.id, "partial_work_completed", b, a, skipNote(skip)) : `HPD job ${job.id} is done. Before: ${b}, after: ${a}${job.pass ? " (on the job card)" : ""}.`;
          if (job.pass) { if (await talk(text, undefined, !part)) { if (part) setOutcome("partial_work_completed"); setMsg(t(part ? "✓ Sent as Partial work: your boss sees which places were not done and why." : "✓ Your boss sees it in the chat below.")); } return; }
          const nav = navigator as Navigator & { share?: (d: { text: string }) => Promise<void> };
          try { if (nav.share) { await nav.share({ text }); setMsg(t("Sent.")); } else { await navigator.clipboard.writeText(text); setMsg(t("Copied: paste it in a text to your boss.")); } } catch { setMsg(t("Marked done on this phone.")); }
        }}>{finished ? t("✓ Done (tap to undo)") : Object.keys(skip).length ? `✅ ${t("Job done")} · ${t("Partial work")} (${Object.keys(skip).length} ${t("not done")})` : t("✅ Job done")}</button>
        {/* 🚪 Couldn't do it (owner, 30 Nov, ER00108): what happened goes to the boss's job card, which offers the matching affidavit. */}
        {/* 2 Dec (owner: "did you get in? It's the same exact thing, why you have two of them, don't confuse it"): No access /
            Done by others are asked once, at the door. After Start, this box is only for stopping part way. */}
        {!finished && (step === "work" || step === "finish") ? (
          <section data-hpd-smoke="worker-outcome" style={{ marginTop: 16, padding: 14, borderRadius: 16, border: "2px solid #ff453a", background: "rgba(255,69,58,.08)" }}>
            <b style={{ display: "block", fontSize: 20, marginBottom: 6 }}>{t("Had to stop? Tell your boss what happened:")}</b>
            <textarea value={outcomeNote} onChange={(e) => setOutcomeNote(e.target.value)} rows={2} maxLength={300} placeholder={t("A short note (optional): who you talked to, what you saw…")} data-hpd-smoke="worker-outcome-note" style={{ width: "100%", boxSizing: "border-box", fontSize: 17, padding: 10, borderRadius: 12, border: "1px solid #8e8e93" }} />
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 8 }}>
              {WORKER_OUTCOMES.filter((o) => o.key === "refused_access" || o.key === "partial_work_completed").map((o) => (
                <button key={o.key} type="button" data-hpd-smoke="worker-outcome-btn" data-outcome={o.key} aria-pressed={outcome === o.key} disabled={outcomeBusy} style={{ minHeight: 58, borderRadius: 14, border: outcome === o.key ? "3px solid #30a14e" : "1px solid #8e8e93", background: outcome === o.key ? "rgba(48,161,78,.18)" : "transparent", color: "inherit", fontSize: 17, fontWeight: 800 }} onClick={async () => {
                  setOutcomeBusy(true);
                  const b = Math.max(items.filter((x) => x.side === "before").length, sentCount.before), a = Math.max(items.filter((x) => x.side === "after").length, sentCount.after);
                  const text = workerOutcomeText(job.id, o.key, b, a, skipNote(skip, outcomeNote));
                  let ok = false;
                  if (job.pass) ok = await talk(text);
                  else { const nav = navigator as Navigator & { share?: (d: { text: string }) => Promise<void> }; try { if (nav.share) await nav.share({ text }); else await navigator.clipboard.writeText(text); ok = true; } catch { /* closed */ } }
                  setOutcomeBusy(false);
                  if (ok) { setOutcome(o.key); setOutcomeNote(""); setMsg(`${t("✓ Sent to your boss:")} ${t(o.label)}.${b ? "" : ` ${t("Take a photo of the door or building if you can.")}`}`); }
                }}>{o.icon} {t(o.label)}</button>
              ))}
            </div>
          </section>
        ) : null}
        {/* 🔒 3 Dec (owner: "when the job is done it needs to be closed on the job card ... written closed ... with the Worker
            job done, whatever the outcome is"): once the worker says Job done or what happened, one big CLOSED box. */}
        {finished || outcome ? (() => { const o = WORKER_OUTCOMES.find((x) => x.key === outcome); return (
          <section data-hpd-smoke="worker-closed" style={{ marginTop: 16, padding: 16, borderRadius: 16, border: "3px solid #30a14e", background: "rgba(48,161,78,.15)", textAlign: "center" }}>
            <b style={{ display: "block", fontSize: 28, letterSpacing: 1 }}>🔒 {t("CLOSED")}</b>
            <span style={{ display: "block", fontSize: 18, marginTop: 4 }}>{o ? `${o.icon} ${t(o.label)}` : finished ? t("Job done") : ""} · {t("sent to your boss")}</span>
          </section>); })() : null}
        {msg ? <p role="status" data-hpd-smoke="worker-msg">{msg}</p> : null}
        <section className="wj-reset" data-hpd-smoke="worker-reset-box">
          <b>{t("Made a mistake?")}</b>
          <span>{t("Go back to step 1 and correct it. Your photos, notes and appointment stay.")}</span>
          <button type="button" data-hpd-smoke="worker-reset" className={resetAsk ? "is-armed" : ""} onClick={() => void resetCard()}>{t(resetAsk ? "✅ Tap again: reset the card" : "🔄 Reset this job card")}</button>
          {resetAsk ? <button type="button" data-hpd-smoke="worker-reset-keep" onClick={() => setResetAsk(false)}>{t("Keep it as it is")}</button> : null}
        </section>
        <p style={{ opacity: 0.6, fontSize: 15, marginTop: 24 }}>{t("Only your job is shown here.")}</p>
      </div>
    </main>
  );
}
