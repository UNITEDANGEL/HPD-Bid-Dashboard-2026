"use client";
// Invitations to bid on the field map: the envelope button flips the map from your jobs to the open
// invitations (due today later than now, or later; from scripts/fetch_upcoming_bids.py). For each:
// read the job and the invitation, save your price (with help from your past winning bids), review
// the filled package (lib/bid-fill.ts) and send it to HPD's bid fax through HumbleFax. The fax is
// checked against HumbleFax's confirmation email and can be resent. "My bids" tracks every bid sent:
// won, not awarded or pending, and your win rate (lib/bid-records.ts).
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import SentBidStats from "./SentBidStats";
import { priceHelp, readScope, winChance, whyPriceLine, type PricedJob, bestPrice, highPriceKind } from "../../lib/bid-price";
import { secondLook } from "../../lib/bid-second-look";
import { tradeOf, beats, bidStats, easyWin, historyRows, filterHistory, myPrices, workHistory, workKey, workLabel, type Group, type HistoryFilter, type MarketJob, type MonthPoint, type WorkPrice } from "../../lib/bid-stats";
import type { UpcomingBid } from "../../lib/bid-fill";
import { HPD_STATUS_WORKER_URL } from "../../lib/paperwork";
import { autoResendPlan, lineOf } from "../../lib/bid-records";
import { sentAlready, bidHistory, currentRecord, earlierRounds, FAX_LINES, MAX_BATCH, sendBatchBidFax, type FaxLine, bidResult, bidsToCheck, checkBidFax, faxState, mergeServerBidsAndKeep, readBidRecords, readSession, saveSession, SESSION_KEY, todaySummary, withLog, type BiddingSession, saveBidRecord, sendBidFax, sendNoBidFax, winRate, type BidRecord } from "../../lib/bid-records";
import "./bids.css";
import Skeleton from "./Skeleton";
import BuildingFacts from "./BuildingFacts";
import { BuildingHero } from "./BuildingPhoto";
import ItbPages, { pagePictures } from "./ItbPages";
import { getPages } from "../../lib/page-cache";
import { bestWithFloor, floorKind, readFloors, saveFloor, type Floors } from "../../lib/cost-floor";
import { jobSummary, lineText, unitOf } from "../../lib/job-summary";
import { materialList, buyText } from "../../lib/material-list";
import { loadMeasured, parseMeasured, saveMeasured, withMeasured } from "../../lib/measured-size";
import { termsIn } from "../../lib/construction-terms";
import { jobStory } from "../../lib/job-story";
import { bidDetail } from "../../lib/bid-detail";
import { bidSay } from "../../lib/bid-say";
import { placeOf } from "../../lib/bid-place";
import { cardLayout, type Box } from "../../lib/pin-layout";
import BidPopup from "./BidPopup";
import AllBids, { DayCard, isLeft, sentWords, sumOf, type BidDay, type BidTile, type BidView } from "./AllBids";
import MyBids from "./MyBids";
import BidDetail from "./BidDetail";
import type { ChatCard } from "../../lib/chat-cards";
import { jobIcon, jobPictureSvg, shortJob } from "../../lib/job-icon";
import { readRates, saveRate, unitWord, type Rates } from "../../lib/my-rates";
import { syncPricing } from "../../lib/pricing-sync";
import { calcContext, calcPrice } from "../../lib/bid-calc";
import { COST_ITEMS, jobCost, paidProfit, profitAt, quickCost, readCosts, saveCost, type Costs, type PaidJob } from "../../lib/costs";
import { isNoBid, mergeServerNoBids, NO_BID_REASONS, noBidsToCheck, readNoBids, saveNoBid, type NoBid } from "../../lib/no-bid";
import { buildingHistory } from "../../lib/building-bids";
import { batchCandidates, bidChecklist, earlyDeadline, timeLeft, urgency } from "../../lib/bid-checklist";
import { loadPapers } from "../../lib/papers";
import { appendScope, fillLeadScope, groupRate, lineKey, loadLeadRates, priceScope, rateGroups, saveLeadRates, scopeMoney, startingLeadRates, withGroupRate, type LeadRates } from "../../lib/lead-scope";
import { itbPdfUrl, loadPrivate, withPrivate } from "../../lib/private-data";
import { notify } from "../../lib/chime";
import FaxTracker from "./FaxTracker";
import { appendExtraPages, fileToExtraPage, loadExtraPages, saveExtraPages, type ExtraPage } from "../../lib/bid-extra-pages";
import { treadLine, treadRate } from "../../lib/tread-price";

const NY_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });
const NY_TIME = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" });
const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const money2 = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = (iso?: string) => (iso ? NY_TIME.format(new Date(iso)) : "");

function dueLabel(bid: { bidDue: string; bidDueTime?: string }) {
  const [y, m, d] = bid.bidDue.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
  return `${weekday} ${m}/${d}${bid.bidDueTime ? ` · ${bid.bidDueTime}` : ""}`;
}

function dueWhen(bid: UpcomingBid) {
  const today = NY_DAY.format(new Date());
  const days = Math.round((Date.parse(bid.bidDue) - Date.parse(today)) / 86400000);
  if (days <= 0) return { text: "due today", tone: "today" };
  if (days === 1) return { text: "due tomorrow", tone: "soon" };
  return { text: `due in ${days} days`, tone: "later" };
}

// Still open: due today later than now, or a future day (New York time). Past bids can't be sent.
const NY_CLOCK = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
function dueMinutes(time: string) {
  const m = /^(\d{1,2}):(\d{2})\s*([AP])M$/i.exec(time.trim());
  if (!m) return 24 * 60;
  return ((Number(m[1]) % 12) + (m[3].toUpperCase() === "P" ? 12 : 0)) * 60 + Number(m[2]);
}
export function stillOpen(bid: UpcomingBid, now = new Date()) {
  const today = NY_DAY.format(now);
  if (bid.bidDue !== today) return bid.bidDue > today;
  const [h, m] = NY_CLOCK.format(now).split(":").map(Number);
  return dueMinutes(bid.bidDueTime || "") > h * 60 + m;
}

const dayAfter = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const TONE_ORDER: Record<string, number> = { today: 0, soon: 1, later: 2 };
function byUrgency(a: UpcomingBid, b: UpcomingBid) {
  const ta = TONE_ORDER[dueWhen(a).tone], tb = TONE_ORDER[dueWhen(b).tone];
  if (ta !== tb) return ta - tb;
  // By the real clock: 11:00 AM comes before 1:00 PM (as text it was the other way round).
  return String(a.bidDue).localeCompare(String(b.bidDue)) || (dueMinutes(a.bidDueTime || "") || 0) - (dueMinutes(b.bidDueTime || "") || 0);
}

const FAX_TEXT = {
  saved: "", waiting: "📠 Faxed to HPD · waiting for HumbleFax's confirmation",
  confirmed: "✓ Fax confirmed by HumbleFax", failed: "✗ Fax failed: resend it", unconfirmed: "⚠ Sent, but no confirmation from HumbleFax after 15 minutes",
} as const;

// "3:00 PM" -> "0900" style key for sorting by time of day.
function minutesOf(time?: string) {
  const m = /^(\d{1,2}):(\d{2})\s*([AP])M$/i.exec(time || "");
  const n = m ? ((Number(m[1]) % 12) + (m[3].toUpperCase() === "P" ? 12 : 0)) * 60 + Number(m[2]) : 1439;
  return String(n).padStart(4, "0");
}

function badge(record?: BidRecord) {
  if (!record) return null;
  const state = faxState(record);
  if (state === "saved") return { text: `${money(record.price)} saved`, tone: "saved" };
  if (state === "failed") return { text: `Fax failed · resend ${money(record.sentPrice || record.price)}`, tone: "failed" };
  if (state === "confirmed") return { text: `✓ Fax confirmed · ${money(record.sentPrice || record.price)}`, tone: "sent" };
  return { text: `Fax going through · ${money(record.sentPrice || record.price)}${state === "unconfirmed" ? " · no answer yet" : ""}`, tone: "pending" };
}

const WALK_KEY = "hpd-bid-walk";
const BORO_NAME: Record<string, string> = { MN: "Manhattan", BX: "Bronx", BK: "Brooklyn", QN: "Queens", SI: "Staten Island" };

// What the chat on the map asks the bids to do (2 Nov): show a borough / day on the map, or go to the next bid.
export type BidsChat = { n: number; kind: "show"; boro: string; day: "all" | "0" | "1" } | { n: number; kind: "next"; day?: "0" | "1" };
// The walk to a bid, slowed down (owner, 5 Nov: "slow down when you're zooming out to the building ... let me look at the
// image of the building, then open the work description page and scroll it slowly left and right, read the whole
// description"): the city, then the building, its photo, then HPD's page read along. Faster under a test robot.
const walkPace = () => { try { return navigator.webdriver ? 0.35 : 1; } catch { return 1; } };

export default function BidsMode({ open, map, history, onClose, notifUnread = 0, onNotifications, focusOmo = "", onFocused, chat = null, onChat }: { open: boolean; map: any; history: PricedJob[]; onClose: () => void; notifUnread?: number; onNotifications?: () => void; focusOmo?: string; onFocused?: () => void; chat?: BidsChat | null; onChat?: (reply: string, cards?: ChatCard[]) => void }) {
  const [bids, setBids] = useState<UpcomingBid[] | null>(null);
  // Invitations past their deadline (kept a few days by the reader): your sent ones still open from Mine / a link.
  const [pastBids, setPastBids] = useState<UpcomingBid[]>([]);
  const [pastDay, setPastDay] = useState("");
  // 📎 Pages added to the open bid.
  const extraInput = useRef<HTMLInputElement | null>(null);
  const [extraPages, setExtraPages] = useState<ExtraPage[]>([]);
  const [extraMsg, setExtraMsg] = useState("");
  // HPD's pages: signed in (private route answers), small page pictures on the list, one bid's pages full screen.
  const [privOk, setPrivOk] = useState(false);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [pagesFor, setPagesFor] = useState<UpcomingBid | null>(null);
  // Your own minimum per kind of work (lib/cost-floor): the best price never goes under it.
  const [floors, setFloors] = useState<Floors>({});
  const [floorEdit, setFloorEdit] = useState<string | null>(null);
  useEffect(() => { setFloors(readFloors()); }, []);
  // Your rates (per sq ft / door / window / part / job) -> "My price" from the job summary.
  const [rates, setRates] = useState<Rates>({});
  const [rateEdit, setRateEdit] = useState<Record<string, string>>({});
  // HPD's full description text is folded away by default (the page pictures above show the same words).
  const [showText, setShowText] = useState(false);
  useEffect(() => { setRates(readRates()); }, []);
  // Your costs (lib/costs): materials + labor per kind of work, and the trip; the calculator shows the profit.
  const [costs, setCosts] = useState<Costs>({});
  const [costEdit, setCostEdit] = useState<Record<string, { material: string; labor: string }>>({});
  useEffect(() => { setCosts(readCosts()); }, []);
  // Rates, minimums and costs from your other devices (your own Google Drive): the newest change of each wins.
  const [pricingSync, setPricingSync] = useState<"" | "off" | "on">("");
  useEffect(() => {
    let gone = false;
    void syncPricing().then((r) => {
      if (gone) return;
      setPricingSync(r ? "on" : "off");
      if (r) { setRates(readRates()); setFloors(readFloors()); setCosts(readCosts()); }
    });
    return () => { gone = true; };
  }, []);
  // No bid (lib/no-bid): decided not to bid this invitation, with a reason.
  const [noBids, setNoBids] = useState<Record<string, NoBid>>({});
  const [noBidAsk, setNoBidAsk] = useState(false);
  // "No bid, too far" by voice (23 Oct): the reasons open with the one you said picked out; your tap confirms it.
  const [noBidHint, setNoBidHint] = useState("");
  useEffect(() => {
    const on = (e: Event) => {
      const said = String((e as CustomEvent<string>).detail || "").toLowerCase();
      const hint = /far|distance|drive|long way/.test(said) ? "Too far" : /cheap|low|not worth|money|price/.test(said) ? "Price too low to be worth it" : /can'?t do|don'?t do|not our|no license|not my/.test(said) ? "Can't do this work" : /busy|booked|no time|schedule/.test(said) ? "Too busy that day" : /building|access|dangerous|bad/.test(said) ? "Bad building / access" : "";
      setNoBidHint(hint);
      setNoBidAsk(true);
      window.setTimeout(() => document.querySelector('[data-hpd-smoke="fc-nobid-ask"]')?.scrollIntoView({ block: "center", behavior: "smooth" }), 200);
      window.dispatchEvent(new CustomEvent("hpd-no-bid-answer", { detail: hint }));
    };
    window.addEventListener("hpd-no-bid", on);
    return () => window.removeEventListener("hpd-no-bid", on);
  }, []);
  useEffect(() => { setNoBids(readNoBids()); }, []);
  const noBidOf = (b: { omo: string; bidDue: string }) => isNoBid(noBids, b);
  const [bidsReadAt, setBidsReadAt] = useState("");
  // Invitation PDFs the reader couldn't read (no OMO # or bid due date): shown, never dropped silently.
  const [unread, setUnread] = useState<{ file: string; omo?: string; why: string }[]>([]);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"open" | "mine" | "stats" | "history">("open");
  // Stats in separate pages, not one long scroll (owner, 19 Oct): progress, wins & prices, your costs & rates.
  const [statsPage, setStatsPage] = useState<"mine" | "progress" | "prices" | "costs">("mine");
  // The home screen's "Bid stats" opens straight on Stats (this stays mounted, so check each time it opens).
  useEffect(() => {
    if (!open) return;
    let asked: string | null = null;
    try { asked = sessionStorage.getItem("hpd-bids-tab"); sessionStorage.removeItem("hpd-bids-tab"); } catch {}
    if (asked === "stats" || asked === "history" || asked === "mine") setTab(asked);
  }, [open]);
  const [selected, setSelected] = useState<UpcomingBid | null>(null);
  // Sent: back to the bids map by itself, with a note (owner, 23 Oct: "once I send, it should go back to the bids map").
  // next: the bid the app moved on to by itself; "Come back" returns to the one just sent.
  const [sentNote, setSentNote] = useState<{ omo: string; price: number; next?: string; noBid?: boolean } | null>(null);
  useEffect(() => { if (!sentNote) return; const t = window.setTimeout(() => setSentNote(null), sentNote.next ? 15000 : 8000); return () => window.clearTimeout(t); }, [sentNote]);
  // Glide the map to a building (zooms out and back in, so you see where it is).
  const flyTo = (b: UpcomingBid) => {
    if (!Number.isFinite(b.lat) || !Number.isFinite(b.lng)) return;
    try { if (map?.flyTo) map.flyTo([b.lat, b.lng], 16, { duration: 1.2 }); else map?.setView?.([b.lat, b.lng], 16); } catch { /* map not ready */ }
  };
  // Going to a bid (owner, 2 Nov: "it zooms into the map first, shows me where the bid is located, which borough, then
  // opens the work description page"): the map shows the borough, then the building, with the borough and address on
  // top; then the bid opens on HPD's job description page, zoomed in (ItbPages showDescription).
  const [arriving, setArriving] = useState<{ omo: string; boro: string; address: string; what: string } | null>(null);
  const arriveTimer = useRef(0);
  const [showDesc, setShowDesc] = useState(0);
  const openBidRef = useRef<(b: UpcomingBid, page?: boolean) => void>(() => {});
  // On unless turned off on the bid card ("🗺 Map, then HPD's page").
  const [walk, setWalk] = useState(true);
  // 👋 Tapping Bids starts with a short hello (owner, 3 Nov: "let's start the bidding process, these are what's due,
  // whatever is next ... you want to start?"): what's left to bid, the next one, and one tap to start the walk.
  const [welcome, setWelcome] = useState(false);
  useEffect(() => { setWelcome(open && !focusOmo); }, [open, focusOmo]);
  useEffect(() => { if (selected || arriving) setWelcome(false); }, [selected, arriving]);
  useEffect(() => { try { setWalk(localStorage.getItem(WALK_KEY) !== "off"); } catch { /* private mode */ } }, []);
  const toggleWalk = () => setWalk((v) => { try { localStorage.setItem(WALK_KEY, v ? "off" : "on"); } catch { /* private mode */ } return !v; });
  function goToBid(b: UpcomingBid, then?: () => void, flyWhenOff = false) {
    window.clearTimeout(arriveTimer.current);
    if (!walk) { if (flyWhenOff) flyTo(b); openBidRef.current(b); then?.(); return; }
    const open = () => { setArriving(null); openBidRef.current(b, true); then?.(); };
    if (!map || !Number.isFinite(b.lat) || !Number.isFinite(b.lng)) { open(); return; }
    setSelected(null);
    setListSize("peek");
    setArriving({ omo: b.omo, boro: BORO_NAME[String(b.borough || "").toUpperCase()] || b.borough || "", address: b.address || "", what: [jobSummary(b.description || "").lines.map(lineText)[0], dueLabel(b)].filter(Boolean).join(" · ") });
    const k = walkPace();
    try { if (map.flyTo) map.flyTo([b.lat, b.lng], 12, { duration: 2.2 * k, easeLinearity: 0.15 }); else map.setView?.([b.lat, b.lng], 12); } catch { /* map not ready */ }
    arriveTimer.current = window.setTimeout(() => {
      try { if (map.flyTo) map.flyTo([b.lat, b.lng], 17, { duration: 3 * k, easeLinearity: 0.15 }); else map.setView?.([b.lat, b.lng], 17); } catch { /* map not ready */ }
      // At the building: the card opens on its photo first, a moment to look, then HPD's work description.
      arriveTimer.current = window.setTimeout(() => {
        setArriving(null);
        openBidRef.current(b, false);
        setLooking(b.omo);
        then?.();
        window.setTimeout(() => document.querySelector(".fc-bid-sheet .fc-bid-body")?.scrollTo?.({ top: 0 }), 50);
        arriveTimer.current = window.setTimeout(() => { setLooking(""); setShowDesc((n) => n + 1); }, 3000 * k);
      }, 3300 * k);
    }, 2600 * k);
  }
  // 🏢 The few seconds the building's photo is shown before HPD's page opens.
  const [looking, setLooking] = useState("");
  useEffect(() => () => window.clearTimeout(arriveTimer.current), []);
  const busyRef = useRef(false);
  // 📍 The pop-up of the pin you tapped (30 Dec, B1); "at" is which one, when several bids share one spot.
  const [pop, setPop] = useState<{ omos: string[]; at: number; from: number } | null>(null);
  const popOmo = pop ? pop.omos[pop.at] : "";
  const popRef = useRef(popOmo);
  popRef.current = popOmo;
  const pinLayoutRef = useRef<(quick?: boolean) => void>(() => {});
  const fitRef = useRef<(seconds?: number) => void>(() => {});
  const popOpenRef = useRef<(picked: string[]) => void>(() => {});
  // 📋 The slim bar under the map shows one bid (31 Dec, owner's pick 2); swiped up it is the list: what's left to send, or the ones done.
  const [barView, setBarView] = useState<BidView>("bar");
  const [barOmo, setBarOmo] = useState("");
  const barOmoRef = useRef("");
  const barHeight = useRef(0);
  useEffect(() => { if (!open) { setBarView("bar"); setBarOmo(""); } }, [open]);
  const allOnRef = useRef(false);
  useEffect(() => { if (selected || arriving || !open) setPop(null); }, [selected, arriving, open]);
  busyRef.current = Boolean(selected || arriving || pop);
  const walkRef = useRef(walk);
  walkRef.current = walk;
  const [records, setRecords] = useState<Record<string, BidRecord>>({});
  const [draft, setDraft] = useState("");
  // 🎙 30 Nov (owner: "voice process should be very nice and simple"): while the helper listens, the 🎤 glows and a pill
  // under the price shows "Listening…" and then the words it hears; tap 🎤 again to stop.
  const [mic, setMic] = useState<{ on: boolean; heard: string }>({ on: false, heard: "" });
  useEffect(() => {
    const on = (e: Event) => { const d = (e as CustomEvent<{ on: boolean; heard?: string }>).detail || { on: false }; setMic((m) => ({ on: Boolean(d.on), heard: d.on ? (typeof d.heard === "string" ? d.heard : m.on ? m.heard : "") : "" })); };
    window.addEventListener("hpd-listening", on);
    return () => window.removeEventListener("hpd-listening", on);
  }, []);
  const [reason, setReason] = useState("");
  // A sent bid is locked: its price changes only through "Revise this bid" (HPD already has it).
  const [revising, setRevising] = useState(false);
  // Two taps instead of confirm() boxes: iPhone Safari blocks those after a few, and the button then does nothing.
  const [armed, setArmed] = useState<"" | "send" | "send-7804" | "send-7805" | "revise" | "confirmed" | "self" | "high" | "nobid" | "nobid-7804" | "nobid-7805">("");
  // "Price saved" shown for a few seconds after saving.
  const [savedFlash, setSavedFlash] = useState(0);
  const [shareNote, setShareNote] = useState("");
  const [sentStats, setSentStats] = useState<{ byWork: { work: string; bids: number; won: number; winRate: number; lostAboveBy: number | null; lostAbovePct: number | null }[]; priceAlerts?: { work: string; kind: "losing" | "under"; lost?: number; of?: number; gapPct?: number; won?: number; underPct?: number }[] } | null>(null);
  useEffect(() => {
    if (!open || sentStats) return;
    fetch("/data/bid_win_stats.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then(setSentStats).catch(() => {});
  }, [open, sentStats]);
  // Mine: a bid whose invitation is closed opens its timeline and history right in the list.
  const [openRecord, setOpenRecord] = useState("");
  // Google connection (sending the fax goes through your Gmail): checked when the invitations open.
  const [google, setGoogle] = useState<{ connected: boolean; canEmail: boolean } | null>(null);
  useEffect(() => {
    if (!open) return;
    fetch("/api/drive/session", { cache: "no-store" }).then((r) => r.json()).then((d) => setGoogle({ connected: !!d?.connected, canEmail: !!d?.canEmail })).catch(() => {});
  }, [open]);
  // Description text size (remembered on this phone).
  const [bigText, setBigText] = useState(false);
  useEffect(() => { try { setBigText(localStorage.getItem("hpd-bid-text") === "xl"); } catch {} }, []);
  const [filled, setFilled] = useState<{ omo: string; price: number; previous?: number; url: string; name: string; file: File; bytes: Uint8Array } | null>(null);
  useEffect(() => {
    setExtraMsg("");
    if (!selected) { setExtraPages([]); return; }
    const omo = selected.omo;
    const mine = loadExtraPages(omo);
    setExtraPages(mine);
    // A page kept for the job in the private files (ER09991's Work Description Form, 10 Nov): added by itself once.
    if (mine.length) return;
    void fetch(`/api/private/extra/${encodeURIComponent(omo)}.pdf`, { credentials: "same-origin" }).then(async (r) => {
      if (!r.ok || !/pdf/i.test(r.headers.get("content-type") || "")) return;
      const buf = new Uint8Array(await r.arrayBuffer());
      let bin = "";
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      const page = { name: `${omo} Work Description Form.pdf`, type: "application/pdf", data: btoa(bin), at: new Date().toISOString() };
      saveExtraPages(omo, [page]); // kept on the phone when there's room; shown and used either way
      setExtraPages((cur) => (cur.some((x) => x.name === page.name) ? cur : [...cur, page]));
    }).catch(() => {});
  }, [selected?.omo]); // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [fullText, setFullText] = useState(false);
  const [showSimilar, setShowSimilar] = useState(false);
  const [session, setSession] = useState<BiddingSession | null>(null);
  // The checklist opens by itself the first time you open bids each day; your open / closed choice is kept for the day.
  // Multi-bid sitting: the checklist's to-do bids one after another (OMOs in order), and what happened to each.
  const [sitting, setSitting] = useState<{ omos: string[]; at: number; skipped: string[]; done: boolean; again?: number } | null>(null);
  const [checklistOpen, setChecklistOpen] = useState(() => {
    try { return localStorage.getItem(`hpd-checklist-${NY_DAY.format(new Date())}`) !== "closed"; } catch { return true; }
  });
  // The list is a panel over the map with three heights: "peek" (just its bar: the map shows, how it opens),
  // "half" and "full". Tap or drag the bar to change it.
  const [listSize, setListSize] = useState<"peek" | "half" | "full">("peek");
  const listCollapsed = listSize === "peek";
  // Pulling the list up (or opening it) means you're picking yourself: the welcome card steps aside.
  useEffect(() => { if (listSize !== "peek") setWelcome(false); }, [listSize]); // eslint-disable-line react-hooks/exhaustive-deps
  const setListCollapsed = (v: boolean | ((x: boolean) => boolean)) => setListSize((cur) => ((typeof v === "function" ? v(cur === "peek") : v) ? "peek" : cur === "peek" ? "half" : cur));
  const dragRef = useRef<{ y: number; size: "peek" | "half" | "full" } | null>(null);
  // Which day's invitations to show: all, today, tomorrow or the day after (remembered on the phone).
  // Only for the day it was picked (30 Dec: "Tomorrow" from the night before hid the 14 bids due that day).
  // "all" or the day itself (31 Dec: "let me pick Monday or Tuesday"): any day with bids, not only the next three.
  const [dayPick, setDayPick] = useState<string>(() => {
    try { const now = NY_DAY.format(new Date()), v = localStorage.getItem("hpd-bids-day") || ""; return localStorage.getItem("hpd-bids-day-on") === now && /^\d{4}-\d\d-\d\d$/.test(v) && v >= now ? v : "all"; } catch { return "all"; }
  });
  useEffect(() => { try { localStorage.setItem("hpd-bids-day", dayPick); localStorage.setItem("hpd-bids-day-on", NY_DAY.format(new Date())); } catch { /* private mode */ } }, [dayPick]);
  // Max map (owner, 23 Oct: "I need max space on the map, auto hide all / today / tomorrow"): the day buttons fold into
  // one 📅 pill; tapping it opens them, picking a day (or 6 s without a tap) folds them away again.
  const [daysOpen, setDaysOpen] = useState(false);
  useEffect(() => {
    if (!daysOpen) return;
    const t = window.setTimeout(() => setDaysOpen(false), 6000);
    return () => window.clearTimeout(t);
  }, [daysOpen, dayPick]);
  // The list fills the screen below the header (the header's height changes with the warnings in it).
  const bannerRef = useRef<HTMLDivElement | null>(null);
  // Room for the list: the map area's height minus the header (both measured inside the map area).
  const [listRoom, setListRoom] = useState(0);
  useEffect(() => {
    const el = bannerRef.current;
    const area = el?.offsetParent as HTMLElement | null;
    if (!el || !area || typeof ResizeObserver === "undefined") return;
    // Leaves room for the bottom dock (28 Oct).
    const measure = () => setListRoom(Math.max(160, area.clientHeight - (el.offsetTop + el.offsetHeight) - 24 - 12 - ((document.querySelector(".fc-dock") as HTMLElement | null)?.offsetHeight || 0)));
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(area);
    measure();
    return () => ro.disconnect();
  }, [open]);
  const [clock, setClock] = useState(() => Date.now());
  const [market, setMarket] = useState<PricedJob[] | null>(null);
  const [marketJobs, setMarketJobs] = useState<MarketJob[]>([]);
  const layerRef = useRef<any>(null);

  // Bids saved on other phones (status server), as soon as the app opens and every 2 minutes. It can be
  // slow or busy: try up to 3 times. Fax checks wait for this first pull, so an old copy on this device
  // is never checked or saved over the newer one from another phone.
  const [pulled, setPulled] = useState(false);
  useEffect(() => {
    setRecords(readBidRecords());
    setSession(readSession());
    const tick = window.setInterval(() => setClock(Date.now()), 30000);
    let stopped = false;
    const pull = async (tries = 3) => {
      for (let i = 0; i < tries && !stopped; i++) {
        try {
          const r = await fetch(`${HPD_STATUS_WORKER_URL}/overrides`, { cache: "no-store" });
          const data = r.ok ? await r.json() : null;
          if (data?.overrides) {
            setRecords((local) => mergeServerBidsAndKeep(local, data.overrides));
            setNoBids((local) => mergeServerNoBids(local, data.overrides));
            const remote = data.overrides[SESSION_KEY] as BiddingSession | undefined;
            if (remote?.startedAt) setSession((mine) => (!mine || String(remote.endedAt || remote.startedAt) > String(mine.endedAt || mine.startedAt) ? remote : mine));
            break;
          }
        } catch { /* offline: try again */ }
        await new Promise((done) => setTimeout(done, 1500 * (i + 1)));
      }
      if (!stopped) setPulled(true);
    };
    void pull();
    const refresh = window.setInterval(() => void pull(1), 120000);
    return () => { stopped = true; window.clearInterval(refresh); window.clearInterval(tick); };
  }, []);
  useEffect(() => {
    if (!open) return;
    if (!market) {
      // What HPD paid for every invitation you received, whoever won (NYC Open Data, nightly).
      fetch("/data/market_awards.json", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => { setMarketJobs(Array.isArray(data?.jobs) ? data.jobs : []); return data; })
        .then((data) => setMarket(Array.isArray(data?.jobs) ? data.jobs.map((j: { omo: string; description: string; amount: number; awardDate: string; won: boolean; address?: string; area?: string; boro?: string }) => ({ id: j.omo, description: j.description, amount: j.amount, date: j.awardDate, won: j.won, address: [j.address, j.area || j.boro].filter(Boolean).join(" · ") })) : []))
        .catch(() => setMarket([]));
    }
    if (bids) return;
    Promise.all([fetch("/data/upcoming_bids.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))), loadPrivate()])
      // HPD's notes with the tenant's contact come from the signed-in private route.
      .then(([raw, priv]) => { setPrivOk(!!priv); return [raw, priv] as const; })
      .then(([raw, priv]) => ({ ...raw, bids: Array.isArray(raw?.bids) ? withPrivate(raw.bids, priv?.bids) : raw?.bids }))
      .then((data) => { setBidsReadAt(String(data?.generatedAt || "")); setUnread(Array.isArray(data?.unread) ? data.unread : []); setBids(Array.isArray(data?.bids) ? data.bids.filter((b: UpcomingBid) => stillOpen(b)).sort(byUrgency) : []); setPastBids(Array.isArray(data?.bids) ? data.bids.filter((b: UpcomingBid) => !stillOpen(b)) : []);
        // Older invitations (owner, 14 Nov: "I need a revise for all past bids"): kept 45 days in past_bids.json so they still open.
        fetch("/data/past_bids.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((past) => {
          if (Array.isArray(past?.bids)) setPastBids((now) => [...now, ...past.bids.filter((b: UpcomingBid) => !now.some((x) => x.omo === b.omo))]);
        }).catch(() => { /* no past file yet */ });
      })
      .catch(() => { setBids([]); setError("Couldn't load the invitations right now."); });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const awarded = useMemo(() => new Map(history.filter((j) => j.amount > 0).map((j) => [j.id, j.amount])), [history]);
  // Awarded to anyone (open data): a bid of yours that shows here and isn't in your awards was lost.
  const marketAwards = useMemo(() => new Map((market || []).map((j) => [j.id, j.amount])), [market]);
  // Price help compares with every awarded job: other contractors' plus yours.
  const pricing = useMemo(() => {
    if (!market?.length) return history.map((j) => ({ ...j, won: true }));
    const seen = new Set(market.map((j) => j.id));
    return [...market, ...history.filter((j) => !seen.has(j.id)).map((j) => ({ ...j, won: true }))];
  }, [market, history]);
  const record = selected ? currentRecord(selected, records) : undefined;
  // Same OMO invited again: what you sent before. Same building, other jobs you bid recently.
  const rounds = selected ? earlierRounds(selected, records) : [];
  // Earlier HPD jobs at this building: winning price, won or not, your price when the app sent the bid.
  const buildingJobs = useMemo(() => {
    if (!selected || !marketJobs.length) return [];
    const yours: Record<string, number> = {};
    for (const r of Object.values(records)) if (r.status !== "saved" && (r.sentPrice || r.price)) yours[r.omo] = Number(r.sentPrice || r.price);
    return buildingHistory(selected, marketJobs, yours);
  }, [selected, marketJobs, records]);
  const sameBuilding = selected ? Object.values(records).filter((r) => r.omo !== selected.omo && r.address && r.address === selected.address && r.status !== "saved").sort((a, b) => String(b.sentAt).localeCompare(String(a.sentAt))).slice(0, 3) : [];

  const stats = useMemo(() => (marketJobs.length ? bidStats(marketJobs) : null), [marketJobs]);
  const dayKeys = useMemo(() => [0, 1, 2].map((n) => NY_DAY.format(new Date(clock + n * 86400000))), [clock]);
  // One borough only (the chat's "bids in Brooklyn"; the 📍 chip on top clears it). Not remembered.
  const [boroPick, setBoroPick] = useState("");
  const [refit, setRefit] = useState(0);
  // The app left open overnight: "Tomorrow" would now be the wrong day.
  const dayWas = useRef(dayKeys[0]);
  useEffect(() => { if (dayWas.current !== dayKeys[0]) { dayWas.current = dayKeys[0]; setDayPick("all"); } }, [dayKeys]);
  const shownBids = useMemo(() => (bids || []).filter((b) => (dayPick === "all" || b.bidDue === dayPick) && (!boroPick || String(b.borough || "").toUpperCase() === boroPick)), [bids, dayPick, boroPick]);
  // HPD's pages load fast: the job-description page of every bid already drawn on this phone shows as a small
  // picture on its row; the next bids due are drawn ahead (one at a time, after the list shows), so opening
  // them is instant.
  useEffect(() => {
    if (!open || !privOk || !bids?.length) return;
    let live = true;
    const made: string[] = [];
    const descPage = (b: UpcomingBid) => (b.descPages?.length ? b.descPages[0] : 3);
    const show = (omo: string, blob: Blob) => { if (!live) return; const u = URL.createObjectURL(blob); made.push(u); setThumbs((t) => (t[omo] ? t : { ...t, [omo]: u })); };
    const withFile = bids.filter((b) => b.itbFile);
    (async () => {
      for (const b of withFile) {
        const kept = await getPages(itbPdfUrl(b.itbFile!), [descPage(b)]);
        const blob = kept.get(descPage(b));
        if (blob) show(b.omo, blob);
      }
      await new Promise((r) => setTimeout(r, 1500));
      for (const b of withFile.slice(0, 8)) {
        if (!live) return;
        try {
          const pics = await pagePictures(itbPdfUrl(b.itbFile!), Array.from({ length: b.pages || 3 }, (_, i) => i + 1)); // every page (the card shows them all)
          const d = pics.find((p) => p.page === descPage(b));
          if (d) show(b.omo, d.blob);
        } catch {
          // not signed in any more / PDF missing: the bid card says so when opened
        }
      }
    })();
    return () => { live = false; made.forEach((u) => URL.revokeObjectURL(u)); setThumbs({}); };
  }, [open, privOk, bids]);
  // A day with nothing left to bid (e.g. today after the 11 AM bids): show all of them instead of an empty list.
  useEffect(() => {
    if (bids && bids.length && dayPick !== "all" && !shownBids.length) setDayPick("all");
  }, [bids, dayPick, shownBids.length]);
  // Open invitations that are easy wins (work you win well under what other winners get).
  // Each row: the job at a glance, and My price when your rates cover every line.
  const rowSummary = useMemo(() => new Map((bids || []).map((b) => [b.omo, jobSummary(b.description)])), [bids]);
  const rowHelp = useMemo(() => new Map((bids || []).map((b) => [b.omo, market?.length ? priceHelp(b.description, pricing) : null])), [bids, market, pricing]);
  const easyOmos = useMemo(() => new Set((bids || []).filter((b) => stats && easyWin(b.description, stats.workPrices)).map((b) => b.omo)), [bids, stats]);

  const alertOmos = useMemo(() => {
    const day = NY_DAY.format(new Date(clock));
    const hm = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(clock)).split(":").map(Number);
    const t = todaySummary(bids || [], records, day, hm[0] * 60 + hm[1], new Date(clock), (b) => !!noBidOf(b));
    return new Set(t.notSent.filter((r) => r.minutesLeft <= 180).map((r) => r.omo));
  }, [bids, records, clock]);
  const alertKey = [...alertOmos].sort().join();

  const fitted = useRef("");
  const handRef = useRef(false); // you zoomed or dragged the map yourself: it stays where you put it
  const pinSpots = useRef(new Map<string, [number, number]>()); // how far each pin sits from its building
  // Pins: blue hourglass while a fax goes through, green check once HumbleFax confirms, red ! if it
  // failed or a bid due within 3 hours isn't sent; a green ring and $ for an easy win. The job pins are hidden while the map shows bids.
  useEffect(() => {
    if (!map) return;
    map.getContainer?.()?.classList.toggle("is-bids", open);
    layerRef.current?.remove();
    layerRef.current = null;
    if (!open || !bids?.length) return;
    let cancelled = false;
    let stopPins = () => {};
    import("leaflet").then((mod) => {
      if (cancelled) return;
      const L = (mod as any).default || mod;
      const pane = map.getPane("fc-bids") || map.createPane("fc-bids");
      pane.style.zIndex = "640";
      // 📍 A small card on each building (owner, 31 Dec: "clearly see which job is worth how much"): the job's picture, its name, the
      // price. Red = due today, green and small = sent, blue = the one in the bar. Every bid by itself; lib/pin-layout.ts keeps them apart.
      const popOpen = (picked: string[]) => { try { navigator.vibrate?.(12); } catch { /* not on iPhone */ } setWelcome(false);
        // The line to swipe through: every bid still to send, most urgent first; the ones of one box stay together.
        const inOrder = [...rows].sort((a, b) => byUrgency(a.bid, b.bid) || a.bid.omo.localeCompare(b.bid.omo));
        const line = inOrder.filter((x) => x.todo).map((x) => x.bid.omo), omos = inOrder.map((x) => x.bid.omo).filter((o) => picked.includes(o));
        const first = line.findIndex((o) => omos.includes(o));
        const all = first < 0 ? [...omos, ...line] : [...line.slice(0, first).filter((o) => !omos.includes(o)), ...omos, ...line.slice(first).filter((o) => !omos.includes(o))];
        setPop({ omos: all, at: all.indexOf(omos[0]), from: 0 });
      };
      popOpenRef.current = popOpen;
      const rows = shownBids.filter((b) => Number.isFinite(b.lat) && Number.isFinite(b.lng)).map((bid) => {
        const tone = dueWhen(bid).tone;
        const { rec, sent, pendingFax, faxFailed, noBidPin, todo, price, chance } = faceOf(bid);
        const alertPin = alertOmos.has(bid.omo);
        const easyPin = !sent && !rec && easyOmos.has(bid.omo);
        const kind = jobIcon(bid.description || "");
        const small = sent || pendingFax || noBidPin;
        const cls = `fc-bid-pin is-smart is-${tone}${noBidPin ? " is-nobid" : ""}${sent ? " is-sent" : ""}${pendingFax ? " is-pending" : ""}${faxFailed ? " is-fax-failed" : ""}${alertPin ? " is-alert" : ""}${easyPin ? " is-easy" : ""}${bid.kind === "lead" ? " is-lead" : ""}`;
        const pic = noBidPin ? "" : `<span class="fc-bc-pic" title="${kind.label}" data-icon="${kind.icon}">${jobPictureSvg(kind.picture, 29)}</span>`;
        const worth = `<span class="fc-bc-price">${noBidPin ? "No bid" : price === "Not sure" ? "Price?" : price}</span>`;
        const html = `<div class="fc-bc">${pic}${small ? worth : `<span class="fc-bc-text"><small>${faxFailed ? "Fax failed" : shortJob(kind.label)}</small>${worth}</span>`}</div>`;
        const state = sent ? "Sent" : pendingFax ? "Going to HPD" : faxFailed ? "Fax failed" : noBidPin ? "No bid" : "";
        const z = (alertPin ? 4000 : todo ? 1000 : 0) - TONE_ORDER[tone] * 100;
        const marker = L.marker([bid.lat, bid.lng], {
          pane: "fc-bids", title: `${bid.omo} · ${kind.label} · ${bid.address} · ${dueLabel(bid)}${state ? ` · ${state}` : ""}${easyPin ? " · Easy win" : ""}`,
          icon: L.divIcon({ className: cls, html, iconSize: null }), zIndexOffset: z,
        }).on("click", () => popOpen([bid.omo]));
        return { bid, marker, todo, z, size: {} as Record<string, [number, number]>, look: "" };
      });
      const markers = rows.map((x) => x.marker);
      let scale = "", flying = false, sig = "", fitting = false, laidAt = -1, touchedAt = 0, again = 0;
      // A thin line from a card that had to sit beside its building, with a dot on the building itself; under all the cards.
      const lines = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      lines.setAttribute("class", "fc-bc-lines"); pane.append(lines);
      const SCALES = ["", "is-mini", "is-tiny"];
      const layout = (quick = false) => {
        if (cancelled || !layerRef.current) return;
        const size = map.getSize(), area = map.getContainer().getBoundingClientRect();
        const rect = (e: Element | null | undefined): Box | null => { const r = e?.getBoundingClientRect(); return r && r.width && r.height && getComputedStyle(e!).visibility !== "hidden" ? [r.left - area.left, r.top - area.top, r.right - area.left, r.bottom - area.top] : null; };
        const list = rect(document.querySelector('[data-hpd-smoke="fc-bids-list"]'));
        const top = Math.max(0, rect(bannerRef.current)?.[3] || 0), bottom = list && list[1] > top + 24 ? list[1] : size.y;
        const picked = popRef.current, free: Box = [2, top + 3, size.x - 2, bottom - 3];
        // The buttons on the right of the map (Map, Locate), their words too: no pin under them.
        const keep = [...document.querySelectorAll(".fc-map-controls button")].map(rect).filter((x): x is Box => x !== null && x[1] < bottom);
        pane.classList.toggle("is-live", quick);
        pane.classList.toggle("is-one", !!picked);
        // Name and price; on a small piece of map, or with too many bids for it, the smaller cards.
        const tryAt = (s: string) => {
          scale = s; // always said again: the pins may be new ones in a pane that was small
          for (const k of SCALES) if (k) pane.classList.toggle(k, k === s || (k === "is-mini" && s === "is-tiny"));
          const cards = rows.map((x) => {
            const el = x.marker.getElement() as HTMLElement | undefined, at = map.latLngToContainerPoint([x.bid.lat, x.bid.lng]);
            const [w, h] = (x.size[s] ||= [el?.offsetWidth || 0, el?.offsetHeight || 0]);
            if (!w) delete x.size[s];
            return { id: x.bid.omo, x: at.x, y: at.y, w, h, fixed: x.bid.omo === picked };
          });
          return { cards, ...cardLayout(picked ? cards.filter((c) => c.fixed) : cards, { free, keep: picked ? [] : keep, quick, loose: handRef.current && !picked, from: pinSpots.current }) };
        };
        let got = tryAt(quick ? scale : picked || bottom - top >= 230 ? "" : "is-mini");
        while (!quick && got.touching && scale !== "is-tiny") got = tryAt(SCALES[SCALES.indexOf(scale) + 1]);
        // Pushed far from their buildings: the smaller cards need less room, so they stay closer.
        if (!quick && !picked && !got.touching && got.far > (handRef.current || bottom - top < 400 ? 48 : 90) && scale === "") { const was = got, less = tryAt("is-mini"); got = !less.touching && less.far < was.far * 0.75 ? less : tryAt(""); }
        // Still the app's own view, but a building is under the header or the bar (a slow phone, something else moved the map): fit again.
        if (!quick && !picked && allOnRef.current && !handRef.current && !busyRef.current) {
          if (!got.cards.some((c) => c.x < 0 || c.x > size.x || c.y < top - 2 || c.y > bottom + 2)) again = 0;
          else if (again < 4) { again++; window.setTimeout(() => { if (!cancelled && !popRef.current && !handRef.current && !flying) fitRef.current(0); }, 350); }
        }
        if (!quick) laidAt = picked ? -1 : map.getZoom(); // a drag at the same zoom changes nothing
        if (!picked) pinSpots.current = got.move;
        lines.innerHTML = picked ? "" : got.cards.map((c, i) => {
          const [dx, dy] = got.move.get(c.id) || [0, 0];
          if (!c.w || (Math.abs(dx) < c.w / 2 - 3 && Math.abs(dy) < c.h / 2 - 3)) return ""; // the card is on its building
          const at = map.latLngToLayerPoint([rows[i].bid.lat, rows[i].bid.lng]), l = `x1="${at.x}" y1="${at.y}" x2="${Math.round(at.x + dx)}" y2="${Math.round(at.y + dy)}"`;
          return `<g data-omo="${c.id}"><line class="is-edge" ${l}/><line ${l}/><circle cx="${at.x}" cy="${at.y}" r="4.5"/></g>`;
        }).join("");
        rows.forEach((x, i) => {
          const el = x.marker.getElement() as HTMLElement | undefined, c = got.cards[i]; if (!el || !c.w) return;
          const [dx, dy] = got.move.get(c.id) || [0, 0], on = !picked && c.id === barOmoRef.current;
          const fresh = !el.style.margin; // drawn again just now: right in its place, not sliding there
          if (fresh) el.style.transition = "none";
          // A pop-up is open: the others are hidden and keep their place for when it closes.
          if (fresh || !picked || c.id === picked) el.style.margin = `${Math.round(dy - c.h / 2)}px 0 0 ${Math.round(dx - c.w / 2)}px`;
          if (fresh) { void el.offsetWidth; el.style.transition = ""; }
          const look = `${c.id === picked}|${on}`;
          if (look === x.look) return;
          x.look = look;
          el.classList.toggle("is-picked", c.id === picked); el.classList.toggle("is-on", on);
          x.marker.setZIndexOffset(c.id === picked || on ? 6000 : x.z);
        });
      };
      if (!markers.length) return;
      layerRef.current = L.featureGroup(markers).addTo(map);
      const area0 = L.latLngBounds(rows.map((x) => [x.bid.lat, x.bid.lng]));
      pinLayoutRef.current = layout;
      const closePop = () => setPop(null);
      const settle = () => { if (fitting) return; const only = handRef.current && !flying && laidAt === map.getZoom(); flying = false; if (!only || popRef.current) layout(); }, along = () => { if (flying || (handRef.current && pinching)) layout(true); }; // the pins ride along while the map flies
      map.on("moveend resize", settle);
      map.on("move", along);
      // Your own zoom or drag: from now on the cards belong to their buildings only, until the map is fitted again.
      let pinching = false;
      const hand = () => { if (!flying && !fitting) handRef.current = true; };
      // A zoom is yours only right after your finger (or the wheel) was on the map: the app zooms by itself too.
      const touched = () => { touchedAt = Date.now(); }, onMap = map.getContainer(), TOUCH = ["touchstart", "touchmove", "touchend", "mousedown", "wheel", "dblclick", "keydown"] as const;
      TOUCH.forEach((t) => onMap.addEventListener(t, touched, { passive: true, capture: true }));
      const zoomOn = () => { if (Date.now() - touchedAt < 1200) hand(); pinching = true; if (!flying) lines.innerHTML = ""; }, zoomOff = () => { pinching = false; };
      map.on("dragstart", hand); map.on("zoomstart", zoomOn); map.on("zoomend", zoomOff);
      map.on("click", closePop);
      stopPins = () => { map.off("moveend resize", settle); map.off("move", along); map.off("dragstart", hand); map.off("zoomstart", zoomOn); map.off("zoomend", zoomOff); lines.remove(); TOUCH.forEach((t) => onMap.removeEventListener(t, touched, { capture: true })); map.off("click", closePop); };
      // Fit the pins in the map you can actually see: below the header, above the list's bar, left of the buttons.
      // Again a moment later: the screen settles (header, list bar) after the bids open.
      const fit = (seconds = 0) => {
        if (cancelled || !layerRef.current) return;
        // A bid open or the map gliding to one (18 Nov: "sometimes it does not zoom in and out correctly"): a refresh
        // of the pins (a fax checked, a price saved) must not pull the map back out to every pin.
        if (busyRef.current) return;
        map.invalidateSize();
        const area = map.getContainer().getBoundingClientRect();
        const banner = bannerRef.current?.getBoundingClientRect();
        const bar = document.querySelector('[data-hpd-smoke="fc-bids-list"]')?.getBoundingClientRect();
        const top = banner ? Math.max(20, banner.bottom - area.top + 16) : 120;
        const below = bar && bar.top > area.top ? Math.max(48, area.bottom - bar.top + 24) : 124;
        // Pins are 52 px with the due-day tag under them: keep half a pin + the tag clear of the edges.
        // Quarter zoom steps for this fit only: on a sideways phone the strip of map is thin, and a whole step out or in
        // left a few pins outside it.
        const snap = map.options.zoomSnap;
        map.options.zoomSnap = 0.25;
        if (allOnRef.current && bar) {
          // The slim bar, or the list pulled up: the map moves together with it, to where it is going to be.
          const h = barHeight.current ? barHeight.current + 3 : bar.height;
          const t0 = top - 16, b0 = area.bottom - bar.bottom + h + 3, room = area.height - t0 - b0, edge = Math.max(4, Math.min(room < 200 ? 16 : 30, (room - 30) / 2));
          const next = `${Math.round(t0)}|${Math.round(b0)}|${area.width}|${area.height}`;
          if (flying && next === sig) return; // already on its way there
          sig = next;
          map.options.zoomSnap = 0.05;
          const o = { paddingTopLeft: [barHeight.current < 100 ? 40 : 46, t0 + edge] as [number, number], paddingBottomRight: [area.height < 560 ? 70 : barHeight.current < 100 ? 44 : 60, b0 + edge] as [number, number], maxZoom: 14 };
          if (seconds && map.flyToBounds && !matchMedia("(prefers-reduced-motion: reduce)").matches) { fitting = flying = true; handRef.current = false; map.flyToBounds(area0, { ...o, duration: seconds, easeLinearity: 0.5 }); fitting = false; } // the glide before this one ends inside: not your hand
          else { fitting = true; map.stop?.(); map.fitBounds(area0, { ...o, animate: false }); fitting = flying = handRef.current = false; layout(); }
          map.options.zoomSnap = snap;
          return;
        }
        // The real band between the header and the list when it's at least 30 px; else the old caps.
        const thin = area.height - (top + 30) - (below + 14) < 30;
        // Very thin (a sideways phone with the bigger dock, 24 Nov): use the exact strip between the header and the list's
        // bar, half a pin (they sit centred on their point) clear of each.
        const bTop = banner ? banner.bottom - area.top : 100;
        const bBelow = bar && bar.top > area.top ? area.bottom - bar.top : 110;
        const strip = area.height - (bTop + 24) - (bBelow + 24);
        map.fitBounds(area0, thin && strip >= 6
          ? { paddingTopLeft: [40, bTop + 24], paddingBottomRight: [104, bBelow + 24], maxZoom: 14 }
          : thin
          ? { paddingTopLeft: [40, Math.min(top + 30, Math.max(50, area.height - 200))], paddingBottomRight: [104, Math.min(below + 14, Math.max(60, area.height - top - 110))], maxZoom: 14 }
          : { paddingTopLeft: [68, top + 56], paddingBottomRight: [104, below + 14], maxZoom: 14 });
        map.options.zoomSnap = snap;
        layout();
      };
      fitRef.current = fit;
      layout();
      // A price saved or a fax checked draws the pins again, but leaves the map where you moved it.
      const what = `${refit}|${rows.map((x) => x.bid.omo).sort().join()}`;
      if (fitted.current !== what) { if (!busyRef.current) fitted.current = what; fit(); window.setTimeout(fit, 450); }
    });
    return () => { cancelled = true; stopPins(); fitRef.current = () => {}; if (!open) fitted.current = ""; };
  }, [open, bids, map, records, easyOmos, alertKey, shownBids, noBids, refit, rowHelp, floors]); // eslint-disable-line react-hooks/exhaustive-deps
  // The tapped building moves into the part of the map left above the pop-up.
  useEffect(() => {
    if (!pop || !map) return;
    const b = (bids || []).find((x) => x.omo === pop.omos[pop.at]);
    if (!b || !Number.isFinite(b.lat) || !Number.isFinite(b.lng)) return;
    let placed = 0, t = 0;
    const place = () => {
      const card = document.querySelector('[data-hpd-smoke="fc-pop"]');
      const box = card?.getBoundingClientRect();
      const area = map.getContainer().getBoundingClientRect();
      // Again when the pop-up grows (HPD's pages and the photo come in a moment later), not while a page or the photo is open big.
      if (!card || !box || card.matches(".is-tall, .is-look") || Math.abs(box.height - placed) < 8) return;
      placed = box.height;
      const top = bannerRef.current ? bannerRef.current.getBoundingClientRect().bottom - area.top : 90;
      pinLayoutRef.current();
      const above = box.top - area.top;
      const half = ((document.querySelector(".fc-bid-pin.is-picked") as HTMLElement | null)?.offsetHeight || 38) / 2; // the card sits centred on its building
      const y = Math.min(above - half - 8, Math.max(top + half + 8, (top + above) / 2)); // a tall pop-up: the whole pin still above it
      const zoom = map.getZoom();
      try {
        const spot = map.project([b.lat, b.lng], zoom), size = map.getSize();
        map.flyTo(map.unproject([spot.x, spot.y + size.y / 2 - y], zoom), zoom, { duration: 0.5 });
      } catch { /* map not ready */ }
    };
    const soon = () => { window.clearTimeout(t); t = window.setTimeout(place, 120); };
    soon();
    const card = document.querySelector('[data-hpd-smoke="fc-pop"]');
    const grows = card && typeof ResizeObserver !== "undefined" ? new ResizeObserver(soon) : null;
    if (card) grows?.observe(card);
    return () => { window.clearTimeout(t); grows?.disconnect(); };
  }, [popOmo, map]); // eslint-disable-line react-hooks/exhaustive-deps
  // The pop-up or the bid is closed: back to every bid.
  const looking1 = !selected && !arriving && !pop;
  useEffect(() => { if (open && looking1) { fitRef.current(0.6); } }, [looking1]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open && listRoom) fitRef.current(); }, [listRoom]); // eslint-disable-line react-hooks/exhaustive-deps
  // The bid in the bar is the blue pin; one you moved off the screen: the map goes back to all of them.
  useEffect(() => {
    if (!open || pop) return;
    pinLayoutRef.current();
    const r = document.querySelector(".fc-bid-pin.is-on")?.getBoundingClientRect(), box = document.querySelector('[data-hpd-smoke="fc-bids-list"]')?.getBoundingClientRect(), top = bannerRef.current?.getBoundingClientRect().bottom || 0;
    if (r && box && (r.left < 0 || r.right > window.innerWidth || r.top < top - 2 || r.bottom > box.top + 2)) fitRef.current(0.6);
  }, [barOmo]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { layerRef.current?.remove(); map?.getContainer?.()?.classList.remove("is-bids"); }, [map]);

  // HumbleFax emails a confirmation (or a failure) a few minutes after each fax: check Gmail for every
  // bid still waiting, now and every minute, whether or not its sheet is open, so the map and list
  // show sent / confirmed / failed by themselves.
  const recordsRef = useRef(records);
  recordsRef.current = records;
  const [faxCheckNote, setFaxCheckNote] = useState("");
  useEffect(() => {
    if (!pulled) return;
    let stopped = false;
    const checkAll = async () => {
      for (const rec of bidsToCheck(recordsRef.current)) {
        if (stopped) return;
        const result = await checkBidFax(rec.omo, rec.sentAt!, fetch, rec.batch);
        if (result.status === "confirmed" || result.status === "failed") {
          const latest = recordsRef.current[rec.omo];
          if (latest && latest.sentAt === rec.sentAt && latest.status === "sent") {
            await update(withLog({ ...latest, status: result.status, confirmedAt: result.at, faxNote: result.subject, updatedAt: new Date().toISOString() }, result.status === "confirmed" ? "HumbleFax: Successful Transmission" : `HumbleFax: FAX FAILED (${result.subject})`, result.at || new Date().toISOString()));
            // Said once per fax, ever (owner, 10 Nov: "it keeps saying fax confirmed, stop it now"): a record that comes
            // back as "sent" from another phone doesn't announce the same fax again.
            const toldKey = `${rec.omo}|${rec.sentAt}|${result.status}`;
            let told: string[] = [];
            try { told = JSON.parse(localStorage.getItem("hpd-fax-told") || "[]"); } catch { /* private mode */ }
            const already = told.includes(toldKey);
            if (!already) { try { localStorage.setItem("hpd-fax-told", JSON.stringify([...told, toldKey].slice(-200))); } catch { /* private mode */ } }
            if (!already) notify(result.status === "confirmed"
              ? { kind: "fax-ok", go: "bids", omo: rec.omo, title: `Bid fax went through · ${rec.omo}`, text: `${money2(latest.sentPrice || latest.price)} · confirmed by HumbleFax` }
              // Resent by itself when it can (owner, 23 Oct: "it should auto resend and just tell me", no snooze);
              // the red box only when it can't (3 tries used / too close to the deadline).
              : autoResendPlan({ ...latest, status: "failed", confirmedAt: result.at })
                ? { kind: "message", go: "bids", omo: rec.omo, title: `🔁 Bid fax didn't go through · ${rec.omo}`, text: `Sending it again by itself to the next HPD line at ${money2(latest.sentPrice || latest.price)}. I'll tell you when HPD receives it.` }
                : { kind: "fax-bad", go: "bids", omo: rec.omo, title: `Bid fax FAILED · ${rec.omo}`, text: `${result.subject || "HumbleFax"} · it can't be resent by itself any more: open it and send it to a backup line.` });
          }
          setFaxCheckNote("");
        } else if (result.status === "unknown") {
          setFaxCheckNote(result.noReadAccess ? "read" : result.error || "");
          if (result.noReadAccess) return; // same answer for every bid
        } else {
          setFaxCheckNote("");
        }
      }
    };
    void checkAll();
    const timer = window.setInterval(() => void checkAll(), 60000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [pulled, Object.values(records).filter((r) => r.status === "sent").map((r) => r.omo + r.sentAt).join()]); // eslint-disable-line react-hooks/exhaustive-deps

  const help = useMemo(() => (selected ? priceHelp(selected.description, pricing) : null), [selected, pricing]);
  // Since mid-September most lost bids were far above the winner (lock / latch about double): a price that
  // would win fewer than 1 in 4 similar jobs gets a clear warning, and saving it takes a second tap.
  const draftNumber = Number(String(draft).replace(/[^0-9.]/g, ""));
  const selKind = selected ? floorKind(selected.description) : "";
  const selFloor = selKind ? floors[selKind] : undefined;
  // "What should I bid?" by voice (23 Oct): the helper asks, the bid on screen answers with the same numbers it shows.
  const adviceRef = useRef<() => string>(() => "");
  adviceRef.current = () => {
    if (!selected) return "";
    if (!help || help.prices.length < 5) return `There aren't enough recent awards for jobs like ${selected.omo} to recommend a price. Use your own numbers.`;
    const best = bestWithFloor(help, selFloor);
    return `For ${selected.omo}, I'd bid about ${money(best.price)}${best.floored ? ", your minimum," : ""}: that would have won about ${Math.round(best.chance * 100)}% of ${help.prices.length} recent jobs like this.${draftValue > 0 && Math.abs(draftValue - best.price) > 1 ? ` Your price now is ${money(draftValue)}.` : ""} Say "bid ${Math.round(best.price)}" to use it.`;
  };
  // 💲 "Is 3,200 too high?" (owner's pick, 4 Nov): the chance at that price from the same recent awards, and the best price.
  const checkRef = useRef<(price: number) => string>(() => "");
  checkRef.current = (price: number) => {
    if (!selected) return "";
    if (!help || help.prices.length < 5) return `There aren't enough recent awards for jobs like ${selected.omo} to judge ${money(price)}. Use your own numbers.`;
    const best = bestWithFloor(help, selFloor);
    const pct = Math.round(winChance(help, price) * 100);
    const verdict = pct >= 50 ? "Good price" : pct >= 25 ? "It could win" : price > best.price ? "Too high" : "Hard to win";
    return `${verdict}: ${money(price)} on ${selected.omo} would have won about ${pct}% of ${help.prices.length} recent jobs like this. The best price is about ${money(best.price)} (wins about ${Math.round(best.chance * 100)}%)${selFloor ? `, your minimum is ${money(selFloor)}` : ""}.`;
  };
  useEffect(() => {
    const on = (e: Event) => window.dispatchEvent(new CustomEvent("hpd-bid-check-answer", { detail: checkRef.current(Number((e as CustomEvent<number>).detail) || 0) }));
    window.addEventListener("hpd-bid-check", on);
    return () => window.removeEventListener("hpd-bid-check", on);
  }, []);
  useEffect(() => {
    const on = () => window.dispatchEvent(new CustomEvent("hpd-bid-advice-answer", { detail: adviceRef.current() }));
    window.addEventListener("hpd-bid-advice", on);
    return () => window.removeEventListener("hpd-bid-advice", on);
  }, []);
  useEffect(() => { setFloorEdit(null); }, [selected?.omo]);
  useEffect(() => { setArmed((a) => (a === "high" ? "" : a)); }, [draft]); // a new price needs its own second tap
  const highPrice = useMemo(() => {
    if (!help || !(draftNumber > 0) || help.prices.length < 5) return null;
    const chance = Math.round(winChance(help, draftNumber) * 100);
    const best = bestWithFloor(help, selFloor);
    if (chance >= 25 || draftNumber <= best.price) return null;
    return { chance, best: best.price, bestChance: Math.round(winChance(help, best.price) * 100), n: help.prices.length };
  }, [help, draftNumber, selFloor]);
  // More than 15% above the best price (but not as bad as above): a softer note. Since Nov 2025 half of
  // your bids were more than 15% above the best price, and those won far fewer jobs (Stats).
  const abovePrice = useMemo(() => {
    if (highPrice || !help || !(draftNumber > 0) || help.prices.length < 5) return null;
    const best = bestWithFloor(help, selFloor);
    if (draftNumber <= best.price * 1.15) return null;
    return { pct: Math.round((draftNumber / best.price - 1) * 100), chance: Math.round(winChance(help, draftNumber) * 100), best: best.price, bestChance: Math.round(winChance(help, best.price) * 100) };
  }, [help, draftNumber, highPrice, selFloor]);
  const scope = useMemo(() => readScope(selected?.description || ""), [selected]);
  const hpdSummary = useMemo(() => jobSummary(selected?.description || ""), [selected]);
  // 📏 Say the real size (plan 66): what the owner measured replaces HPD's approximate square feet, this job only.
  const [measured, setMeasured] = useState<Record<string, number>>({});
  const [measureText, setMeasureText] = useState<Record<string, string>>({});
  // 📏 Kept with the job (plan): saved 2 s after typing stops, read back when the bid opens again.
  const [measureSaved, setMeasureSaved] = useState<"" | "saving" | "saved" | "phone">("");
  const measureTimer = useRef<number | undefined>(undefined);
  const queueMeasureSave = (omo: string, sizes: Record<string, number>) => {
    window.clearTimeout(measureTimer.current);
    setMeasureSaved("saving");
    measureTimer.current = window.setTimeout(() => { void saveMeasured(HPD_STATUS_WORKER_URL, omo, sizes).then((ok) => setMeasureSaved(ok ? "saved" : "phone")); }, navigator.webdriver ? 400 : 2000);
  };
  const summary = useMemo(() => withMeasured(hpdSummary, measured), [hpdSummary, measured]);
  // 🅰 The bid screen (owner's pick, 30 Dec): HPD's real page, then the chance to win, materials and hours, then the price.
  const [pageSlot, setPageSlot] = useState<HTMLDivElement | null>(null);
  const predictBox = () => {
    if (!selected || sentLocked) return null;
    const p = predictFor(selected);
    const c = quickCost(summary.lines, costs);
    const at = draftValue > 0 ? draftValue : p?.sure ? p.price : 0;
    const chance = p?.sure && help && at ? Math.round(winChance(help, at) * 100) : null;
    const whole = !c.noCost.length && !c.noHours.length && c.hours > 0;
    return (
      <div className="fc-bid-pred" data-hpd-smoke="fc-bid-pred">
        <div className={`fc-pred-ring${chance === null ? " is-unsure" : chance >= 65 ? " is-good" : chance >= 45 ? " is-fair" : " is-low"}`} style={{ "--p": `${chance ?? 0}%` } as React.CSSProperties}><span><b>{chance === null ? "?" : `${chance}%`}</b>{chance === null ? null : <small>to win</small>}</span></div>
        <div className="fc-pred-text">
          {p?.sure ? <b>Best price {money(p.price)}{p.vary ? <em> · not sure, prices vary</em> : null}</b> : <b>Not sure{p ? <em>: {p.n < 5 ? `only ${p.n} like it, ` : "jobs like it went for "}{money(p.low)} to {money(p.high)}</em> : <em>: no jobs like it yet</em>}</b>}
          <span>{[c.material ? `${c.counted.join(" + ")} ${c.store ? "~" : ""}${money(c.material)}${c.store ? " (store price)" : ""}` : "", c.hours && !c.noHours.length ? `${c.hours} hours` : ""].filter(Boolean).join(" · ")}{c.noCost.length || c.noHours.length ? <em>{c.material ? " · " : ""}{[c.noCost.length ? `no cost yet: ${c.noCost.join(", ")}` : "", c.noHours.some((x) => !c.noCost.includes(x)) ? "hours?" : ""].filter(Boolean).join(" · ")}</em> : null}</span>
          {whole && at ? <span className={at - c.material > 0 ? "is-left" : "is-short"}>{at - c.material > 0 ? `At ${money(at)}: ${money(at - c.material)} left · ${money((at - c.material) / c.hours)}/hour` : `${money(c.material - at)} under your materials`}</span> : null}
        </div>
        {p?.sure && draftValue !== p.price ? <button type="button" data-hpd-smoke="fc-pred-use" onClick={() => setDraft(String(p.price))}>Use<br />{money(p.price)}</button> : null}
      </div>
    );
  };
  // 📝 The bid in detail (owner, 1 Dec: "go into more details"): step by step, sizes, materials, watch out, HPD wants, time.
  // The bid told in plain words (the voice) and its few big words (the strip under HPD's page).
  const told = useMemo(() => (selected ? bidSay(selected.description || "", selected, { address: selected.address, borough: selected.borough }) : null), [selected]);
  const detail = useMemo(() => (selected ? bidDetail(selected.description || "", selected, rates) : null), [selected, rates]);
  // Bid calculator: your rates + extras (floors, locations, borough), lines changed for this job, +/- %.
  const [calcOverride, setCalcOverride] = useState<Record<string, number>>({});
  const [calcAdjust, setCalcAdjust] = useState(0);
  // Filled out already (owner, 16 Oct): the bid form is filled in when the invitation opens (no price: the owner
  // types it); saving the price makes the final bid document at once.
  const [draftDoc, setDraftDoc] = useState<{ omo: string; url: string } | null>(null);
  const [autoFill, setAutoFill] = useState(false);
  const [overrideEdit, setOverrideEdit] = useState<{ key: string; value: string } | null>(null);
  // The building's floors and walk-up / elevator (🏢 Building, NYC Open Data) feed the floors-up line (plan item B, 12 Nov).
  const [bldg, setBldg] = useState<{ omo: string; floors: number; kind: string } | null>(null);
  const bldgHere = bldg && selected && bldg.omo === selected.omo ? { floors: bldg.floors, kind: bldg.kind, description: selected.description } : null;
  const calcCtx = useMemo(() => calcContext(summary, scope.tasks, selected?.borough || "", bldgHere), [summary, scope.tasks, selected?.borough, bldgHere?.floors, bldgHere?.kind, bldgHere?.description]); // eslint-disable-line react-hooks/exhaustive-deps
  const calc = useMemo(() => calcPrice(summary, rates, calcCtx, calcOverride, calcAdjust), [summary, rates, calcCtx, calcOverride, calcAdjust]);
  const myCalc = { total: calc.total, complete: calc.complete, missing: calc.missing };
  // The bid form filled in when the invitation opens (company, owner, address, phone, dates, description), with the
  // price left for the owner: no automatic price (owner, 16 Oct).
  useEffect(() => {
    if (!selected?.itbFile || currentRecord(selected, records) || draftDoc?.omo === selected.omo) return;
    let live = true;
    const bid = selected;
    (async () => {
      try {
        const [{ fillBidPackage }, pdf] = await Promise.all([import("../../lib/bid-fill"), fetch(itbPdfUrl(bid.itbFile!)).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`HTTP ${r.status}`))))]);
        const bytes = await fillBidPackage(pdf, bid, 0, undefined, { noPrice: true });
        if (!live) return;
        setDraftDoc((old) => { if (old) URL.revokeObjectURL(old.url); return { omo: bid.omo, url: URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" })) }; });
      } catch { /* not signed in / no PDF: the form is filled when the price is saved */ }
    })();
    return () => { live = false; };
  }, [selected?.omo, records]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setRateEdit({}); setNoBidAsk(false); setCalcOverride({}); setCalcAdjust(0); setOverrideEdit(null); setMeasured({}); setMeasureText({}); }, [selected?.omo]);
  useEffect(() => {
    const omo = selected?.omo;
    setMeasureSaved("");
    if (!omo) return;
    let live = true;
    void loadMeasured(HPD_STATUS_WORKER_URL).then((all) => { const sz = all[omo]; if (!live || !sz) return; setMeasured(sz); setMeasureText(Object.fromEntries(Object.entries(sz).map(([k, n]) => [k, String(n)]))); setMeasureSaved("saved"); });
    return () => { live = false; };
  }, [selected?.omo]);
  // No bid -> the NO BID form is made right away and faxed to HPD with two taps (owner, 20 Oct).
  const [noBidDoc, setNoBidDoc] = useState<{ omo: string; url: string; name: string; bytes: Uint8Array } | null>(null);
  const [noBidBusy, setNoBidBusy] = useState("");
  const makeNoBidForm = async (bid: UpcomingBid) => {
    setNoBidBusy("Making the NO BID form…");
    try {
      const [{ fillBidPackage }, pdf] = await Promise.all([
        import("../../lib/bid-fill"),
        fetch(itbPdfUrl(bid.itbFile)).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`invitation PDF: HTTP ${r.status}`)))),
      ]);
      const bytes = await fillBidPackage(pdf, bid, 0, undefined, { noBid: true });
      const name = `${bid.omo}_NO_BID_${bid.address.replace(/[^A-Z0-9]+/gi, "-")}.pdf`;
      setNoBidDoc((old) => { if (old) window.setTimeout(() => URL.revokeObjectURL(old.url), 60000); return { omo: bid.omo, name, bytes, url: URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" })) }; });
      setNoBidBusy("");
    } catch (err) { setNoBidBusy(`Couldn't make the NO BID form: ${err instanceof Error ? err.message : String(err)}`); }
  };
  const markNoBid = async (reason: string | null) => {
    if (!selected) return;
    const nb: NoBid = { omo: selected.omo, bidDue: selected.bidDue, reason: reason || "", at: new Date().toISOString(), ...(reason === null ? { undone: true } : {}) };
    setNoBids(await saveNoBid(nb, HPD_STATUS_WORKER_URL));
    setNoBidAsk(false);
    setArmed("");
    if (reason !== null) void makeNoBidForm(selected);
  };
  const faxNoBid = async (line: FaxLine = "main") => {
    if (!selected || !noBidDoc || noBidDoc.omo !== selected.omo) return;
    const nb = noBidOf(selected);
    if (!nb) return;
    const key = (line === "main" ? "nobid" : `nobid-${line}`) as typeof armed;
    if (armed !== key) { setArmed(key); return; } // first tap: the button asks to tap again
    setArmed("");
    setNoBidBusy("Sending the NO BID fax…");
    const result = await sendNoBidFax(selected, noBidDoc.bytes, noBidDoc.name, fetch, line);
    if (!result.ok) { setNoBidBusy(`Not sent: ${result.error}`); return; }
    setNoBids(await saveNoBid({ ...nb, faxedAt: result.sentAt, faxTo: result.to, faxStatus: "sent", faxNote: undefined, confirmedAt: undefined }, HPD_STATUS_WORKER_URL));
    setNoBidBusy("");
    // On to the next bid by itself, like after a bid (owner, 29 Oct: "even after no bid, automatically take me to the
    // next job"). The NO BID fax keeps being tracked.
    const doneOmo = selected.omo;
    window.setTimeout(() => {
      const next = nextToBid(doneOmo);
      setListSize("peek");
      setSentNote({ omo: doneOmo, price: 0, next: next?.omo, noBid: true });
      setSelected((cur) => (cur && cur.omo === doneOmo ? null : cur));
      if (next) goToBid(next, undefined, true);
    }, 2200);
  };
  // The open invitation marked No bid but not faxed: its form is made when the sheet opens.
  useEffect(() => {
    if (!selected) return;
    const nb = noBidOf(selected);
    if (nb && nb.faxStatus !== "sent" && nb.faxStatus !== "confirmed" && noBidDoc?.omo !== selected.omo && !noBidBusy) void makeNoBidForm(selected);
  }, [selected?.omo, noBids]); // eslint-disable-line react-hooks/exhaustive-deps
  // HumbleFax's answer for NO BID faxes, every minute (like bids).
  const noBidsRef = useRef(noBids);
  noBidsRef.current = noBids;
  useEffect(() => {
    if (!pulled) return;
    let stopped = false;
    const checkAll = async () => {
      for (const nb of noBidsToCheck(noBidsRef.current)) {
        if (stopped) return;
        const result = await checkBidFax(nb.omo, nb.faxedAt!);
        if (result.status !== "confirmed" && result.status !== "failed") continue;
        const latest = noBidsRef.current[nb.omo];
        if (latest && latest.faxedAt === nb.faxedAt && latest.faxStatus === "sent") {
          setNoBids(await saveNoBid({ ...latest, faxStatus: result.status, faxNote: result.subject, confirmedAt: result.at }, HPD_STATUS_WORKER_URL));
          notify(result.status === "confirmed" ? { kind: "fax-ok", go: "bids", omo: nb.omo, title: `NO BID fax went through · ${nb.omo}` } : { kind: "fax-bad", go: "bids", omo: nb.omo, title: `NO BID fax FAILED · ${nb.omo}`, text: "Open it and send it to a backup line" });
        }
      }
    };
    void checkAll();
    const timer = window.setInterval(() => void checkAll(), 60000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [pulled, noBidsToCheck(noBids).map((n) => n.omo + n.faxedAt).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const easy = useMemo(() => (selected && stats ? easyWin(selected.description, stats.workPrices) : null), [selected, stats]);
  const descriptions = useMemo(() => new Map<string, string>([...marketJobs.map((j) => [j.omo, j.description] as [string, string]), ...(bids || []).map((b) => [b.omo, b.description] as [string, string])]), [marketJobs, bids]);
  const learned = useMemo(() => myPrices(Object.values(records), (omo) => descriptions.get(omo) || records[omo]?.work), [records, descriptions]);
  const mineForThis = useMemo(() => (selected ? (learned.get(workKey(selected.description)) || []).filter((p) => p.omo !== selected.omo) : []), [selected, learned]);
  const draftValue = Number(String(draft).replace(/[^0-9.]/g, ""));

  async function update(next: BidRecord) {
    // The bids on screen are the truth, at once and after the save: a full phone must never forget one already sent (30 Dec).
    recordsRef.current = { ...recordsRef.current, [next.omo]: next };
    setRecords((cur) => ({ ...cur, [next.omo]: next }));
    await saveBidRecord(next, HPD_STATUS_WORKER_URL, fetch, recordsRef.current);
  }

  // An alert about a new invitation opens that bid (21 Oct).
  useEffect(() => {
    if (!open || !focusOmo || !bids || !pulled) return; // your saved prices first (they decide where it opens)
    // A bid past its deadline opens too (owner, 10 Nov: "I want to revise the bid, open it on the map and do it").
    const bid = bids.find((b) => b.omo.toUpperCase() === focusOmo) || pastBids.find((b) => b.omo.toUpperCase() === focusOmo);
    // A bid with a price that isn't through to HPD yet (saved, not sent, or the fax failed) skips the map walk and HPD's
    // description: its card opens straight on the 📠 Send / resend button (owner, 16 Dec: "if a bid has not been sent ...
    // it shouldn't take me back to the bid and start reading the description ... take me to the rebid button right away").
    const rec = bid ? currentRecord(bid, records) : undefined;
    if (bid && rec && rec.price > 0 && ["saved", "failed"].includes(rec.status || "")) {
      window.clearTimeout(arriveTimer.current);
      setArriving(null);
      flyTo(bid);
      openBid(bid, false);
      setSendJump(bid.omo);
    } else if (bid) goToBid(bid);
    onFocused?.();
  }, [open, focusOmo, bids, pastBids, pulled]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sendJump, setSendJump] = useState("");
  useEffect(() => {
    if (!sendJump || selected?.omo !== sendJump) return;
    const t = window.setTimeout(() => {
      const btn = document.querySelector<HTMLElement>('[data-hpd-smoke="fc-bid-resend"]') || document.querySelector<HTMLElement>('[data-hpd-smoke="fc-bid-send"]');
      if (btn) { btn.scrollIntoView({ block: "center", behavior: "smooth" }); btn.classList.add("is-jump"); window.setTimeout(() => btn.classList.remove("is-jump"), 2400); }
      setSendJump("");
    }, 350);
    return () => window.clearTimeout(t);
  }, [sendJump, selected]);

  // The day being worked (owner, 5 Nov: "if today's bids are done, stop; don't take me to tomorrow's bid unless I
  // ask"): the day picked on the list, else the day of the bid open (one of tomorrow's tapped), else today.
  // Nothing at all was due today: the next day with bids is the day.
  function workDay(omo = "") {
    if (dayPick !== "all") return dayPick;
    const b = omo ? (bids || []).find((x) => x.omo === omo) : null;
    if (b) return b.bidDue > dayKeys[0] ? b.bidDue : dayKeys[0];
    const all = bids || [];
    if (all.some((x) => x.bidDue === dayKeys[0])) return dayKeys[0];
    return all.map((x) => x.bidDue).filter((d) => d > dayKeys[0]).sort()[0] || dayKeys[0];
  }
  const leftLater = (day: string) => (bids || []).filter((b) => b.bidDue > day && !noBidOf(b) && !["sent", "confirmed"].includes(currentRecord(b, records)?.status || "")).length;
  function nextToBid(after: string, anyDay = false) {
    const day = workDay(after);
    return [...shownBids]
      .filter((b) => anyDay || b.bidDue === day)
      .filter((b) => b.omo !== after && !noBidOf(b) && !["sent", "confirmed"].includes(currentRecord(b, records)?.status || ""))
      .sort((a, b) => (a.bidDue + minutesOf(a.bidDueTime)).localeCompare(b.bidDue + minutesOf(b.bidDueTime)))[0];
  }
  // "Next ▶" on the bid card (owner, 2 Nov: "when I go through each bid, go to the next bid"): the bids still to price
  // or send, by deadline; the one after this, or back to the first one left.
  // Skipped with Next = last in line (owner, 13 Nov: "when I skip a bid or do next it should go to be the last bid"):
  // the bid you leave goes behind everything else, in the order you left them.
  const [parked, setParked] = useState<string[]>([]);
  const park = (omo: string) => { if (omo) setParked((p) => [...p.filter((o) => o !== omo), omo]); };
  function nextInLine(omo: string) {
    const day = workDay(omo);
    const line = [...shownBids]
      .filter((b) => b.omo === omo || (b.bidDue === day && !noBidOf(b) && !["sent", "confirmed"].includes(currentRecord(b, records)?.status || "")))
      .sort((a, b) => (a.bidDue + minutesOf(a.bidDueTime) + a.omo).localeCompare(b.bidDue + minutesOf(b.bidDueTime) + b.omo));
    const left = line.filter((b) => b.omo !== omo);
    const rank = (b: { omo: string }) => parked.indexOf(b.omo);
    const ordered = [...left.filter((b) => rank(b) < 0), ...left.filter((b) => rank(b) >= 0).sort((a, b) => rank(a) - rank(b))];
    return { next: ordered[0], left: left.length };
  }
  // ⏭ Skip while reading HPD's description (18 Nov): this bid goes to the end of the line and the next one opens.
  // Bidding them in a row: the row's own Skip (skipped bids come back at the end).
  function skipFromDesc() {
    if (!selected) return;
    if (sitting && !sitting.done && sitting.omos[sitting.at] === selected.omo) { nextInSitting(true); return; }
    const { next } = nextInLine(selected.omo);
    park(selected.omo);
    if (next) goToBid(next, undefined, true);
    else { setSelected(null); setListSize("peek"); setRefit((n) => n + 1); }
  }
  const skipDescLabel = (() => {
    if (!selected) return "";
    if (sitting && !sitting.done && sitting.omos[sitting.at] === selected.omo) return "back at the end";
    const { next, left } = nextInLine(selected.omo);
    return next ? `next: ${next.omo} · back at the end (${left} left)` : "none left that day";
  })();
  // "Come back" (button or the helper): the bid just sent, opened again with the map on it.
  function comeBack() {
    const b = sentNote && (bids || []).find((x) => x.omo === sentNote.omo);
    if (!b) return;
    setSentNote(null);
    flyTo(b);
    openBid(b);
  }
  const comeBackRef = useRef(comeBack);
  comeBackRef.current = comeBack;
  // The chat on the map (2 Nov): "bids in Brooklyn" shows only those pins, fitted on the map; "next bid" goes to the
  // next bid to price the usual way (map first, then HPD's page). The answer goes back to the chat.
  const chatDone = useRef(0);
  useEffect(() => {
    if (!open || !bids || !chat || chat.n === chatDone.current) return;
    chatDone.current = chat.n;
    const reply = (t: string, cards?: ChatCard[]) => onChat?.(t, cards);
    const byDue = (a: UpcomingBid, b: UpcomingBid) => (a.bidDue + minutesOf(a.bidDueTime) + a.omo).localeCompare(b.bidDue + minutesOf(b.bidDueTime) + b.omo);
    if (chat.kind === "show") {
      const where = chat.boro ? ` in ${BORO_NAME[chat.boro] || chat.boro}` : "";
      const when = chat.day === "0" ? " due today" : chat.day === "1" ? " due tomorrow" : "";
      const pool = bids.filter((b) => (chat.day === "all" || b.bidDue === dayKeys[Number(chat.day)]) && (!chat.boro || String(b.borough || "").toUpperCase() === chat.boro)).sort(byDue);
      if (!pool.length) { reply(`No open bids${where}${when}.${chat.boro ? " The map shows all of them." : ""}`); return; }
      window.clearTimeout(arriveTimer.current);
      setArriving(null);
      setSelected(null);
      setListSize("peek");
      setDayPick(chat.day === "all" ? "all" : dayKeys[Number(chat.day)]);
      setBoroPick(chat.boro);
      setRefit((n) => n + 1);
      const todo = pool.filter((b) => !noBidOf(b) && !["sent", "confirmed"].includes(currentRecord(b, records)?.status || ""));
      const first = todo[0] || pool[0];
      // A card for each (up to 5): your saved price, else the best price from what wins.
      const cards: ChatCard[] = pool.slice(0, 5).map((b) => {
        const rec = currentRecord(b, records);
        const h = rowHelp.get(b.omo);
        const tag = rec && ["sent", "confirmed"].includes(rec.status || "") ? "✓ sent" : rec?.price ? `${money(rec.price)} saved` : noBidOf(b) ? "🚫 no bid" : h ? `💰 best ~${money(bestWithFloor(h, floors[floorKind(b.description)]).price)}` : undefined;
        return { kind: "bid", id: b.omo, title: `${BORO_NAME[String(b.borough || "").toUpperCase()] || b.borough || "New York"} · ${b.address || b.omo}`, sub: [b.omo, jobSummary(b.description || "").lines.map(lineText)[0], `due ${dueLabel(b)}`].filter(Boolean).join(" · "), tag };
      });
      reply(`${pool.length} bid${pool.length === 1 ? "" : "s"}${where}${when} on the map${todo.length < pool.length ? `, ${todo.length} still to send` : ""}. First due: ${first.address || first.omo}, ${dueLabel(first)}.${todo.length ? ' Say "next bid" to start.' : ""}`, cards);
      return;
    }
    const reply2 = (t: string) => onChat?.(t, []);
    if (chat.day && dayPick !== (dayKeys[Number(chat.day)])) {
      // "Next bid tomorrow": that day's bids on the list, then the first of them.
      setDayPick(dayKeys[Number(chat.day)]);
      const day = dayKeys[Number(chat.day)];
      const first = [...bids].filter((b) => b.bidDue === day && !noBidOf(b) && !["sent", "confirmed"].includes(currentRecord(b, records)?.status || "")).sort(byDue)[0];
      if (!first) { reply(`No bids left to price or send ${chat.day === "1" ? "tomorrow" : "today"}. 👍`); return; }
      goToBid(first, undefined, true);
      reply2(`${chat.day === "1" ? "Tomorrow's" : "Today's"} bids: first ${first.omo}, ${first.address}. Due ${dueLabel(first)}.`);
      return;
    }
    const { next, left } = nextInLine(selected?.omo || "");
    if (!next) {
      const day = workDay(selected?.omo || "");
      const later = leftLater(day);
      reply(`${day === dayKeys[0] ? "That's all of today's bids" : "That's all the bids for that day"}${boroPick ? ` in ${BORO_NAME[boroPick] || boroPick}` : ""}. 👍${later ? ` ${later} more are due later: say "tomorrow's bids" when you want them.` : ""} Time for your jobs?`);
      return;
    }
    park(selected?.omo || "");
    goToBid(next, undefined, true);
    // The bid opens by itself: no card for it.
    const what = jobSummary(next.description || "").lines.map(lineText)[0];
    const more = Math.max(0, left - 1);
    reply2(`${next.omo} in ${BORO_NAME[String(next.borough || "").toUpperCase()] || next.borough || "New York"}, ${next.address}${what ? `: ${what}` : ""}. Due ${dueLabel(next)}. ${more ? `${more} more after this one.` : "That's the last one."} Say "bid" and a price when you're ready.`);
  }, [open, bids, chat]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const on = () => comeBackRef.current();
    window.addEventListener("hpd-bid-come-back", on);
    return () => window.removeEventListener("hpd-bid-come-back", on);
  }, []);

  // 🔮 30 Dec (owner: "I need a prediction for all bids"): the best price and its chance; "sure" is false with too few past jobs.
  const predictFor = (b: UpcomingBid) => {
    const h = rowHelp.get(b.omo);
    if (!h) return null;
    const best = bestWithFloor(h, floors[floorKind(b.description)]);
    return { price: best.price, chance: Math.round(best.chance * 100), // Prices far apart and a best price that would mostly lose (ER13232: $408 to $1,680, 27%) is no prediction.
      sure: h.prices.length >= 5 && !(h.confidence === "low" && best.chance < 0.4), vary: h.confidence === "low", low: h.low, high: h.high, n: h.prices.length };
  };
  // How a bid stands and its price, the same on its pin and in the panel.
  const faceOf = (b: UpcomingBid) => {
    const rec = currentRecord(b, records), tone = badge(rec)?.tone, p = predictFor(b), h = rowHelp.get(b.omo);
    const sent = tone === "sent", pendingFax = tone === "pending", faxFailed = tone === "failed", noBidPin = !sent && !pendingFax && !!noBidOf(b);
    const mine = rec ? (rec.status !== "saved" ? rec.sentPrice || rec.price : rec.price) : 0;
    return { rec, sent, pendingFax, faxFailed, noBidPin, todo: !sent && !pendingFax && !faxFailed && !noBidPin,
      price: rec ? money2(mine).replace(/\.00$/, "") : p?.sure ? money(p.price) : "Not sure", dollars: rec ? mine : p?.sure ? p.price : 0,
      chance: p?.sure ? (rec && h ? Math.round(winChance(h, mine) * 100) : p.chance) : null };
  };
  // The pop-up's price: yours when saved, else the app's best; the chance, materials and what's left.
  const popPrice = (b: UpcomingBid, mine: number) => {
    const p = predictFor(b), h = rowHelp.get(b.omo);
    const c = quickCost(jobSummary(b.description || "").lines, costs);
    const at = mine || (p?.sure ? p.price : 0);
    const chance = p?.sure && h && at ? Math.round(winChance(h, at) * 100) : null;
    const cost = [c.material ? `${c.counted.join(" + ")} ${c.store ? "~" : ""}${money(c.material)}` : "", c.hours && !c.noHours.length ? `${c.hours} hours` : ""].filter(Boolean).join(" · ");
    const whole = !c.noCost.length && !c.noHours.length && c.hours > 0;
    return (
      <div className="fc-pop-price" data-hpd-smoke="fc-pop-price">
        <div className={`fc-pred-ring${chance === null ? " is-unsure" : chance >= 65 ? " is-good" : chance >= 45 ? " is-fair" : " is-low"}`} style={{ "--p": `${chance ?? 0}%` } as React.CSSProperties}><span><b>{chance === null ? "?" : `${chance}%`}</b>{chance === null ? null : <small>to win</small>}</span></div>
        <div>
          <b>{at ? money2(at).replace(/\.00$/, "") : "Not sure"}<small>{mine ? " saved, not sent" : at ? (p?.vary ? " best price, not sure" : " best price") : p ? ` ${money(p.low)} to ${money(p.high)} before` : " no jobs like it yet"}</small></b>
          <span>{cost}{c.noCost.length ? <em>{cost ? " · " : ""}no cost yet: {(c.noCost.length > 2 ? c.noCost.slice(0, 1) : c.noCost).map((x) => x.replace(/ \(size not given\)/, "")).join(", ")}{c.noCost.length > 2 ? ` + ${c.noCost.length - 1} more` : ""}</em> : null}</span>
          {whole && at ? <span className={at > c.material ? "is-left" : "is-short"}>{at > c.material ? `${money(at - c.material)} left for you · ${money((at - c.material) / c.hours)} an hour` : `${money(c.material - at)} under your materials`}</span> : null}
        </div>
      </div>
    );
  };
  // 📊 A bid in the list as a bar (owner's pick, 30 Dec): its length is the chance to win; sent bids are full green, blue while it goes.
  const barLook = (b: UpcomingBid) => {
    const rec = currentRecord(b, records);
    const st = rec?.sentAt ? faxState(rec) : "";
    if (st === "failed") return { tone: "bad", fill: 100, price: money2(rec!.sentPrice || rec!.price), word: "❌ Fax failed" };
    if (rec && st && st !== "saved") return { tone: st === "confirmed" ? "sent" : "sending", fill: 100, price: money2(rec.sentPrice || rec.price), word: st === "confirmed" ? "✓ Sent" : "✈ Going to HPD" };
    if (noBidOf(b)) return { tone: "none", fill: 0, price: "No bid", word: "" };
    const p = predictFor(b);
    if (!p?.sure) return { tone: "none", fill: 0, price: rec ? money2(rec.price) : "You pick", word: "not sure" };
    return { tone: p.chance >= 65 ? "good" : "fair", fill: p.chance, price: rec ? money2(rec.price) : money(p.price), word: rec ? "saved, not sent" : `${p.chance}% to win` };
  };
  // The server's copy is read as the bid opens (30 Dec): saving a price replaces that copy, so a send from another phone has
  // to be known before the save, not after. Already sent = the bid shows as sent and locked.
  const sentCheck = useRef<{ omo: string; found: Promise<BidRecord | null> } | null>(null);
  const showSent = (had: BidRecord) => {
    recordsRef.current = { ...recordsRef.current, [had.omo]: had };
    setRecords((cur) => ({ ...cur, [had.omo]: had }));
  };
  function openBid(bid: UpcomingBid, page = false) {
    const mine = currentRecord(bid, recordsRef.current);
    sentCheck.current = mine && mine.status !== "saved" ? null : { omo: bid.omo, found: sentAlready(bid, HPD_STATUS_WORKER_URL) };
    void sentCheck.current?.found.then((had) => { const now = currentRecord(bid, recordsRef.current); if (had && (!now || now.status === "saved")) showSent(had); });
    setShowDesc((n) => (page ? n + 1 : 0)); // 0: the bid card, no page on top
    setFullText(false);
    setShowSimilar(false);
    setNote("");
    setBusy("");
    setSelected(bid);
    const yourLast = (learned.get(workKey(bid.description)) || []).find((p) => p.omo !== bid.omo);
    const cur = currentRecord(bid, records);
    const before = earlierRounds(bid, records)[0];
    setDraft(cur ? String(cur.price) : before ? String(before.price) : yourLast ? String(yourLast.price) : "");
    setRevising(false);
    setArmed("");
    setReason(currentRecord(bid, records)?.reason || records[bid.omo]?.reason || "");
  }
  openBidRef.current = openBid;

  // Bid by voice: the helper's "bid 500" fills the open bid's price, then the Save button is tapped for you (so a
  // price far above what wins still asks for its second tap).
  const [voiceSave, setVoiceSave] = useState(0);
  useEffect(() => {
    const on = (e: Event) => { const price = Number((e as CustomEvent<number>).detail); if (!(price > 0)) return; setDraft(String(price)); setVoiceSave(price); };
    window.addEventListener("hpd-bid-price", on);
    return () => window.removeEventListener("hpd-bid-price", on);
  }, []);
  // "Bid the usual" (3 Nov, "remember my habits"): the middle of your last 3 prices on this kind of work (sent ones
  // first), filled and saved like "bid 500"; with none yet, it says the app's best price instead of guessing.
  // 🧪 Your rates for a lead scope sheet, per job (kept on this phone).
  const [leadRates, setLeadRates] = useState<Record<string, LeadRates>>({});
  useEffect(() => { if (selected?.lead && !leadRates[selected.omo]) setLeadRates((all) => ({ ...all, [selected.omo]: startingLeadRates(selected.lead!, loadLeadRates(selected.omo)) })); }, [selected?.omo]); // eslint-disable-line react-hooks/exhaustive-deps
  const usualRef = useRef<(say: (t: string) => void) => void>(() => {});
  usualRef.current = (say) => {
    if (!selected) { say("Open the bid first."); return; }
    const mine = (learned.get(workKey(selected.description)) || []).filter((p) => p.omo !== selected.omo);
    const pick = (mine.some((p) => p.sent) ? mine.filter((p) => p.sent) : mine).slice(0, 3);
    const label = workLabel(selected.description);
    if (!pick.length) {
      const best = help ? bestWithFloor(help, floors[floorKind(selected.description)]).price : 0;
      say(`You haven't bid on ${label} before, so there's no usual yet.${best ? ` The app's best price is ${money(best)}: say "bid ${Math.round(best)}" to use it.` : ""}`);
      return;
    }
    const sorted = pick.map((p) => p.price).sort((a, b) => a - b);
    const usual = sorted[Math.floor(sorted.length / 2)];
    setDraft(String(usual));
    setVoiceSave(usual);
    say(`Your usual for ${label}: ${money(usual)} (your last ${pick.length === 1 ? "bid" : `${pick.length} bids`}: ${pick.map((p) => `${money(p.price)} on ${p.omo}`).join(", ")}). Saving it on ${selected.omo}; tap Send twice when you're ready.`);
  };
  useEffect(() => {
    const on = (e: Event) => { const say = (e as CustomEvent<(t: string) => void>).detail; if (typeof say === "function") usualRef.current(say); };
    window.addEventListener("hpd-bid-usual", on);
    return () => window.removeEventListener("hpd-bid-usual", on);
  }, []);
  useEffect(() => {
    if (!voiceSave || draftValue !== voiceSave) return;
    setVoiceSave(0);
    window.setTimeout(() => (document.querySelector('[data-hpd-smoke="fc-bid-save"]') as HTMLButtonElement | null)?.click(), 50);
    // A price far above what wins waits for your second tap: that button comes up above the helper's answer (5 Nov:
    // the answer box covered "Tap again to save").
    window.setTimeout(() => {
      const btn = document.querySelector('[data-hpd-smoke="fc-bid-save"]') as HTMLElement | null;
      const agent = document.querySelector('[data-hpd-smoke="fc-agent"]') as HTMLElement | null;
      if (!btn || !agent) return;
      let box: HTMLElement | null = btn.parentElement;
      while (box && !(box.scrollHeight > box.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
      const over = btn.getBoundingClientRect().bottom - (agent.getBoundingClientRect().top - 12);
      if (box && over > 0) { box.style.paddingBottom = `${Math.ceil(agent.getBoundingClientRect().height + 24)}px`; box.scrollBy({ top: over }); }
    }, 700);
  }, [voiceSave, draftValue]);

  async function savePrice() {
    if (!selected || !(draftValue > 0)) return;
    if (sentCheck.current?.omo === selected.omo && currentRecord(selected, recordsRef.current)?.status !== "sent") {
      const had = await sentCheck.current.found;
      if (had) { sentCheck.current = null; showSent(had); setDraft(String(had.sentPrice || had.price)); setBusy(`Not sent: it already went to HPD at ${money2(had.sentPrice || had.price)}. Nothing was sent twice.`); return; }
      sentCheck.current = null;
    }
    const now = new Date().toISOString();
    const stored = records[selected.omo];
    const previous = currentRecord(selected, records);
    // Invited again: the earlier round is kept, this round starts as "saved".
    const newRound = stored && !previous ? {
      attempts: 0, rounds: [...(stored.rounds || []), { bidDue: stored.bidDue, price: stored.sentPrice || stored.price, sentAt: stored.sentAt, status: stored.status }],
      log: [...(stored.log || []), { at: now, what: `Invited again (due ${selected.bidDue}); before you sent ${money2(stored.sentPrice || stored.price)} for ${stored.bidDue}` }],
    } : null;
    const why = reason.trim().slice(0, 200) || undefined;
    const base = {
      ...(previous || newRound || { attempts: 0 }), omo: selected.omo, address: selected.address, borough: selected.borough,
      bidDue: selected.bidDue, bidDueTime: selected.bidDueTime, price: draftValue, savedAt: now,
      status: previous && previous.status !== "saved" ? previous.status : "saved", updatedAt: now,
      reason: why, work: String(selected.description || "").slice(0, 1200) || previous?.work,
    } as BidRecord;
    const what = previous && previous.price === draftValue ? `Reason saved: "${why || ""}"` : `Price saved ${money2(draftValue)}${why ? ` ("${why}")` : ""}`;
    await update(withLog(base, what, now));
    setAutoFill(true); // the bid document is made right away (no separate Fill tap)
    setSavedFlash(Date.now());
    window.setTimeout(() => setSavedFlash(0), 6000);
    if (filled && filled.price !== draftValue) setFilled(null);
  }

  // 🧪 A lead bid with every scope rate in: HPD's scope sheet, filled, after the invitation pages.
  async function withScope(bid: UpcomingBid, bytes: Uint8Array) {
    if (!bid.lead || !bid.scopeFile) return bytes;
    const rates = leadRates[bid.omo] || loadLeadRates(bid.omo);
    if (!priceScope(bid.lead, rates).complete) return bytes;
    const scopePdf = await fetch(itbPdfUrl(bid.scopeFile)).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`scope sheet: HTTP ${r.status}`))));
    return appendScope(bytes, await fillLeadScope(scopePdf, bid.lead, rates));
  }

  // The pages for a bid's package: yours on this phone, plus the one kept for the job in the private files (ER09991's
  // Work Description Form), fetched fresh so a full phone can't drop it (owner, 10 Nov: "you did not attach it").
  async function extraPagesFor(omo: string): Promise<ExtraPage[]> {
    const mine = loadExtraPages(omo);
    const shown = selected?.omo === omo ? extraPages : [];
    const all = [...mine, ...shown.filter((x) => !mine.some((m) => m.name === x.name))];
    if (all.some((x) => /Work Description Form/i.test(x.name))) return all;
    try {
      const r = await fetch(`/api/private/extra/${encodeURIComponent(omo)}.pdf`, { credentials: "same-origin" });
      if (!r.ok || !/pdf/i.test(r.headers.get("content-type") || "")) return all;
      const buf = new Uint8Array(await r.arrayBuffer());
      let bin = "";
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return [...all, { name: `${omo} Work Description Form.pdf`, type: "application/pdf", data: btoa(bin), at: new Date().toISOString() }];
    } catch { return all; }
  }
  async function buildPackageFor(bid: UpcomingBid, price: number) {
    const [{ fillBidPackage }, pdf] = await Promise.all([
      import("../../lib/bid-fill"),
      fetch(itbPdfUrl(bid.itbFile)).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`invitation PDF: HTTP ${r.status}`)))),
    ]);
    // 📎 + the pages you added to this bid (a Work Description Form, a photo), at the end.
    const bytes = await appendExtraPages(await withScope(bid, await fillBidPackage(pdf, bid, price)), await extraPagesFor(bid.omo));
    return { bytes, name: `${bid.omo}_BID_${Math.round(price)}_${bid.address.replace(/[^A-Z0-9]+/gi, "-")}.pdf` };
  }

  // One fax for several bids (owner, 31 Oct "do 4"): the checklist's saved, unsent bids (not revisions: those go alone)
  // in a single fax to HPD's main line, one cover listing every OMO, each bid's own package after it. Two taps, like
  // every fax; each bid is then tracked on its own (HumbleFax's answer for the fax counts for all of them; a failure is
  // resent bid by bid by the usual auto-resend).
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchSkip, setBatchSkip] = useState<string[]>([]);
  const [batchArmed, setBatchArmed] = useState(false);
  const [batchBusy, setBatchBusy] = useState("");
  const [batchDone, setBatchDone] = useState<{ omos: string[]; to: string } | null>(null);
  async function sendBatch(rows: { omo: string }[]) {
    if (rows.length < 2 || batchBusy) return;
    if (!batchArmed) { setBatchArmed(true); return; }
    setBatchArmed(false);
    // 🧪 A lead bid goes only with HPD's price list (scope sheet) filled (owner, 10 Nov, ER09991: "the work description page
    // is missing"): one with rates still blank stops the fax and says which.
    const notPriced = rows.map((r) => (bids || []).find((b) => b.omo === r.omo)).filter((b): b is UpcomingBid => Boolean(b?.lead && b.scopeFile))
      .filter((b) => !priceScope(b.lead!, leadRates[b.omo] || loadLeadRates(b.omo)).complete).map((b) => b.omo);
    if (notPriced.length) { setBatchBusy(`Not sent: ${notPriced.join(", ")} still need${notPriced.length === 1 ? "s" : ""} every rate on HPD's price list (the lead scope page). Open ${notPriced.length === 1 ? "it" : "them"}, put the rates, then send.`); return; }
    try {
      const items: { bid: UpcomingBid; rec: BidRecord; bytes: Uint8Array; name: string }[] = [];
      for (const [i, r] of rows.entries()) {
        const bid = (bids || []).find((b) => b.omo === r.omo);
        const rec = recordsRef.current[r.omo];
        if (!bid || !rec || !(rec.price > 0) || rec.status !== "saved") continue;
        const had = await sentAlready(bid, HPD_STATUS_WORKER_URL); // never twice (30 Dec)
        if (had) { recordsRef.current = { ...recordsRef.current, [r.omo]: had }; setRecords((cur) => ({ ...cur, [r.omo]: had })); continue; }
        setBatchBusy(`Filling bid ${i + 1} of ${rows.length} (${r.omo})…`);
        items.push({ bid, rec, ...(await buildPackageFor(bid, rec.price)) });
      }
      if (items.length < 2) { setBatchBusy("Not sent: fewer than 2 bids are still ready. Send it on its own."); return; }
      setBatchBusy(`Sending 1 fax with ${items.length} bids…`);
      const result = await sendBatchBidFax(items.map((i) => ({ omo: i.bid.omo, address: i.bid.address, borough: i.bid.borough, price: i.rec.price, pdf: i.bytes, fileName: i.name })), fetch, "main");
      const batch = items.map((i) => i.bid.omo);
      const label = FAX_LINES[0].label;
      if (!result.ok) {
        for (const i of items) await update(withLog({ ...(recordsRef.current[i.bid.omo] || i.rec), updatedAt: new Date().toISOString() }, `One fax with ${batch.length} bids NOT sent to ${label}: ${result.error}`));
        setBatchBusy(`Not sent: ${result.error}`);
        return;
      }
      for (const i of items) {
        const record = recordsRef.current[i.bid.omo] || i.rec;
        const others = batch.filter((o) => o !== i.bid.omo).join(", ");
        await update(withLog({ ...record, status: "sent", sentAt: result.sentAt, sentPrice: record.price, priorPrice: undefined, faxTo: result.to, messageId: result.messageId, confirmedAt: undefined, faxNote: undefined, batch, filledAt: result.sentAt, filledPrice: record.price, attempts: (record.attempts || 0) + 1, updatedAt: new Date().toISOString() },
          `Fax sent to HPD ${label} at ${money2(record.price)}, in one fax with ${others}`, result.sentAt));
      }
      setBatchBusy("");
      setBatchOpen(false);
      setBatchSkip([]);
      setBatchDone({ omos: batch, to: label });
    } catch (err) {
      setBatchBusy(`Not sent: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // A failed fax is sent again (owner, 19 Oct: "this should be auto resend and confirm"): the same bid at the price
  // already sent, to the next HPD fax line. By itself when the app is open (once per failure, up to 3, only before it's
  // due), or with one tap on "Resend now". HumbleFax's answer is then checked every minute as usual.
  const resending = useRef(new Set<string>());
  const [autoNote, setAutoNote] = useState("");
  async function resendFailed(rec: BidRecord, line: FaxLine, auto: boolean) {
    const bid = (bids || []).find((b) => b.omo === rec.omo);
    if (!bid || resending.current.has(rec.omo)) return;
    resending.current.add(rec.omo);
    const label = FAX_LINES.find((l) => l.id === line)!.label;
    const price = rec.sentPrice || rec.price;
    let base = rec;
    try {
      setAutoNote(`🔁 ${rec.omo}: fax failed, sending it again${auto ? " automatically" : ""} to ${label}…`);
      if (auto) {
        base = withLog({ ...rec, autoResendFor: rec.confirmedAt, autoResends: (rec.autoResends || 0) + 1, updatedAt: new Date().toISOString() }, `Fax failed: sending it again automatically to ${label}`);
        await update(base);
      }
      const pkg = await buildPackageFor(bid, price);
      const result = await sendBidFax(bid, price, pkg.bytes, pkg.name, fetch, undefined, line);
      if (!result.ok) {
        await update(withLog({ ...base, updatedAt: new Date().toISOString() }, `${auto ? "Automatic resend" : "Resend"} NOT sent to ${label}: ${result.error}`));
        setAutoNote(`❌ ${rec.omo}: couldn't send it again (${result.error}). Open the bid and send it.`);
        if (auto) notify({ kind: "fax-bad", go: "bids", omo: rec.omo, title: `Bid fax FAILED · ${rec.omo}`, text: `The automatic resend didn't go out (${result.error}): open it and send it.` });
        return;
      }
      await update(withLog({ ...base, status: "sent", sentAt: result.sentAt, sentPrice: price, faxTo: result.to, messageId: result.messageId, confirmedAt: undefined, faxNote: undefined, batch: undefined, attempts: (base.attempts || 0) + 1, updatedAt: new Date().toISOString() },
        `Fax sent again${auto ? " automatically" : ""} to HPD ${label} at ${money2(price)} (after a failed fax)`, result.sentAt));
      setAutoNote(`🔁 ${rec.omo}: the fax failed, so it was sent again${auto ? " automatically" : ""} to ${label}. Waiting for HumbleFax to confirm.`);
    } catch (err) {
      setAutoNote(`❌ ${rec.omo}: couldn't send it again (${err instanceof Error ? err.message : String(err)}).`);
    } finally {
      resending.current.delete(rec.omo);
    }
  }
  // One tap from the list (owner, 13 Nov: "when a bid has not been sent I want a button to resend, we do not need to open the
  // bid again, it's already filled out"): a saved price goes out as it is, to the main HPD line; a failed one to the next line.
  const [rowArm, setRowArm] = useState("");
  async function sendFromList(omo: string) {
    const rec = records[omo];
    const bid = (bids || []).find((b) => b.omo === omo);
    if (!rec || !bid || !(rec.price > 0)) return;
    if (rowArm !== omo) { setRowArm(omo); window.setTimeout(() => setRowArm((a) => (a === omo ? "" : a)), 6000); return; }
    setRowArm("");
    if (rec.status === "failed") { void resendFailed(rec, nextLine(rec), false); return; }
    if (rec.status !== "saved" || resending.current.has(omo)) return;
    resending.current.add(omo);
    try {
      setAutoNote(`📤 ${omo}: sending the saved price ${money2(rec.price)}…`);
      const had = await sentAlready(bid, HPD_STATUS_WORKER_URL); // never twice (30 Dec)
      if (had) { recordsRef.current = { ...recordsRef.current, [omo]: had }; setRecords((cur) => ({ ...cur, [omo]: had })); setAutoNote(`✓ ${omo}: already sent to HPD at ${money2(had.sentPrice || had.price)}. Nothing was sent twice.`); return; }
      const pkg = await buildPackageFor(bid, rec.price);
      const result = await sendBidFax(bid, rec.price, pkg.bytes, pkg.name, fetch, undefined, "main");
      if (!result.ok) {
        await update(withLog({ ...rec, updatedAt: new Date().toISOString() }, `Fax NOT sent to main line: ${result.error}`));
        setAutoNote(`❌ ${omo}: not sent (${result.error}). Open the bid and send it.`);
        return;
      }
      await update(withLog({ ...rec, status: "sent", sentAt: result.sentAt, sentPrice: rec.price, faxTo: result.to, messageId: result.messageId, confirmedAt: undefined, faxNote: undefined, attempts: (rec.attempts || 0) + 1, updatedAt: result.sentAt }, `Fax sent to HPD main line at ${money2(rec.price)} (one tap from the list)`, result.sentAt));
      setAutoNote(`📤 ${omo}: sent at ${money2(rec.price)}. Waiting for HumbleFax to confirm.`);
    } catch (err) {
      setAutoNote(`❌ ${omo}: not sent (${err instanceof Error ? err.message : String(err)}).`);
    } finally {
      resending.current.delete(omo);
    }
  }
  const nextLine = (rec: BidRecord): FaxLine => FAX_LINES[(FAX_LINES.findIndex((l) => l.id === lineOf(rec.faxTo)) + 1) % FAX_LINES.length].id;
  useEffect(() => {
    if (!pulled || !bids) return;
    for (const rec of Object.values(records)) {
      const plan = autoResendPlan(rec);
      if (plan && bids.some((b) => b.omo === rec.omo)) void resendFailed(rec, plan.line, true);
    }
  }, [pulled, bids, Object.values(records).filter((r) => r.status === "failed").map((r) => `${r.omo}${r.confirmedAt}${r.autoResendFor || ""}`).join()]); // eslint-disable-line react-hooks/exhaustive-deps

  async function buildPackage(price: number) {
    if (!selected) return null;
    const [{ fillBidPackage }, pdf] = await Promise.all([
      import("../../lib/bid-fill"),
      fetch(itbPdfUrl(selected.itbFile)).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`invitation PDF: HTTP ${r.status}`)))),
    ]);
    const previous = revisedFrom(records[selected.omo]);
    const rec = records[selected.omo];
    const bytes = await withScope(selected, await fillBidPackage(pdf, selected, price, previous ? { previousPrice: previous, count: (rec?.revisions?.length || 0) + 1, date: NY_DAY.format(new Date()) } : undefined));
    const name = `${selected.omo}_${previous ? "REVISED_" : ""}BID_${Math.round(price)}_${selected.address.replace(/[^A-Z0-9]+/gi, "-")}.pdf`;
    const file = new File([bytes as BlobPart], name, { type: "application/pdf" });
    const old = filled;
    const ready = { omo: selected.omo, price, previous, url: URL.createObjectURL(file), name, file, bytes };
    setFilled(ready);
    // The previous copy stays openable a little longer (it may be open in a tab right now).
    if (old) window.setTimeout(() => URL.revokeObjectURL(old.url), 60000);
    return ready;
  }

  async function review() {
    if (!record) return;
    if (busy === "Filling the bid package…") return; // already being made (saving the price starts it)
    if (leadNotReady) return; // 🧪 a lead bid: HPD's price list needs every rate first (both papers go together)
    setBusy("Filling the bid package…");
    try {
      await buildPackage(record.price);
      const filledNow = new Date().toISOString();
      await update(withLog({ ...record, filledAt: filledNow, filledPrice: record.price, updatedAt: filledNow }, `Package filled at ${money2(record.price)}${revisedFrom(record) ? ` (revised from ${money2(revisedFrom(record)!)})` : ""}`));
      setBusy("");
    } catch (err) { setBusy(`Couldn't fill it: ${err instanceof Error ? err.message : String(err)}`); }
  }

  useEffect(() => {
    if (!autoFill || !record || !(record.price > 0) || record.status !== "saved") return;
    if (filled && filled.price === record.price) { setAutoFill(false); return; }
    setAutoFill(false);
    if (leadNotReady) return;
    void review();
  }, [autoFill, record]); // eslint-disable-line react-hooks/exhaustive-deps

  async function send(line: FaxLine = "main") {
    if (!selected || !record || !filled || filled.price !== record.price) return;
    const again = record.status !== "saved";
    const previous = revisedFrom(record);
    if (previous && filled.previous !== previous) return;
    const armKey = line === "main" ? "send" : `send-${line}`;
    if (armed !== armKey) { setArmed(armKey as typeof armed); return; } // first tap: the button asks to tap again
    setArmed("");
    void again;
    setBusy("Sending the fax…");
    const lineLabel = FAX_LINES.find((l) => l.id === line)!.label;
    // Never twice (30 Dec): a first send checks the server first. Already sent = locked here too, nothing is faxed.
    if (!again) {
      const had = await sentAlready(selected, HPD_STATUS_WORKER_URL);
      if (had) {
        recordsRef.current = { ...recordsRef.current, [had.omo]: had };
        setRecords((cur) => ({ ...cur, [had.omo]: had }));
        setDraft(String(had.sentPrice || had.price));
        setBusy(`Not sent: it already went to HPD at ${money2(had.sentPrice || had.price)}. Nothing was sent twice.`);
        return;
      }
    }
    const result = await sendBidFax(selected, record.price, filled.bytes, filled.name, fetch, previous, line);
    if (!result.ok) {
      setBusy(`Not sent: ${result.error}`);
      await update(withLog({ ...record, updatedAt: new Date().toISOString() }, `Fax NOT sent to ${lineLabel}: ${result.error}`));
      return;
    }
    const revisions = previous ? [...(record.revisions || []), { price: previous, sentAt: record.sentAt }] : record.revisions;
    const attempts = (record.attempts || 0) + 1;
    await update(withLog({ ...record, status: "sent", sentAt: result.sentAt, sentPrice: record.price, priorPrice: undefined, revisions, faxTo: result.to, messageId: result.messageId, confirmedAt: undefined, faxNote: undefined, batch: undefined, attempts, updatedAt: new Date().toISOString() },
      previous ? `Revised fax sent to HPD ${lineLabel}: ${money2(previous)} → ${money2(record.price)}` : `Fax sent to HPD ${lineLabel} at ${money2(record.price)}${attempts > 1 ? ` (send ${attempts})` : ""}`, result.sentAt));
    setRevising(false);
    setBusy("");
    // A moment to see "Sent", then back to the map (the fax keeps being tracked; tap the bid to see it).
    const sentOmo = selected.omo;
    const price = record.price;
    // Then on to the next bid by itself (owner, 23 Oct: "I sent a bid, it should auto zoom me to the next bid; I might
    // want to come back to it"): due soonest, not sent, not a no-bid. None left: back to the bids map.
    window.setTimeout(() => {
      const next = nextToBid(sentOmo);
      setListSize("peek");
      setSentNote({ omo: sentOmo, price, next: next?.omo });
      setSelected((cur) => (cur && cur.omo === sentOmo ? null : cur));
      // Bidding them in a row: on to the next one of the row by itself (zoom out, the next building, its description).
      if (sitting && !sitting.done && sitting.omos[sitting.at] === sentOmo) { nextInSitting(false); return; }
      if (next) goToBid(next, undefined, true);
    }, 2200);
  }

  async function markConfirmed() {
    if (!record) return;
    if (armed !== "confirmed") { setArmed("confirmed"); return; }
    setArmed("");
    const now = new Date().toISOString();
    await update(withLog({ ...record, status: "confirmed", confirmedAt: now, faxNote: "Confirmed by you from HumbleFax's email", updatedAt: now }, "Confirmed by you from HumbleFax's email", now));
    setNote("");
  }

  // You faxed / emailed this bid yourself (Gmail to HumbleFax, or another fax): record it as sent at the saved price.
  async function markSentElsewhere() {
    if (!record) return;
    if (armed !== "self") { setArmed("self"); return; }
    setArmed("");
    const now = new Date().toISOString();
    await update(withLog({ ...record, status: "sent", sentAt: now, sentPrice: record.price, priorPrice: undefined, faxTo: "sent by you", attempts: (record.attempts || 0) + 1, updatedAt: now },
      `Sent by you outside the app (Gmail / fax) at ${money2(record.price)}`, now));
    setBusy("");
  }

  async function startSession() {
    const s2 = { active: true, startedAt: new Date().toISOString(), day: NY_DAY.format(new Date()) };
    setSession(s2);
    await saveSession(s2, HPD_STATUS_WORKER_URL);
  }
  async function endSession() {
    if (!session) return;
    const s2 = { ...session, active: false, endedAt: new Date().toISOString() };
    setSession(s2);
    await saveSession(s2, HPD_STATUS_WORKER_URL);
  }

  async function share() {
    if (!filled) return;
    setShareNote("");
    const data = { files: [filled.file], title: filled.name };
    try {
      if (navigator.canShare?.(data)) { await navigator.share(data); return; }
    } catch (error) {
      if ((error as { name?: string })?.name === "AbortError") return; // you closed the share sheet
    }
    // No share sheet here (or it refused): open the PDF; from there use the iPhone's share icon.
    const opened = window.open(filled.url, "_blank");
    setShareNote(opened ? "Opened the package: use the share icon there (Mail, Gmail, Files)." : "Sharing isn't available here: tap Save, then share it from the Files app.");
  }

  if (!open) return null;
  const list = bids || [];
  const mine = Object.values(records).sort((a, b) => b.bidDue.localeCompare(a.bidDue) || b.updatedAt.localeCompare(a.updatedAt));
  const today = NY_DAY.format(new Date());
  const rate = winRate(mine, awarded, today, marketAwards);
  const sentCount = mine.filter((r) => r.status !== "saved").length;
  const state = record ? faxState(record) : "saved";
  const reviewedSaved = filled && record && filled.omo === record.omo && filled.price === record.price && filled.previous === revisedFrom(record) ? filled : null;
  // 🔎 Second look (plan, 19 Nov): between the two taps of Send, the finished bid read once more: job number, price on
  // the package, a missing / extra zero, time left, and the price against recent winners. ✓ or ⚠ per line.
  const look = (() => {
    if (!armed.startsWith("send") || !selected || !record || !filled) return null;
    const today = NY_DAY.format(new Date());
    const [h, m] = NY_CLOCK.format(new Date()).split(":").map(Number);
    const dayGap = Math.round((Date.parse(`${selected.bidDue}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000);
    const minutesLeft = dayGap * 1440 + dueMinutes(selected.bidDueTime || "") - (h * 60 + m);
    const enough = help && help.prices.length >= 5;
    return secondLook({ omo: selected.omo, packageOmo: filled.omo, price: record.price, packagePrice: filled.price, previous: revisedFrom(record), minutesLeft, chance: enough ? winChance(help!, record.price) : null, best: enough ? bestWithFloor(help!, selFloor).price : null });
  })();
  const nyNow = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(clock)).split(":").map(Number);
  const todayInfo = todaySummary(list, records, today, nyNow[0] * 60 + nyNow[1], new Date(clock), (b) => !!noBidOf(b));
  // Morning checklist: every invitation due today or tomorrow, its state and the best price (lib/bid-checklist.ts).
  const tomorrowDay = NY_DAY.format(new Date(clock + 86400000));
  // Open a bid from the checklist; not priced yet: start from the best price (not your last price for this kind of work).
  function openFromChecklist(omo: string) {
    const bid = (bids || []).find((b) => b.omo === omo);
    if (!bid) return;
    const row = checklist.rows.find((r) => r.omo === omo);
    goToBid(bid, () => { if (row && row.state === "not-priced" && row.best) setDraft(String(row.best)); });
  }
  function startSitting() {
    // Today's only, when there are some (5 Nov: "we went through all the bids, then we should just stop").
    const todays = checklist.todo.filter((r) => r.day === "today");
    const omos = (todays.length ? todays : checklist.todo).map((r) => r.omo);
    if (!omos.length) return;
    setSitting({ omos, at: 0, skipped: [], done: false });
    setChecklistOpen(false);
    openFromChecklist(omos[0]);
  }
  // Skipped in the first round and still to bid; the one being skipped right now only when others come back with it.
  function comingBack(skipped: string[], stillToDo: Set<string>) {
    if (!sitting || sitting.again !== undefined) return [];
    const back = [...new Set(skipped)].filter((o) => stillToDo.has(o));
    const now = sitting.omos[sitting.at];
    return back.length === 1 && back[0] === now ? [] : back;
  }
  // Next bid in the sitting that still needs a bid (skips ones sent meanwhile); none left: the summary.
  function nextInSitting(skip: boolean) {
    if (!sitting) return;
    const skipped = skip && selected ? [...sitting.skipped, selected.omo] : sitting.skipped;
    const stillToDo = new Set(checklist.todo.map((r) => r.omo));
    let at = sitting.at + 1;
    while (at < sitting.omos.length && !stillToDo.has(sitting.omos[at])) at += 1;
    // The end of the line: the bids you skipped come back once, in the same order (owner, 9 Nov: "any job I skipped,
    // I want to reopen at the end"). Skipped again: they stay skipped and the sitting ends.
    const back = comingBack(skipped, stillToDo);
    if (at >= sitting.omos.length && back.length) {
      setSitting({ omos: [...sitting.omos, ...back], at: sitting.omos.length, skipped: [], done: false, again: sitting.omos.length });
      openFromChecklist(back[0]);
      return;
    }
    if (at >= sitting.omos.length) {
      setSitting({ ...sitting, skipped, at: sitting.omos.length, done: true });
      setSelected(null);
      setChecklistOpen(true);
      return;
    }
    setSitting({ ...sitting, skipped, at });
    openFromChecklist(sitting.omos[at]);
  }
  const checklist = bidChecklist(bids || [], records, today, tomorrowDay, nyNow[0] * 60 + nyNow[1], new Date(clock), (omo) => {
    const h = rowHelp.get(omo);
    if (!h) return null;
    const b = bestWithFloor(h, floors[floorKind((bids || []).find((x) => x.omo === omo)?.description || "")]);
    return { best: b.price, chance: b.chance };
  }, easyOmos, (b) => !!noBidOf(b));
  const sessionOn = !!session?.active && session.day === today;
  const leftText = (m: number) => (m <= 0 ? "past due" : m < 60 ? `${m} min left` : `${Math.floor(m / 60)}h ${m % 60}m left`);
  const step1Done = !!record && draftValue === record.price;
  const step3Done = !!record && record.status !== "saved" && record.sentPrice === record.price && !revisedFrom(record);
  // Sent and not being revised: the price is locked. Confirmed by HumbleFax: the package is too (no casual resend).
  const sentLocked = !!record && record.status !== "saved" && !revisedFrom(record) && !revising;
  const faxLocked = sentLocked && state === "confirmed";
  const pickPrice = (v: string) => { if (!sentLocked) setDraft(v); };
  // 🧪 Lead bids have 2 papers (owner, 9 Nov: "one is a list of prices they request, the other is the same as the jobs we
  // bid"): the package waits until HPD's price list is priced, so it never goes with only the invitation.
  const leadPriced = selected?.lead ? priceScope(selected.lead, leadRates[selected.omo] || {}) : null;
  const leadNotReady = !!leadPriced && !leadPriced.complete;
  // "💰 Price it" on HPD's full-screen page: the price box, in view, with the keyboard up (focus inside the tap, so iPhone opens it).
  function goToPrice() {
    const box = document.querySelector<HTMLInputElement>('[data-hpd-smoke="fc-bid-price"]');
    if (!box) return;
    // The card is hidden while HPD's page is up: it shows again first, then the cursor goes in the box.
    window.setTimeout(() => { box.focus({ preventScroll: true }); box.scrollIntoView({ block: "center", behavior: "smooth" }); }, 60);
  }
  async function startRevision() {
    if (!record || !selected) return;
    const has = record.sentPrice || record.price;
    if (armed !== "revise") { setArmed("revise"); return; }
    setArmed("");
    setRevising(true);
    await update(withLog({ ...record, updatedAt: new Date().toISOString() }, `Revision started (HPD has ${money2(has)})`));
  }
  async function cancelRevision() {
    if (!record) return;
    setRevising(false);
    setDraft(String(record.price));
    await update(withLog({ ...record, updatedAt: new Date().toISOString() }, "Revision cancelled: nothing new sent"));
  }

  // 🚫 No bid: the same box on the bid card and on HPD's full-screen page (owner, 1 Dec: "I should be able to send the no
  // bid on the work description page as I'm reading it, that will save time and I can go to the next bid").
  function renderNoBid() {
    if (!selected) return null;
              const nb = noBidOf(selected);
              const sentAlready = !!record && record.status !== "saved";
              if (nb) return (
                <div className={`fc-nobid is-set${nb.faxStatus ? ` is-fax-${nb.faxStatus}` : ""}`} data-hpd-smoke="fc-nobid-set">
                  <b>🚫 No bid{nb.reason ? `: ${nb.reason}` : ""}</b>
                  {nb.faxStatus === "confirmed" ? <p className="fc-nobid-fax is-ok" data-hpd-smoke="fc-nobid-fax-status">✅ NO BID faxed to HPD {when(nb.faxedAt || "")} and confirmed by HumbleFax.</p>
                    : nb.faxStatus === "sent" ? <p className="fc-nobid-fax" data-hpd-smoke="fc-nobid-fax-status">📤 NO BID faxed to HPD {when(nb.faxedAt || "")}{nb.faxTo ? ` (${nb.faxTo})` : ""}. Waiting for HumbleFax to confirm (checked every minute).</p>
                    : nb.faxStatus === "failed" ? <p className="fc-nobid-fax is-bad" data-hpd-smoke="fc-nobid-fax-status">❌ The NO BID fax failed{nb.faxNote ? ` (${nb.faxNote})` : ""}. Send it again to a backup line below.</p>
                    : <small>Marked {when(nb.at)}. Now send HPD the NO BID form.</small>}
                  {nb.faxStatus !== "sent" && nb.faxStatus !== "confirmed" ? (
                    <div className="fc-nobid-send" data-hpd-smoke="fc-nobid-send-box">
                      {noBidDoc?.omo === selected.omo ? <a href={noBidDoc.url} target="_blank" rel="noreferrer" data-hpd-smoke="fc-nobid-form">📄 Open the NO BID form</a> : null}
                      {(nb.faxStatus === "failed" ? FAX_LINES.filter((l) => l.id !== "main") : FAX_LINES.slice(0, 1)).map((l) => {
                        const key = l.id === "main" ? "nobid" : `nobid-${l.id}`;
                        return <button key={l.id} type="button" className={armed === key ? "is-armed" : ""} data-hpd-smoke={l.id === "main" ? "fc-nobid-fax" : `fc-nobid-fax-${l.id}`} disabled={noBidDoc?.omo !== selected.omo || noBidBusy === "Sending the NO BID fax…"} data-sending={noBidBusy === "Sending the NO BID fax…" || undefined} onClick={() => void faxNoBid(l.id)}>{armed === key ? `✅ Tap again: fax NO BID to ${l.label}` : `📠 Fax NO BID to HPD${l.id === "main" ? "" : ` · ${l.label}`}`}</button>;
                      })}
                    </div>
                  ) : null}
                  {noBidBusy ? <p className="fc-nobid-fax" data-hpd-smoke="fc-nobid-busy">{/…$/.test(noBidBusy) ? <><span className="hpd-spin" aria-hidden="true" /> {noBidBusy.replace(/…$/, "")}<span className="hpd-dots" /></> : noBidBusy}</p> : null}
                  {!nb.faxStatus || nb.faxStatus === "failed" ? <button type="button" className="fc-nobid-undo" data-hpd-smoke="fc-nobid-undo" onClick={() => void markNoBid(null)}>Undo (I&apos;ll bid after all)</button> : null}
                </div>
              );
              if (sentAlready) return null;
              return noBidAsk ? (
                <div className="fc-nobid" data-hpd-smoke="fc-nobid-ask">
                  <b>🚫 Not bidding this one? Why:</b>
                  <div className="fc-nobid-reasons">{NO_BID_REASONS.map((r) => <button key={r} type="button" className={noBidHint === r ? "is-suggested" : undefined} data-hpd-smoke="fc-nobid-reason" onClick={() => void markNoBid(r)}>{r}</button>)}</div>
                  <button type="button" className="fc-nobid-cancel" onClick={() => setNoBidAsk(false)}>Cancel</button>
                </div>
              ) : <button type="button" className="fc-nobid-open" data-hpd-smoke="fc-nobid" onClick={() => setNoBidAsk(true)}>🚫 No bid</button>;
  }

  // 📋 The panel of every bid: under the map, not on a sideways phone (no room), and out of the way while a pop-up or a bid is open.
  const allOn = open && !!bids && shownBids.length > 0 && listCollapsed && listRoom >= 230;
  allOnRef.current = allOn;
  const nowMin = nyNow[0] * 60 + nyNow[1];
  const tiles: BidTile[] = open && bids ? [...shownBids].sort((a, b) => byUrgency(a, b) || a.omo.localeCompare(b.omo)).map((b) => {
    const f = faceOf(b), kind = jobIcon(b.description || ""), today = dueWhen(b).tone === "today", left = dueMinutes(b.bidDueTime || "") - nowMin;
    const state: BidTile["state"] = f.sent ? "sent" : f.pendingFax ? "sending" : f.noBidPin ? "nobid" : f.faxFailed ? "failed" : alertOmos.has(b.omo) || (today && left <= 180) ? "hot" : "todo";
    const when = !today ? dueLabel(b).split(" · ")[0] : left <= 0 ? "Past due" : left < 60 ? `${left} min left` : left <= 180 ? `${Math.floor(left / 60)} h left` : "Today";
    return { omo: b.omo, address: b.address || b.omo, boro: BORO_NAME[String(b.borough || "").toUpperCase()] || b.borough || "", picture: kind.picture, label: kind.label, more: kind.more, price: f.price === "Not sure" ? "Price?" : f.price, dollars: state === "nobid" ? 0 : f.dollars, when, today, state };
  }) : [];
  // The days with bids, for the buttons in the black box: how many are left to send on each.
  const dayName = (d: string) => (d === dayKeys[0] ? "Today" : d === dayKeys[1] ? "Tomorrow" : new Date(`${d}T12:00:00`).toLocaleDateString("en-US", d <= dayAfter(dayKeys[0], 6) ? { weekday: "long" } : { month: "short", day: "numeric" }));
  const perDay = new Map<string, number>();
  for (const b of (open && bids) || []) if (!boroPick || String(b.borough || "").toUpperCase() === boroPick) { const f = faceOf(b); perDay.set(b.bidDue, (perDay.get(b.bidDue) || 0) + (f.todo || f.faxFailed ? 1 : 0)); }
  const days: BidDay[] = perDay.size > 1 ? [...[...perDay].sort(([a], [b]) => a.localeCompare(b)).map(([key, n]) => ({ key, name: dayName(key), left: n })), { key: "all", name: "All", left: [...perDay.values()].reduce((t, n) => t + n, 0) }] : [];
  const pickDay = (key: string) => { setBarOmo(""); setDayPick(key); };
  const toSend = tiles.filter(isLeft), done = tiles.filter((t) => !isLeft(t));
  const inBar = (toSend.length ? toSend : done).find((t) => t.omo === barOmo) || toSend[0] || done[0];
  barOmoRef.current = allOn && inBar ? inBar.omo : "";
  const showBids = (v: BidView) => { setWelcome(false); setListSize("peek"); setBarView(v); };
  return (
    <>
      <div className={`fc-bids-banner is-compact${daysOpen ? " days-open" : ""}`} ref={bannerRef} data-hpd-smoke="fc-bids-banner">
        {tiles.length ? <strong className="fc-bids-sums" data-hpd-smoke="fc-bids-sums">
          <button type="button" data-hpd-smoke="fc-bids-sum-left" onClick={() => showBids("left")}>{toSend.length ? `${toSend.length} to send ${sumOf(toSend)}` : "Nothing left to send"}</button>
          {done.some((t) => t.state !== "nobid") ? <button type="button" className="is-gone" data-hpd-smoke="fc-bids-sum-gone" onClick={() => showBids("gone")}>{sentWords(done)} {sumOf(done)}</button> : null}
        </strong> : <strong>📨 {bids === null ? "Bids" : "0 bids"}</strong>}
        {autoNote ? <small className="fc-bids-autonote" data-hpd-smoke="fc-bids-autonote">{autoNote}</small> : null}
        <span>{bids === null ? "Loading…" : error || `${list.length} open to bid · due today or later${list.some((b) => !Number.isFinite(b.lat)) ? ` · ${list.filter((b) => !Number.isFinite(b.lat)).length} without a map spot` : ""}`}{bids ? <small className="fc-bids-read" data-hpd-smoke="fc-bids-today"> · {bids.filter((b) => b.receivedAt && new Date(b.receivedAt).toLocaleDateString("en-US", { timeZone: "America/New_York" }) === new Date().toLocaleDateString("en-US", { timeZone: "America/New_York" })).length} received today</small> : null}{bidsReadAt ? <small className="fc-bids-read" data-hpd-smoke="fc-bids-read"> · emails last checked {new Date(bidsReadAt).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "2-digit" })}</small> : null}</span>
        {unread.length ? <p className="fc-bids-unread" role="alert" data-hpd-smoke="fc-bids-unread">⚠️ {unread.length} invitation{unread.length > 1 ? "s" : ""} couldn&apos;t be read, open in your email: {unread.map((u) => `${u.omo || u.file} (${u.why})`).join(", ")}</p> : null}
        <button type="button" className={`fc-bids-daypick${dayPick !== "all" ? " is-set" : ""}`} aria-expanded={daysOpen} data-hpd-smoke="fc-bids-day-pick" onClick={() => { setWelcome(false); setDaysOpen((o) => !o); }}>
          📅 {dayPick === "all" ? "All" : /^(Today|.* \d+)$/.test(dayName(dayPick)) ? dayName(dayPick) : dayName(dayPick) === "Tomorrow" ? "Tmrw" : dayName(dayPick).slice(0, 3)}
        </button>
        {boroPick ? <button type="button" className="fc-bids-boro" aria-label={`Only ${BORO_NAME[boroPick] || boroPick}: tap to show every borough`} data-hpd-smoke="fc-bids-boro" onClick={() => { setBoroPick(""); setRefit((n) => n + 1); }}>📍 {BORO_NAME[boroPick] || boroPick} ✕</button> : null}
        {onNotifications ? <button type="button" className={`fc-bids-notif${notifUnread ? " has-new" : ""}`} aria-label="Notifications" data-hpd-smoke="fc-bids-notif" onClick={onNotifications}>🔔{notifUnread ? <b>{notifUnread}</b> : null}</button> : null}
        <button type="button" className="fc-bids-back" aria-label="Back to jobs" data-hpd-smoke="fc-bids-close" onClick={() => { setSelected(null); onClose(); }}>✕</button>
        {google && (!google.connected || !google.canEmail) ? <ReconnectGoogle text={google.connected ? "Google is connected but can't send email: reconnect and allow sending email." : "Google isn't connected: bids can't be faxed until you reconnect."} /> : null}
        {daysOpen ? <div className="fc-bids-days" role="group" aria-label="Which day" data-hpd-smoke="fc-bids-days">
          {([["all", "All"], ["0", "Today"], ["1", "Tomorrow"], ["2", new Date(`${dayKeys[2]}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "numeric", day: "numeric" })]] as const).map(([key, label]) => {
            const dayList = key === "all" ? list : list.filter((b) => b.bidDue === dayKeys[Number(key)]);
            const first = [...dayList].sort((a, b) => (a.bidDue + minutesOf(a.bidDueTime)).localeCompare(b.bidDue + minutesOf(b.bidDueTime)))[0];
            return (
              <button key={key} type="button" className={dayPick === (key === "all" ? key : dayKeys[Number(key)]) ? "is-active" : ""} aria-pressed={dayPick === (key === "all" ? key : dayKeys[Number(key)])} data-hpd-smoke={`fc-bids-day-${key}`} onClick={() => { setDayPick(key === "all" ? key : dayKeys[Number(key)]); setDaysOpen(false); }}>
                <b>{label}</b> <span>{dayList.length}</span>{key !== "all" && first ? <small>first due {first.bidDueTime}</small> : null}
              </button>
            );
          })}
          {/* 🗓 A past day (owner, 10 Nov: "pick from the calendar which bids I sent in the past, with the option to revise
              them"): pick a day and the list of bids you sent that day opens; the calendar closes by itself. */}
          {/* Quick past picks (owner, 10 Nov: "options for bids: yesterday, last week and a custom calendar"). */}
          <div className="fc-bids-pastquick" data-hpd-smoke="fc-bids-pastquick">
            <button type="button" data-hpd-smoke="fc-bids-past-yesterday" onClick={() => { setPastDay(NY_DAY.format(new Date(Date.now() - 86400000))); setDaysOpen(false); }}>📠 Yesterday</button>
            <button type="button" data-hpd-smoke="fc-bids-past-week" onClick={() => { setPastDay("week"); setDaysOpen(false); }}>📠 Last 7 days</button>
          </div>
          <label className="fc-bids-pastday" data-hpd-smoke="fc-bids-pastday">
            <b>🗓 Sent on a past day</b>
            <input type="date" max={dayKeys[0]} data-hpd-smoke="fc-bids-pastday-input" onChange={(e) => { if (e.target.value) { setPastDay(e.target.value); setDaysOpen(false); } }} />
          </label>
        </div> : null}
      </div>
      {pastDay ? (() => {
        const nyDay = (iso?: string) => (iso ? NY_DAY.format(new Date(iso)) : "");
        // A day, or the last 7 days (today included).
        const weekFrom = NY_DAY.format(new Date(Date.now() - 6 * 86400000));
        const inRange = (iso?: string) => { const d = nyDay(iso); return !!d && (pastDay === "week" ? d >= weekFrom && d <= dayKeys[0] : d === pastDay); };
        const sentThatDay = Object.values(records).filter((r) => inRange(r.sentAt) || (r.rounds || []).some((x) => inRange(x.sentAt))).sort((a, b) => String(b.sentAt).localeCompare(String(a.sentAt)));
        const label = pastDay === "week" ? "in the last 7 days" : new Date(`${pastDay}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "numeric", day: "numeric" });
        return (
          <div className="fc-bids-past" role="dialog" aria-label="Bids sent that day" data-hpd-smoke="fc-bids-past">
            <header><b>📠 Sent {label}: {sentThatDay.length}</b><button type="button" aria-label="Close" data-hpd-smoke="fc-bids-past-close" onClick={() => setPastDay("")}>✕</button></header>
            {!sentThatDay.length ? <p>No bids sent that day.</p> : null}
            <ol>{sentThatDay.map((r) => {
              const bid = list.find((b) => b.omo === r.omo) || pastBids.find((b) => b.omo === r.omo);
              const round = (r.rounds || []).find((x) => inRange(x.sentAt));
              const price = inRange(r.sentAt) ? (r.sentPrice || r.price) : round?.price || r.price;
              return (
                <li key={r.omo} data-hpd-smoke="fc-bids-past-row" data-omo={r.omo}>
                  <span><b>{r.omo}</b> {money2(price)}{pastDay === "week" && r.sentAt ? ` · sent ${new Date(r.sentAt).toLocaleDateString("en-US", { month: "numeric", day: "numeric" })}` : ""} · {r.address}{r.borough ? ` · ${r.borough}` : ""}<small>{FAX_TEXT[faxState(r) as keyof typeof FAX_TEXT] || ""}</small></span>
                  {bid ? <button type="button" data-hpd-smoke="fc-bids-past-revise" onClick={() => { setPastDay(""); goToBid(bid); }}>🔁 Open · revise</button>
                    : <small>The invitation is no longer on file (HPD's PDF is gone): its history is under Mine.</small>}
                </li>
              );
            })}</ol>
          </div>
        );
      })() : null}
      {sentNote && !selected ? (
        <div className="fc-bid-sent-note" role="status" data-hpd-smoke="fc-bid-sent-note">
          <b>{sentNote.noBid ? `🚫 ${sentNote.omo}: NO BID faxed to HPD` : `📠 ${sentNote.omo} sent to HPD · ${money2(sentNote.price)}`}</b>
          <span data-hpd-smoke="fc-bid-day-done">{sentNote.next ? `Next bid: ${sentNote.next}. The fax is being tracked.` : `That's all of ${workDay(sentNote.omo) === dayKeys[0] ? "today's" : "that day's"} bids ✓. The fax is being tracked.${leftLater(workDay(sentNote.omo)) ? ` ${leftLater(workDay(sentNote.omo))} more are due later: say "tomorrow's bids" when you want them.` : ""}`}</span>
          {sentNote.next ? <button type="button" data-hpd-smoke="fc-bid-come-back" onClick={comeBack}>↩ Come back to {sentNote.omo}</button> : null}
        </div>
      ) : null}
      {welcome && !selected && !arriving && !(sitting && !sitting.done) && bids && tab === "open" ? (() => {
        const todo = checklist.todo;
        // A day picked: Start does that day's bids, one after the other, and stops when they are done.
        const picked = dayPick !== "all", first = picked ? shownBids.find((b) => b.omo === toSend[0]?.omo) : todo.length ? (bids || []).find((b) => b.omo === todo[0].omo) : nextToBid("", true);
        return <DayCard bids={tiles} days={days} day={dayPick} onDay={pickDay} onClose={() => setWelcome(false)} onStart={first ? () => { setWelcome(false); if (!picked && todo.length) openFromChecklist(first.omo); else goToBid(first); } : null} />;
      })() : null}
      {arriving ? (
        <div className="fc-bid-arriving" role="status" data-hpd-smoke="fc-bid-arriving">
          <b data-hpd-smoke="fc-bid-arriving-boro">📍 {arriving.boro || "New York"}</b>
          <span>{arriving.address} · {arriving.omo}</span>
          {arriving.what ? <em data-hpd-smoke="fc-bid-arriving-what">{arriving.what}</em> : null}
          <small>Opening the job description…</small>
        </div>
      ) : null}
      {pop && !selected && !arriving ? (() => {
        const b = (bids || []).find((x) => x.omo === pop.omos[pop.at]);
        if (!b) return null;
        const rec = currentRecord(b, records);
        const look = barLook(b);
        const [h, m] = NY_CLOCK.format(new Date(clock)).split(":").map(Number);
        const when = dueWhen(b), mins = dueMinutes(b.bidDueTime || "") - (h * 60 + m);
        const js = jobSummary(b.description || "");
        const kinds = js.lines.filter((l) => l.key !== "aep").map(lineText);
        const told = bidSay(b.description || "", b, { address: b.address, borough: b.borough });
        const state = look.tone === "sent" ? `✓ Sent to HPD · ${look.price.replace(/\.00$/, "")}` : look.tone === "sending" ? `✈ Going to HPD · ${look.price.replace(/\.00$/, "")}` : look.tone === "bad" ? `Fax failed · ${look.price.replace(/\.00$/, "")}. Open the bid to send it again.` : noBidOf(b) ? "You said no bid on this one" : "";
        return (
          <BidPopup key={b.omo} omo={b.omo} address={b.address || b.omo} where={[BORO_NAME[String(b.borough || "").toUpperCase()] || b.borough].filter(Boolean).join(" · ")} place={placeOf(b.description || "")}
            work={kinds.length ? kinds.slice(0, 3).join(" + ") + (kinds.length > 3 ? ` + ${kinds.length - 3} more` : "") : "Read HPD's page for the work"}
            due={when.tone === "today" ? (mins <= 0 ? "past due" : timeLeft(mins)) : `${when.tone === "soon" ? "tomorrow" : dueLabel(b).split(" ")[0]} ${b.bidDueTime || ""}`.trim()} urgent={when.tone === "today" && !state}
            point={Number.isFinite(b.lat) && Number.isFinite(b.lng) ? { lat: b.lat as number, lng: b.lng as number } : null}
            pdfUrl={b.itbFile ? itbPdfUrl(b.itbFile) : ""} pageCount={b.pages || 3} descPages={b.descPages?.length ? b.descPages : [3]}
            say={told.lines.join(" ")} state={state} price={popPrice(b, rec?.price || 0)}
            at={pop.at} of={pop.omos.length} from={pop.from} onGo={(step) => setPop((cur) => (cur && cur.omos[cur.at + step] ? { ...cur, at: cur.at + step, from: step } : cur))}
            onOpen={() => { setPop(null); openBidRef.current(b, walkRef.current); }} onClose={() => { setPop(null); }} />
        );
      })() : null}
      {selected ? (
        <div className="fc-bid-sheet" role="dialog" aria-label={`Invitation ${selected.omo}`} data-hpd-smoke="fc-bid-sheet">
          <header>
            <button type="button" onClick={() => setSelected(null)}>← All bids</button>
            <strong>{selected.omo}</strong>
            {/* Back to the map, centred on this building (the list folds away; "Show the list" brings it back). */}
            <button type="button" className="fc-bid-to-map" data-hpd-smoke="fc-bid-to-map" onClick={() => {
              const b = selected;
              setSelected(null);
              setListCollapsed(true);
              if (Number.isFinite(b.lat) && Number.isFinite(b.lng)) map?.setView?.([b.lat, b.lng], 16);
            }}>🗺 Map</button>
            <button type="button" className="fc-bid-read" aria-label="Read this bid to me" data-hpd-smoke="fc-bid-read" onClick={() => { const b = selected; window.dispatchEvent(new CustomEvent("hpd-read-aloud", { detail: { title: `Bid ${b.omo}`, go: b.address ? `https://waze.com/ul?q=${encodeURIComponent(`${b.address}${b.borough ? `, ${BORO_NAME[String(b.borough).toUpperCase()] || b.borough}` : ""}, NY`)}&navigate=yes` : undefined, text: bidSay(b.description || "", b, { address: b.address, borough: b.borough }).lines.join(" ") } })); }}>🔊</button>
            {!(sitting && !sitting.done) ? (() => {
              const { next, left } = nextInLine(selected.omo);
              return next ? <button type="button" className="fc-bid-next" data-hpd-smoke="fc-bid-next" aria-label={`Next bid: ${next.omo} (${left} left)`} onClick={() => { park(selected.omo); goToBid(next, undefined, true); }}>Next ▶<small>{left} left</small></button> : null;
            })() : null}
          </header>
          {/* Moved on after a send: the note rides in this card, so an alert at the top can't cover "Come back". */}
          {sentNote && sentNote.next === selected.omo ? (
            <div className="fc-bid-sent-note is-in-sheet" role="status" data-hpd-smoke="fc-bid-sent-note">
              <b>{sentNote.noBid ? `🚫 ${sentNote.omo}: NO BID faxed to HPD` : `📠 ${sentNote.omo} sent to HPD · ${money2(sentNote.price)}`}</b>
              <span>Next bid: {sentNote.next}. The fax is being tracked.</span>
              <button type="button" data-hpd-smoke="fc-bid-come-back" onClick={comeBack}>↩ Come back to {sentNote.omo}</button>
            </div>
          ) : null}
          {sitting && !sitting.done && sitting.omos[sitting.at] === selected.omo ? (() => {
            const st = record ? faxState(record) : "";
            const sentNow = st === "waiting" || st === "confirmed" || st === "unconfirmed";
            const backAfter = comingBack([...sitting.skipped, selected.omo], new Set(checklist.todo.map((r) => r.omo)));
            const last = sitting.at >= sitting.omos.length - 1 && !backAfter.length;
            const round2 = sitting.again !== undefined;
            return (
              <div className={`fc-sitting-bar${sentNow ? " is-sent" : ""}`} data-hpd-smoke="fc-sitting-bar">
                <b>{round2 ? `↩ Skipped earlier · ${sitting.at - (sitting.again || 0) + 1} of ${sitting.omos.length - (sitting.again || 0)}` : `🎯 Bid ${sitting.at + 1} of ${sitting.omos.length}`}{sentNow ? " · sent ✓" : ""}</b>
                {sentNow
                  ? <button type="button" className="is-next" data-hpd-smoke="fc-sitting-next" onClick={() => nextInSitting(false)}>{last ? "Finish ✓" : "Next bid ▶"}</button>
                  : <button type="button" data-hpd-smoke="fc-sitting-skip" onClick={() => nextInSitting(true)}>{last ? "Skip & finish" : sitting.at >= sitting.omos.length - 1 ? "Skip · back to skipped ▶" : "Skip ▶"}</button>}
                <button type="button" className="is-stop" data-hpd-smoke="fc-sitting-stop" onClick={() => { setSitting(null); setChecklistOpen(true); }}>Stop</button>
              </div>
            );
          })() : null}
          {/* HPD's real page, over the card and above the price bar (ItbPages puts itself here). */}
          <div className="fc-bid-page-slot" ref={setPageSlot} />
          <div className="fc-bid-body">
            {/* 📎 Pages you add to this bid go in every package made for it (10 Nov, ER09991's Work Description Form). */}
            <div className="fc-bid-extra" data-hpd-smoke="fc-bid-extra">
              <b>📎 Pages added to this bid</b>
              {extraPages.length ? <ul>{extraPages.map((x, i) => (
                <li key={`${x.name}-${x.at}`} data-hpd-smoke="fc-bid-extra-row"><span>{x.name}</span><button type="button" aria-label={`Remove ${x.name}`} data-hpd-smoke="fc-bid-extra-remove" onClick={() => { const next = extraPages.filter((_, j) => j !== i); saveExtraPages(selected.omo, next); setExtraPages(next); setFilled(null); }}>Remove</button></li>
              ))}</ul> : <small>None. Add a PDF or a photo (like a Work Description Form) and it goes at the end of this bid&apos;s package.</small>}
              <button type="button" className="fc-bid-extra-add" data-hpd-smoke="fc-bid-extra-add" onClick={() => extraInput.current?.click()}>📎 Add a page (PDF or photo)</button>
              <input ref={extraInput} hidden type="file" accept="application/pdf,image/*" data-hpd-smoke="fc-bid-extra-file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; void fileToExtraPage(f).then((x) => { const next = [...extraPages, x]; if (!saveExtraPages(selected.omo, next)) { setExtraMsg("Not saved: the phone is out of room for it."); return; } setExtraPages(next); setFilled(null); setExtraMsg(`✓ ${x.name} added: it goes in the package. Fill the package again, then send.`); }).catch((err: Error) => setExtraMsg(err.message)); }} />
              {extraMsg ? <small data-hpd-smoke="fc-bid-extra-msg">{extraMsg}</small> : null}
            </div>
            <h3>{selected.address}{selected.borough ? ` · ${selected.borough}` : ""}</h3>
            {looking === selected.omo ? <p className="fc-bid-looking" role="status" data-hpd-smoke="fc-bid-looking">🏢 The building · opening the work description…</p> : null}
            {/* The building, like the awarded job card: your photo or Google Street View, 360° and camera. */}
            <BuildingHero key={selected.omo} id={`BID-${selected.omo}`} address={selected.address} borough={selected.borough || ""} point={Number.isFinite(selected.lat) && Number.isFinite(selected.lng) ? { lat: selected.lat as number, lng: selected.lng as number } : null} />
            <nav className="fc-bid-jump" aria-label="Jump to" data-hpd-smoke="fc-bid-jump">
              {([["fc-sec-job", "📋 Job"], ["fc-sec-price", "💰 Price"], ["fc-sec-building", "🏢 Building"], ["fc-sec-send", "📠 Send"]] as const).map(([id, label]) => (
                <button key={id} type="button" onClick={() => document.getElementById(id)?.scrollIntoView({ block: "start" })}>{label}</button>
              ))}
              <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${selected.address}, ${selected.borough || ""} NY`)}`} target="_blank" rel="noopener noreferrer" data-hpd-smoke="fc-bid-maplink">📍 Map</a>
            </nav>
            <p className={`fc-bid-due is-${dueWhen(selected).tone}`} data-hpd-smoke="fc-bid-due">⏰ Bid due {dueLabel(selected)} · {dueWhen(selected).text}</p>
            {renderNoBid()}
            <div className="fc-job-sum" id="fc-sec-job" data-hpd-smoke="fc-job-sum">
              {(() => { const story = jobStory(selected.description || ""); return story.length ? <div className="fc-job-story" data-hpd-smoke="fc-job-story">{story.map((t, i) => <p key={i}>{t}</p>)}</div> : null; })()}
              {detail?.sections.length ? <details className="fc-job-more" data-hpd-smoke="fc-job-more"><summary>🔎 More detail: step by step, sizes, materials, what HPD wants</summary><BidDetail sections={detail.sections} /></details> : null}
              <b>📋 The job</b>
              <ul>{summary.lines.length ? summary.lines.map((l) => <li key={l.key} className={`is-${l.key}`}>{lineText(l)}</li>) : <li>General repair (see HPD&apos;s text below)</li>}</ul>
              {summary.where.length || summary.rooms.length ? <p data-hpd-smoke="fc-job-where">📍 {[...summary.where, ...summary.rooms].join(" · ")}{summary.rooms.length > 1 ? ` (${summary.rooms.length} areas)` : ""}</p> : null}
              {(() => { const words = termsIn(selected.description || ""); return words.length ? <p className="fc-job-terms" data-hpd-smoke="fc-job-terms">🔤 <b>HPD&apos;s short words:</b> {words.map(([s, m]) => <span key={s}><b>{s}</b> = {m}</span>)}</p> : null; })()}
            </div>
            {(() => { const buy = materialList(selected.description || "", measured); return buy.length ? <div className="fc-buy" id="fc-sec-buy" data-hpd-smoke="fc-buy-list"><b>🛒 What to buy</b><small>{Object.keys(measured).length ? "From the size you measured" : "From HPD's sizes (about)"}, rounded up with 10% extra.</small><ul>{buy.map((b) => <li key={b.item + b.unit} className={b.qty == null ? "is-unknown" : undefined}>{buyText(b)}</li>)}</ul><button type="button" data-hpd-smoke="fc-buy-copy" onClick={(e) => { const btn = e.currentTarget; const text = `${selected.omo} · ${selected.address || ""}\n` + buy.map((b) => `- ${buyText(b)}`).join("\n"); navigator.clipboard?.writeText(text).then(() => { btn.textContent = "✓ Copied: paste it in a text"; }, () => { btn.textContent = "Couldn't copy"; }); }}>📋 Copy the list</button></div> : null; })()}
            {(() => {
              const row = checklist.rows.find((r) => r.omo === selected.omo);
              const u = row ? urgency(row.minutesLeft, row.state === "pending" || row.state === "confirmed") : "";
              return (
                <>
                  {earlyDeadline(selected.bidDueTime) && row && row.state !== "pending" && row.state !== "confirmed" ? <p className="fc-bid-early" data-hpd-smoke="fc-bid-early">⏰ Early deadline ({selected.bidDueTime}): HPD usually closes bids at 11:00 AM; this one closes sooner.</p> : null}
                  {u ? <p className={`fc-bid-urgent${u === "too-late" ? " is-late" : ""}`} data-hpd-smoke="fc-bid-urgent">{u === "too-late" ? "⛔ It may arrive too late: send it now and call HPD to say it's coming." : "⚠️ Send now: a fax can take up to 25 min and HPD's line is busy before the deadline."}</p> : null}
                </>
              );
            })()}
            <BidTimeline record={record} />
            <p className="fc-bid-dates">Work {selected.workStart ? `starts ${selected.workStart.slice(5).replace("-", "/")}` : "start not listed"}{selected.workCompletion ? ` · done by ${selected.workCompletion.slice(5).replace("-", "/")}` : ""}</p>
            {record && state !== "saved" ? (
              <div className={`fc-bid-status is-${state}`} data-hpd-smoke="fc-bid-status">
                <b>{FAX_TEXT[state]}</b>
                <span>Sent {when(record.sentAt)} at {money2(record.sentPrice || record.price)} to HPD fax {FAX_LINES.find((l) => l.id === lineOf(record.faxTo))?.label || "(212) 863-8655"}{record.attempts > 1 ? ` · ${record.attempts} sends` : ""}</span>
                {record.confirmedAt ? <span>HumbleFax {state === "failed" ? "reported" : "confirmed"} {when(record.confirmedAt)}{record.faxNote ? `: "${record.faxNote}"` : ""}</span> : null}
                {note ? <small>{note}</small> : null}
                {(state === "waiting" || state === "unconfirmed") && faxCheckNote ? (
                  <small className="fc-bid-warn" data-hpd-smoke="fc-fax-check-note">{faxCheckNote === "read"
                    ? <>The app can&apos;t read HumbleFax&apos;s emails yet, so it can&apos;t confirm by itself. On the <a href="/storage/">Storage page</a> tap Disconnect, then Connect, and allow reading email. Or tap the button below once HumbleFax emails you.</>
                    : `Couldn't check HumbleFax's email: ${faxCheckNote}`}</small>
                ) : null}
                {state === "waiting" || state === "unconfirmed" ? (
                  <button type="button" className="fc-bid-confirm" data-hpd-smoke="fc-bid-mark-confirmed" onClick={() => void markConfirmed()}>{armed === "confirmed" ? "✅ Tap again: mark delivered" : "✓ I got HumbleFax\u2019s confirmation email"}</button>
                ) : null}
              </div>
            ) : null}
            <section>
              {selected.itbFile ? <ItbPages pdfUrl={itbPdfUrl(selected.itbFile)} pageCount={selected.pages || 3} descPages={selected.descPages} showDescription={showDesc} readAlong={walk} onPrice={sentLocked ? undefined : goToPrice} onSkip={skipFromDesc} noBid={renderNoBid()} onNoBidOpen={() => setNoBidAsk(true)} skipLabel={skipDescLabel} descChars={(selected.description || "").length} say={told?.lines} dock={pageSlot} predict={predictBox()} head={<div className={`fc-page-head is-${dueWhen(selected).tone}`} data-hpd-smoke="fc-page-head"><span><b>{selected.address}</b><small>{BORO_NAME[String(selected.borough || "").toUpperCase()] || selected.borough} · {selected.omo}</small></span><span><b>{dueWhen(selected).text}</b><small>{dueLabel(selected)}</small></span></div>} /> : null}
              <button type="button" className="fc-bid-walk" data-hpd-smoke="fc-bid-walk" aria-pressed={walk} onClick={toggleWalk}>{walk ? "🗺 Opening a bid: map first, then HPD's page ✓" : "🗺 Opening a bid: map first, then HPD's page (off)"}</button>
              <div className="fc-bid-desc-head">
                <button type="button" className="fc-bid-text-toggle" data-hpd-smoke="fc-bid-text-toggle" aria-expanded={showText} onClick={() => setShowText((v) => !v)}>{showText ? "▾ HPD's text" : "▸ Show HPD's text"}</button>
                <button type="button" data-hpd-smoke="fc-bid-text-size" aria-label={bigText ? "Smaller text" : "Bigger text"} aria-pressed={bigText} onClick={() => setBigText((v) => { try { localStorage.setItem("hpd-bid-text", v ? "l" : "xl"); } catch {} return !v; })}>{bigText ? "A−" : "A+"}</button>
              </div>
              <p hidden={!showText} className={`fc-bid-description${bigText ? " is-xl" : ""}`} data-hpd-smoke="fc-bid-description">{selected.description ? readableDescription(selected.description) : "No description on the invitation."}</p>
              {selected.notes ? (
                <>
                  <h4>HPD notes &amp; contacts</h4>
                  <p className={`fc-bid-notes${bigText ? " is-xl" : ""}`} data-hpd-smoke="fc-bid-notes">{selected.notes}</p>
                </>
              ) : null}
              <a className="fc-bid-link" data-hpd-smoke="fc-bid-view" href={itbPdfUrl(selected.itbFile)} target="_blank" rel="noreferrer">📄 View the invitation ({selected.pages} pages)</a>
              {selected.emailedBy ? <p className="fc-bid-emailed" data-hpd-smoke="fc-bid-emailed">📧 Emailed by {selected.emailedBy}{selected.kind === "lead" ? " · lead abatement" : ""} (not the usual invitation email): it fills in and sends the same way.</p> : null}
            </section>
            <section id="fc-sec-price" className={`fc-bid-price fc-bid-step${step1Done ? " is-done" : ""}`} data-hpd-smoke="fc-step-1">
              <h4>{step1Done ? "✓" : "1"} · Your bid price{step1Done ? ` · saved ${money2(record!.price)}` : ""}</h4>
              {rounds.length ? (
                <div className="fc-bid-again" data-hpd-smoke="fc-bid-again">
                  <b>🔁 Invited again: you bid this job before</b>
                  {rounds.map((r, i) => <span key={i}>Due {r.bidDue.slice(5).replace("-", "/")}: {money2(r.price)}{r.sentAt && r.status !== "saved" ? ` · sent ${when(r.sentAt)}` : " · not sent"}</span>)}
                  {draftValue > 0 && draftValue < rounds[0].price ? <span className="fc-bid-again-warn" data-hpd-smoke="fc-bid-lower-warn">⚠️ {money2(draftValue)} is lower than your last bid of {money2(rounds[0].price)}.</span> : null}
                </div>
              ) : null}
              {/* 🧪 Lead abatement (8 Nov): price HPD's scope sheet (its Rate / Cost boxes are blank for you); the apartment
                  total is the bid, and the filled sheet goes in the package after the invitation. */}
              {selected.lead ? (() => {
                const lead = selected.lead;
                const groups = rateGroups(lead);
                const rates = leadRates[selected.omo] || {};
                // The boxes are drawn again once this bid's rates are read from the phone (they showed empty on reopen).
                const loaded = leadRates[selected.omo] ? 1 : 0;
                const priced = priceScope(lead, rates);
                const setRate = (key: string, v: string) => {
                  const n = Number(v.replace(/[^0-9.]/g, ""));
                  const next = key.startsWith("line:") ? { ...rates, [key]: n > 0 ? n : 0 } : withGroupRate(lead, rates, key, n);
                  delete next._fromLast; // you checked them
                  setLeadRates((all) => ({ ...all, [selected.omo]: next }));
                  saveLeadRates(selected.omo, next);
                };
                return (
                  <div className="fc-bid-lead" data-hpd-smoke="fc-bid-lead">
                    <b>🧪 Lead abatement · 2 papers go to HPD</b>
                    <ol className="fc-bid-papers" data-hpd-smoke="fc-bid-papers">
                      <li className={step1Done && record && Math.abs(record.price - priced.total) < 0.005 ? "is-done" : ""} data-hpd-smoke="fc-bid-paper-itb">
                        <b>{step1Done && record && Math.abs(record.price - priced.total) < 0.005 ? "✓" : "①"} The invitation to bid ({selected.pages} pages)</b>
                        <span>Same as every bid: your price, company, signature and date are filled in.</span>
                        <a className="fc-bid-link" href={itbPdfUrl(selected.itbFile)} target="_blank" rel="noreferrer">📄 View it</a>
                      </li>
                      <li className={priced.complete ? "is-done" : ""} data-hpd-smoke="fc-bid-paper-scope">
                        <b>{priced.complete ? "✓" : "②"} HPD&apos;s price list (scope sheet)</b>
                        <span>HPD asks for your rate on every line. Put a rate for each part below (baseboard, window, door, wall each get their own): each line&apos;s cost, the room totals and the apartment total are written on the sheet for you.</span>
                        {selected.scopeFile ? <a className="fc-bid-link" data-hpd-smoke="fc-bid-lead-scope" href={itbPdfUrl(selected.scopeFile)} target="_blank" rel="noreferrer">📄 View it (blank)</a> : null}
                      </li>
                    </ol>
                    {rates._fromLast ? <p className="fc-bid-lead-last" data-hpd-smoke="fc-bid-lead-last">💡 Your rates from your last lead bid are filled in. Check each one: change any and it&apos;s yours for this bid.</p> : null}
                    {groups.map((g) => (
                      <label key={g.key} className="fc-bid-lead-rate">
                        <span><b>{g.part}</b> · {g.method.toLowerCase()} · {g.qty.toLocaleString("en-US")} {g.unit} ({g.lines} line{g.lines === 1 ? "" : "s"})</span>
                        <em>$<input key={`${g.key}-${loaded}`} inputMode="decimal" aria-label={`${g.part} ${g.method.toLowerCase()} rate per ${g.unit}`} data-hpd-smoke="fc-bid-lead-rate" data-key={g.key} disabled={sentLocked} defaultValue={rates[g.key] ? String(rates[g.key]) : rates[g.old] ? String(rates[g.old]) : ""} onChange={(e) => setRate(g.key, e.target.value)} placeholder="0.00" /> per {g.unit}</em>
                      </label>
                    ))}
                    <span className="fc-bid-lead-each">Each line has its own rate box too: leave it empty to use its part&apos;s rate above, or type a different rate for that one line.</span>
                    {priced.rooms.map((r, ri) => (
                      <details key={`${ri}-${r.room}`} className="fc-bid-lead-room" open>
                        <summary>{r.room || "Room"}: {r.total ? scopeMoney(r.total) : "—"} ({r.items.length} item{r.items.length === 1 ? "" : "s"})</summary>
                        <ul>{r.items.map((it, i) => {
                          const unit = it.um === "SQFT" ? "sq ft" : it.um.toLowerCase();
                          return (
                            <li key={i} className={`fc-bid-lead-line${it.own ? " is-own" : ""}`} data-hpd-smoke="fc-bid-lead-line">
                              <span><b>{it.component}</b> · {it.method.toLowerCase()} · {it.qty} {unit}</span>
                              <em>$<input key={`${lineKey(ri, i)}-${loaded}`} inputMode="decimal" aria-label={`Rate for ${it.component} per ${unit}`} data-hpd-smoke="fc-bid-lead-line-rate" data-line={lineKey(ri, i)} disabled={sentLocked} defaultValue={rates[lineKey(ri, i)] ? String(rates[lineKey(ri, i)]) : ""} placeholder={groupRate(rates, it) ? String(groupRate(rates, it)) : "0.00"} onChange={(e) => setRate(lineKey(ri, i), e.target.value)} /> per {unit}</em>
                              <strong data-hpd-smoke="fc-bid-lead-line-cost">{it.rate ? scopeMoney(it.cost) : "—"}</strong>
                            </li>
                          );
                        })}</ul>
                      </details>
                    ))}
                    <b data-hpd-smoke="fc-bid-lead-total">Apartment total: {priced.total ? scopeMoney(priced.total) : "—"}{priced.complete ? "" : ` (${priced.missing.length} rate${priced.missing.length === 1 ? "" : "s"} to go)`}</b>
                    {lead.mold ? <span className="fc-bid-lead-warn">🧽 {lead.mold}</span> : null}
                    {selected.certs ? <span className="fc-bid-lead-warn">📜 HPD asks for valid {selected.certs} certifications.</span> : null}
                    {(() => {
                      // Your papers (All → 📜): a lead or mold paper that runs out before the work is done.
                      const words = String(selected.certs || "lead").toLowerCase().split(/\W+/).filter((w) => /^(lead|mold)$/.test(w));
                      const end = Date.parse(`${selected.workCompletion && selected.workCompletion > selected.bidDue ? selected.workCompletion : selected.bidDue}T12:00:00`) + 45 * 86400000;
                      const bad = loadPapers().filter((x) => words.some((w) => x.name.toLowerCase().includes(w)) && Date.parse(`${x.expires}T12:00:00`) < end);
                      return bad.length ? <span className="fc-bid-lead-warn is-bad" data-hpd-smoke="fc-bid-cert-warn">⚠️ {bad.map((x) => `${x.name} runs out ${new Date(`${x.expires}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`).join("; ")}: before this job would be done. Renew it before you bid.</span> : null;
                    })()}
                    {!sentLocked && priced.complete ? <button type="button" data-hpd-smoke="fc-bid-lead-use" onClick={() => pickPrice(String(priced.total))}>Use {scopeMoney(priced.total)} as your bid</button> : null}
                    {priced.complete && step1Done && record && Math.abs(record.price - priced.total) >= 0.005 ? <span className="fc-bid-lead-warn" data-hpd-smoke="fc-bid-lead-mismatch">⚠️ Your bid price {money2(record.price)} is not the price list total {scopeMoney(priced.total)}. HPD sees both: tap Use to make them match.</span> : null}
                    {priced.complete ? <small>✓ Both papers go in one bid package: the invitation, then the filled price list.</small> : <small data-hpd-smoke="fc-bid-lead-wait">The package can be filled once every rate is in, so both papers go together.</small>}
                  </div>
                );
              })() : null}
              {easy ? (
                <div className="fc-bid-easy" data-hpd-smoke="fc-bid-easy">
                  <b>Easy win: bid this one · ~{money(easy.suggested)}</b>
                  <span>{easy.label}: you usually win it at {money(easy.yours)} ({easy.yoursN} of your wins). Other contractors won it at {money(easy.others)} ({easy.othersN} jobs, last 12 months). At {money(easy.suggested)} you would have beaten {easy.beatsN} of those {easy.of} winners.</span>
                  <button type="button" onClick={() => pickPrice(String(easy.suggested))}>Use {money(easy.suggested)}</button>
                </div>
              ) : null}
              <label>
                <span>$</span>
                <input inputMode="decimal" aria-label="Bid price" data-hpd-smoke="fc-bid-price" placeholder="0.00" value={draft} disabled={sentLocked} onChange={(e) => setDraft(e.target.value)} />
                {/* Say the price ("bid 500"): the helper fills it in and saves it. */}
                {!sentLocked ? <button type="button" className={`fc-bid-mic${mic.on ? " is-listening" : ""}`} aria-label={mic.on ? "Stop listening" : "Say the price"} aria-pressed={mic.on} data-hpd-smoke="fc-bid-mic" onClick={(e) => { e.preventDefault(); window.dispatchEvent(new Event(mic.on ? "hpd-listen-stop" : "hpd-listen")); }}>{mic.on ? "⏹" : "🎤"}</button> : null}
              </label>
              {!sentLocked && mic.on ? (
                <p className="fc-bid-listening" role="status" data-hpd-smoke="fc-bid-listening"><i aria-hidden="true"><b /><b /><b /><b /></i>{mic.heard ? `“${mic.heard}”` : "Listening… say “bid 500”, or ask “what should I bid?”"}</p>
              ) : null}
              {!sentLocked && help && help.prices.length >= 5 ? (() => {
                const best = bestWithFloor(help, selFloor);
                const mineOk = calc.complete && calc.total > 0;
                return (
                  <div className="fc-bid-reco" data-hpd-smoke="fc-bid-reco">
                    <span>💡 Recommended <b>{money(best.price)}</b> · wins about {Math.round(best.chance * 100)}%{best.floored ? " (your minimum)" : ""}</span>
                    <button type="button" data-hpd-smoke="fc-bid-reco-use" onClick={() => pickPrice(String(best.price))}>Use</button>
                    {mineOk ? <><span className="fc-bid-reco-mine">🧮 My price <b>{money(calc.total)}</b> · wins about {Math.round(winChance(help, calc.total) * 100)}%</span><button type="button" data-hpd-smoke="fc-bid-reco-mine" onClick={() => pickPrice(String(calc.total))}>Use</button></> : null}
                    <small>You choose: tap Use or type your own price.</small>
                    {/* 🎯 The win gauge (owner's pick, 4 Nov): the needle moves as you type the price. */}
                    {draftNumber > 0 ? (() => {
                      const pct = Math.round(winChance(help, draftNumber) * 100);
                      return <div className="fc-bid-gauge" data-hpd-smoke="fc-bid-gauge" data-chance={pct} aria-label={`Chance to win at this price: about ${pct}%`}>
                        <svg viewBox="0 0 120 70" aria-hidden="true">
                          <path d="M10 62 A50 50 0 0 1 43 15" className="is-low" /><path d="M45 14 A50 50 0 0 1 75 14" className="is-mid" /><path d="M77 15 A50 50 0 0 1 110 62" className="is-high" />
                          <g className="fc-bid-needle" style={{ transform: `rotate(${(-90 + 180 * pct / 100).toFixed(1)}deg)` }}><line x1="60" y1="62" x2="60" y2="20" /><circle cx="60" cy="62" r="5" /></g>
                        </svg>
                        <b>{pct}%</b><span>chance to win at {money(draftNumber)}</span>
                      </div>;
                    })() : null}
                  </div>
                );
              })() : null}
              {draftDoc?.omo === selected.omo && !record ? <p className="fc-bid-prefilled" data-hpd-smoke="fc-bid-prefilled">📄 The bid form is filled in: company, owner, address, phone, dates and the job description. Only your price is missing: type it and tap Save, and the bid document is made right away. <a href={draftDoc.url} target="_blank" rel="noreferrer" data-hpd-smoke="fc-bid-draft-doc">Open the filled form</a></p> : null}
              {highPrice ? (
                <div className="fc-bid-high" data-hpd-smoke="fc-bid-high" role="alert">
                  <b>⚠️ {money(draftValue)} will probably lose</b>
                  <span>It would have won only about {highPrice.chance}% of jobs like this ({highPrice.n} recent awards). The best price is {money(highPrice.best)} (wins ~{highPrice.bestChance}%).</span>
                  <button type="button" onClick={() => pickPrice(String(highPrice.best))}>Use {money(highPrice.best)}</button>
                </div>
              ) : selFloor && draftNumber > 0 && draftNumber < selFloor ? (
                <div className="fc-bid-high is-soft" data-hpd-smoke="fc-bid-below-floor" role="note">
                  <b>Below your minimum for {selKind}</b>
                  <span>You set {money(selFloor)} as the least you&apos;ll take for this kind of work.</span>
                  <button type="button" onClick={() => pickPrice(String(selFloor))}>Use {money(selFloor)}</button>
                </div>
              ) : abovePrice ? (
                <div className="fc-bid-high is-soft" data-hpd-smoke="fc-bid-above" role="note">
                  <b>{abovePrice.pct}% above the best price</b>
                  <span>Wins about {abovePrice.chance}% of jobs like this; {money(abovePrice.best)} wins about {abovePrice.bestChance}%.</span>
                  <button type="button" onClick={() => pickPrice(String(abovePrice.best))}>Use {money(abovePrice.best)}</button>
                </div>
              ) : null}
              <input className="fc-bid-reason" disabled={sentLocked} aria-label="Why this price" data-hpd-smoke="fc-bid-reason" placeholder="Why this price? (optional, remembered for jobs like this)" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
              {mineForThis.length ? (
                <div className="fc-bid-mine" data-hpd-smoke="fc-bid-mine">
                  <b>Your price for this work: {money(mineForThis[0].price)}</b>
                  <span>{mineForThis[0].omo} · {mineForThis[0].date ? `${mineForThis[0].date.slice(5, 7)}/${mineForThis[0].date.slice(8, 10)}` : ""} · {mineForThis[0].sent ? "sent to HPD" : "saved"}{mineForThis.length > 1 ? ` · ${mineForThis.length} of your bids on this kind of work: ${mineForThis.slice(0, 4).map((p) => money(p.price)).join(", ")}` : ""}</span>
                  {mineForThis[0].reason ? <span className="fc-bid-mine-reason">“{mineForThis[0].reason}”</span> : null}
                  {draftValue !== mineForThis[0].price ? <button type="button" onClick={() => pickPrice(String(mineForThis[0].price))}>Use {money(mineForThis[0].price)}</button> : <small>Started from your price. The market numbers are below for comparison.</small>}
                </div>
              ) : null}
              {hpdSummary.lines.some((l) => l.unit === "sqft") ? (
                <div className="fc-measure" data-hpd-smoke="fc-measure">
                  <b>📏 I measured</b>
                  <small>HPD&apos;s sizes are about. Type or say what you measured (like &quot;150&quot; or &quot;12 by 10&quot;): My price and What to buy change right away.</small>
                  {hpdSummary.lines.filter((l) => l.unit === "sqft").map((l) => {
                    const k = l.key;
                    const name = l.key === "floor" && l.detail ? l.detail : l.label[0].toUpperCase() + l.label.slice(1);
                    const typed = measureText[k] ?? "";
                    const bad = typed.trim() !== "" && parseMeasured(typed) == null;
                    return (
                      <label key={k} className="fc-measure-row" data-key={k}>
                        <span>{name} · HPD says {l.qty ? `${l.qty} sq ft` : "no size"}</span>
                        <input type="text" enterKeyHint="done" aria-label={`What you measured for ${name}`} placeholder="sq ft or 12 by 10" data-hpd-smoke="fc-measure-input" value={typed} onChange={(e) => { const v = e.target.value; setMeasureText((x) => ({ ...x, [k]: v })); const n = parseMeasured(v); const o = { ...measured }; if (n) o[k] = n; else delete o[k]; setMeasured(o); queueMeasureSave(selected.omo, o); }} />
                        {measured[k] ? <em data-hpd-smoke="fc-measure-used">✓ Using {measured[k]} sq ft{l.qty ? ` (${measured[k] > l.qty ? "+" : ""}${measured[k] - l.qty} vs HPD)` : ""}</em> : bad ? <em className="is-bad">Couldn&apos;t read a size: type a number like 150</em> : null}
                      </label>
                    );
                  })}
                  {measureSaved ? <small className="fc-measure-saved" data-hpd-smoke="fc-measure-saved" data-state={measureSaved}>{measureSaved === "saving" ? "Saving with the job…" : measureSaved === "saved" ? "✓ Saved with the job: the worker's page, the store list and the invoice use it." : "Saved on this phone (no signal): it goes up when you type again."}</small> : null}
                </div>
              ) : null}
              <div className="fc-my-price" data-hpd-smoke="fc-my-price">
                <b>🧮 Price calculator (your rates)</b>
                {calcCtx.floorWhy && !calcCtx.floor ? <small className="fc-calc-floorwhy" data-hpd-smoke="fc-calc-floorwhy">🏢 No floors-up charge: {calcCtx.floorWhy} (building facts).</small> : null}
                {calc.lines.map((l) => {
                  const k = l.key;
                  const editing = rateEdit[k] !== undefined;
                  const unitText = l.unit;
                  return (
                    <div key={k} className={`fc-my-row${l.extra ? " is-extra" : ""}${l.overridden ? " is-changed" : ""}`} data-hpd-smoke="fc-my-row" data-key={k}>
                      <span>{l.extra ? l.label : lineText(summary.lines.find((x) => x.key === k) || { key: k, label: l.label, qty: l.qty, unit: "job", detail: "" })}</span>
                      {editing ? (
                        <span className="fc-my-edit">
                          <label>$<input inputMode="decimal" aria-label={`Your rate ${unitText} for ${l.label}`} data-hpd-smoke="fc-rate-input" value={rateEdit[k]} onChange={(e) => setRateEdit((x) => ({ ...x, [k]: e.target.value }))} /></label>
                          <small>{unitText}</small>
                          <button type="button" data-hpd-smoke="fc-rate-save" onClick={() => { setRates(saveRate(k, Number(rateEdit[k].replace(/[^0-9.]/g, "")) || null)); setRateEdit((x) => { const n = { ...x }; delete n[k]; return n; }); }}>Save</button>
                        </span>
                      ) : overrideEdit?.key === k ? (
                        <span className="fc-my-edit">
                          <label>$<input inputMode="decimal" aria-label={`This job only: ${l.label}`} data-hpd-smoke="fc-calc-override-input" value={overrideEdit.value} onChange={(e) => setOverrideEdit({ key: k, value: e.target.value })} /></label>
                          <small>this job only</small>
                          <button type="button" data-hpd-smoke="fc-calc-override-save" onClick={() => { const v = Number(overrideEdit.value.replace(/[^0-9.]/g, "")); setCalcOverride((x) => { const n = { ...x }; if (v > 0) n[k] = Math.round(v); else delete n[k]; return n; }); setOverrideEdit(null); }}>OK</button>
                        </span>
                      ) : (
                        <span className="fc-calc-cell">
                          <button type="button" className="fc-my-rate" data-hpd-smoke="fc-rate-edit" onClick={() => setRateEdit((x) => ({ ...x, [k]: l.rate ? String(l.rate) : "" }))}>
                            {l.rate ? <>{money2(l.rate).replace(".00", "")} {unitText}{l.amount !== null && !l.overridden ? <b> = {money(l.amount)}</b> : !l.overridden ? <em> · {l.why}</em> : null}</> : <>Set my rate {unitText}</>}
                          </button>
                          {l.amount !== null || l.rate ? <button type="button" className="fc-calc-amount" data-hpd-smoke="fc-calc-override" aria-label={`Change ${l.label} for this job`} onClick={() => setOverrideEdit({ key: k, value: l.amount ? String(l.amount) : "" })}>{l.overridden ? <><b>{money(l.amount || 0)}</b> ✎ this job</> : "✎"}</button> : null}
                        </span>
                      )}
                    </div>
                  );
                })}
                {calc.subtotal > 0 ? (
                  <>
                    <div className="fc-calc-adjust" data-hpd-smoke="fc-calc-adjust">
                      <span>Does it sound right? Move the total:</span>
                      {[-10, -5, 5, 10].map((p) => <button key={p} type="button" className={calcAdjust === p ? "is-on" : ""} data-hpd-smoke={`fc-calc-adjust-${p}`} onClick={() => setCalcAdjust((a) => (a === p ? 0 : p))}>{p > 0 ? `+${p}` : p}%</button>)}
                    </div>
                    <div className="fc-my-total" data-hpd-smoke="fc-my-total">
                      <span>{myCalc.complete ? "My price" : `My price so far (${myCalc.missing} line${myCalc.missing === 1 ? "" : "s"} without a rate)`}: <b>{money(myCalc.total)}</b>{calcAdjust ? <small> ({money(calc.subtotal)} {calcAdjust > 0 ? "+" : ""}{calcAdjust}%)</small> : null}{help && help.prices.length >= 5 ? <small> · wins about {Math.round(winChance(help, myCalc.total) * 100)}% of jobs like this</small> : null}</span>
                      <button type="button" data-hpd-smoke="fc-my-use" onClick={() => pickPrice(String(myCalc.total))}>Use {money(myCalc.total)}</button>
                    </div>
                    {help && help.prices.length >= 5 ? (() => {
                      const best = bestWithFloor(help, selFloor);
                      const diff = Math.round((myCalc.total / best.price - 1) * 100);
                      return <p className="fc-calc-verdict" data-hpd-smoke="fc-calc-verdict">{Math.abs(diff) <= 5 ? "✓ About the market's best price" : diff > 0 ? `↑ ${diff}% above the market's best price` : `↓ ${-diff}% under the market's best price`} ({money(best.price)}, wins ~{Math.round(best.chance * 100)}%).{diff > 15 ? " Raise only if this job is harder than it looks (floors, access, parts)." : diff < -15 ? " You may be leaving money on the table." : ""}</p>;
                    })() : null}
                    {(() => {
                      const cost = jobCost(calc.lines, costs);
                      if (!cost.total) return <p className="fc-calc-cost is-empty" data-hpd-smoke="fc-calc-cost">💵 Add your costs (Bids → Stats → Your costs) to see your profit on this job.</p>;
                      const mine = profitAt(myCalc.total, cost.total);
                      const best = help && help.prices.length >= 5 ? bestWithFloor(help, selFloor) : null;
                      const atBest = best ? profitAt(best.price, cost.total) : null;
                      const names = cost.missing.map((k) => COST_ITEMS.find((c) => c.key === k)?.label || k);
                      return (
                        <div className="fc-calc-cost" data-hpd-smoke="fc-calc-cost">
                          <b>💵 Your cost {money(cost.total)}</b> <small>(materials {money(cost.material)}{cost.labor ? ` + labor ${money(cost.labor)}` : ""}{cost.trip ? ` + trip ${money(cost.trip)}` : ""})</small>
                          <span className={mine.profit < 0 ? "is-loss" : ""} data-hpd-smoke="fc-calc-profit">Profit at your price {money(myCalc.total)}: <b>{money(mine.profit)} ({mine.pct}%)</b></span>
                          {atBest && best ? <span className={atBest.profit < 0 ? "is-loss" : ""} data-hpd-smoke="fc-calc-profit-best">At the best price {money(best.price)}: {money(atBest.profit)} ({atBest.pct}%)</span> : null}
                          {names.length ? <small className="fc-calc-cost-missing" data-hpd-smoke="fc-calc-cost-missing">No cost set yet for: {names.join(", ")} (the profit doesn&apos;t count them).</small> : null}
                        </div>
                      );
                    })()}
                  </>
                ) : <small className="fc-my-hint">Tap a line to set what you charge (per sq ft, per door, each part, per floor up, per extra location). Saved on this phone for every job like it; ✎ changes a line for this job only.</small>}
              </div>
              {/* 🪜 Stair treads: the per-tread price HPD awarded (bids plan item 6). */}
              {(() => { const t = market?.length ? treadRate(selected.description, market) : null; return t ? <p className="fc-bid-tread" data-hpd-smoke="fc-bid-tread">{treadLine(t)}</p> : null; })()}
              {help ? (
                <div className={`fc-bid-help is-${help.confidence}`} data-hpd-smoke="fc-bid-help">
                  <em data-hpd-smoke="fc-bid-confidence">{help.confidence === "good" ? "Good match" : help.confidence === "fair" ? "Fair match" : "Rough guide: check it"}</em>
                  <b>Winning prices on this kind of work: {money(help.low)}–{money(help.high)} · middle {money(help.middle)}</b>
                  <small data-hpd-smoke="fc-bid-why">{help.why}{help.yours ? ` · ${help.yours} of these ${help.yours === 1 ? "was" : "were"} yours` : ""}.</small>
                  {help.trend ? <small className={`fc-bid-trend ${help.trend.change > 0 ? "is-up" : help.trend.change < 0 ? "is-down" : ""}`} data-hpd-smoke="fc-bid-trend">Last 90 days: middle {money(help.trend.recent)}, {help.trend.change === 0 ? "same as" : `${help.trend.change > 0 ? "up" : "down"} ${Math.abs(help.trend.change)}% from`} {money(help.trend.before)} before.</small> : null}
                  {help.unmatched.length ? <p className="fc-bid-warn" data-hpd-smoke="fc-bid-unmatched">No awarded job with: {help.unmatched.join(", ")}. Add your own price for that part.</p> : null}
                  {(() => {
                    const best = bestWithFloor(help, selFloor);
                    const move = stats?.allMoves.find((g) => g.name === `${tradeOf(selected.description)} · ${selected.borough === "MN" ? "Manhattan" : selected.borough === "BK" ? "Brooklyn" : selected.borough === "QN" ? "Queens" : selected.borough === "BX" ? "Bronx" : selected.borough === "SI" ? "Staten Island" : selected.borough}`);
                    const mineForWork = sentStats?.byWork.find((g) => g.work === scope.labels[0]);
                    const alert = sentStats?.priceAlerts?.find((a) => a.work === scope.labels[0]);
                    return (
                      <div className="fc-bid-best" data-hpd-smoke="fc-bid-best">
                        <span>💰 Best price</span>
                        <b>{money(best.price)}</b>
                        {best.floored
                          ? <small data-hpd-smoke="fc-bid-floored">Your minimum for {selKind} ({money(best.price)}) is above the app&apos;s best price ({money(best.appBest)}): at {money(best.price)} it wins about {Math.round(best.chance * 100)}% of jobs like this.</small>
                          : <small>Wins about {Math.round(best.chance * 100)}% of jobs like this: the most money over time (price × chance of winning). Tested on past awards since April: more money than the middle or the safest price.</small>}
                        <button type="button" data-hpd-smoke="fc-bid-use-best" onClick={() => pickPrice(String(best.price))}>Use {money(best.price)}</button>
                        <div className="fc-floor" data-hpd-smoke="fc-floor">
                          <span>{selFloor ? <>Your minimum for {selKind}: <b>{money(selFloor)}</b></> : <>No minimum set for {selKind}</>}</span>
                          {floorEdit === null ? <button type="button" data-hpd-smoke="fc-floor-edit" onClick={() => setFloorEdit(selFloor ? String(selFloor) : "")}>{selFloor ? "Change" : "Set my minimum"}</button> : null}
                          {floorEdit !== null ? (
                            <span className="fc-floor-form">
                              <label>$<input inputMode="decimal" aria-label={`Your minimum for ${selKind}`} data-hpd-smoke="fc-floor-input" placeholder="e.g. 450" value={floorEdit} onChange={(e) => setFloorEdit(e.target.value)} /></label>
                              <button type="button" data-hpd-smoke="fc-floor-save" onClick={() => { setFloors(saveFloor(selKind, Number(floorEdit.replace(/[^0-9.]/g, "")) || null)); setFloorEdit(null); }}>Save</button>
                              {selFloor ? <button type="button" data-hpd-smoke="fc-floor-remove" onClick={() => { setFloors(saveFloor(selKind, null)); setFloorEdit(null); }}>Remove</button> : null}
                              <button type="button" onClick={() => setFloorEdit(null)}>Cancel</button>
                            </span>
                          ) : null}
                          <small>The least you&apos;ll take for this kind of work (kept on this phone). The best price never goes below it.</small>
                        </div>
                        {move ? <p className={`fc-bid-move is-${move.advice}`} data-hpd-smoke="fc-bid-move">{move.advice === "raise" ? "📈 Raise your price" : "📉 Others win cheaper"} on {move.name}: you win {Math.round(move.winRate * 100)}% · you usually get {money(move.yourPrice)}, others win at {money(move.othersPrice)}.</p> : null}
                        {mineForWork && mineForWork.bids >= 5 ? <p className="fc-bid-move" data-hpd-smoke="fc-bid-mine-work">Your bids on {mineForWork.work}: won {mineForWork.won} of {mineForWork.bids} ({mineForWork.winRate}%){mineForWork.lostAboveBy ? ` · when you lost, you were ~${money(mineForWork.lostAboveBy)} above the winner` : ""}.</p> : null}
                        {alert ? <p className={`fc-bid-alert is-${alert.kind}`} data-hpd-smoke="fc-bid-price-alert">{alert.kind === "losing"
                          ? <>⚠️ <b>{alert.work}: you lost {alert.lost} of your last {alert.of} bids</b> on price, typically {alert.gapPct}% above the winner. {(alert.gapPct || 0) <= 15 ? "A small cut wins these." : "Price this one lower."}</>
                          : <>💡 <b>{alert.work}: your last {alert.won} wins were about {alert.underPct}% under</b> what other contractors got for jobs like it. You can go a bit higher.</>}</p> : null}
                      </div>
                    );
                  })()}
                  <div className="fc-bid-targets" data-hpd-smoke="fc-bid-targets">
                    {[
                      { label: "Win most", price: help.toWin },
                      { label: "Middle", price: help.middle },
                      { label: "High", price: help.high },
                    ].map((t) => (
                      <button type="button" key={t.label} onClick={() => pickPrice(String(t.price))}>
                        <small>{t.label}</small><b>{money(t.price)}</b><small>wins ~{Math.round(winChance(help, t.price) * 100)}%</small>
                      </button>
                    ))}
                  </div>
                  {whyPriceLine(help.similar, draftValue > 0 ? draftValue : help.middle) ? <p className="fc-bid-whyprice" data-hpd-smoke="fc-bid-whyprice">{whyPriceLine(help.similar, draftValue > 0 ? draftValue : help.middle)}</p> : null}
                  {draftValue > 0 ? <p className="fc-bid-chance" data-hpd-smoke="fc-bid-chance">At {money(draftValue)} you would have won about <b>{Math.round(winChance(help, draftValue) * 100)}%</b> of these jobs.</p> : null}
                  <button type="button" className="fc-bid-link" data-hpd-smoke="fc-bid-similar-toggle" onClick={() => setShowSimilar((v) => !v)}>{showSimilar ? "Hide past jobs" : `Past jobs like this (${help.similar.length})`}</button>
                  {showSimilar ? (
                    <ol className="fc-bid-similar" data-hpd-smoke="fc-bid-similar">{help.similar.map((e) => (
                      <li key={e.id}>
                        <button type="button" onClick={() => setDraft(String(e.amount))}><b>{money(e.amount)}</b></button>
                        <span><b>{e.id}</b>{e.date ? ` · ${e.date.slice(5, 7)}/${e.date.slice(8, 10)}/${e.date.slice(2, 4)}` : ""} · <em className={e.won ? "is-yours" : ""}>{e.won ? "you won" : "other contractor"}</em></span>
                        <small>{e.summary}{e.address ? ` · ${e.address}` : ""}</small>
                      </li>
                    ))}</ol>
                  ) : null}
                </div>
              ) : <p className="fc-bid-help is-none">No similar past awards to compare with: price this one from the description.</p>}
              {sentLocked ? (
                <div className="fc-bid-locked" data-hpd-smoke="fc-bid-locked">
                  <b>🔒 Sent to HPD at {money2(record!.sentPrice || record!.price)} · {when(record!.sentAt)}</b>
                  <span>HPD has this price. To change it, send a revised bid: the old price is crossed out and HPD is told to disregard it.</span>
                  <button type="button" data-hpd-smoke="fc-bid-revise" onClick={() => void startRevision()}>{armed === "revise" ? "✅ Tap again: revise (HPD is told to disregard the old price)" : "✏️ Revise this bid"}</button>
                </div>
              ) : (
              <button type="button" className={`fc-bid-fill${step1Done && (reason.trim() || undefined) === record?.reason ? " is-done" : ""}`} data-hpd-smoke="fc-bid-save" disabled={!(draftValue > 0) || (draftValue === record?.price && (reason.trim() || undefined) === record?.reason)} onClick={() => {
                if (highPrice && draftValue !== record?.price && armed !== "high") { setArmed("high"); return; } // second tap saves a high price
                void savePrice();
              }}>
                {armed === "high" && highPrice && draftValue !== record?.price ? `Tap again to save ${money2(draftValue)} anyway` :
                record && draftValue === record.price && (reason.trim() || undefined) !== record.reason ? "Save reason" : record && draftValue !== record.price && draftValue > 0 ? `Save new price ${money2(draftValue)}` : step1Done ? `✓ Price saved · ${money2(record!.price)}` : `Save price${draftValue > 0 ? ` ${money2(draftValue)}` : ""}`}
              </button>
              )}
              {revising && record && !revisedFrom(record) ? (
                <div className="fc-bid-locked is-revising" data-hpd-smoke="fc-bid-revising">
                  <b>✏️ Revising · HPD has {money2(record.sentPrice || record.price)}</b>
                  <span>Type the new price and save it, then fill and send the revised package.</span>
                  <button type="button" className="is-plain" data-hpd-smoke="fc-bid-revise-cancel" onClick={() => void cancelRevision()}>Cancel revision</button>
                </div>
              ) : null}
              {savedFlash && record ? <p className="fc-bid-saved-flash" role="status" data-hpd-smoke="fc-bid-saved-flash">✅ Price saved: {money2(record.price)}. Next: fill the package (step 2).</p> : null}
              {record ? <p className="fc-bid-saved" data-hpd-smoke="fc-bid-saved">✓ Price saved: <b>{money2(record.price)}</b> · {when(record.savedAt)}{revisedFrom(record) ? <> · HPD has <s>{money2(revisedFrom(record)!)}</s>: fill and send the <b>revised</b> bid</> : ""}</p> : null}
              {record && record.status === "saved" ? <button type="button" className="fc-bid-link" data-hpd-smoke="fc-bid-sent-elsewhere" onClick={() => void markSentElsewhere()}>{armed === "self" ? `✅ Tap again: record that you sent it at ${money2(record.price)}` : "I sent this bid myself (Gmail / fax)"}</button> : null}
            </section>
            <section id="fc-sec-building" className="fc-bid-building" data-hpd-smoke="fc-bid-building">
              <h4>🏢 The building</h4>
              <BuildingFacts address={selected.address} borough={selected.borough} description={selected.description} onFacts={(f) => setBldg(f && f.floors > 0 ? { omo: selected.omo, floors: f.floors, kind: f.kind } : null)} />
              {sameBuilding.length ? (
                <div className="fc-bid-again is-building" data-hpd-smoke="fc-bid-same-building">
                  <b>🏢 Same building: you bid here recently</b>
                  {sameBuilding.map((r) => <span key={r.omo}>{r.omo}: {money2(r.sentPrice || r.price)}{r.sentAt ? ` · sent ${when(r.sentAt)}` : ""}</span>)}
                </div>
              ) : null}
              {buildingJobs.length ? (
                <div className="fc-bid-building-history" data-hpd-smoke="fc-bid-building-history">
                  <b>🏢 Earlier jobs at this building ({buildingJobs.length})</b>
                  <ul>
                    {buildingJobs.slice(0, 5).map((j) => (
                      <li key={j.omo} className={j.sameWork ? "is-same" : ""}>
                        <span className="fc-bbh-price">{money(j.paid)}</span>
                        <span className="fc-bbh-what">
                          {j.won ? <em className="is-won">you won</em> : <em>other contractor won</em>}
                          {j.yours ? <> · you bid {money(j.yours)}</> : null}
                          {" · "}{j.awardDate.slice(5, 7)}/{j.awardDate.slice(2, 4)}
                          <small>{j.sameWork ? "same kind of work · " : ""}{j.work} · {j.omo}</small>
                        </span>
                      </li>
                    ))}
                  </ul>
                  {buildingJobs.some((j) => j.sameWork) ? <small>Same kind of work is listed first. The winning price is what HPD paid.</small> : <small>Different work from this bid: compare with care. The winning price is what HPD paid.</small>}
                </div>
              ) : null}
            </section>
            <span id="fc-sec-send" />
            {record ? (
              <section className={`fc-bid-price fc-bid-step${reviewedSaved ? " is-done" : ""}`} data-hpd-smoke="fc-step-2">
                <h4>{reviewedSaved ? "✓" : "2"} · Review the package{reviewedSaved ? ` · filled at ${money2(reviewedSaved.price)}` : ""}</h4>
                <button type="button" className={`fc-bid-fill is-secondary${reviewedSaved ? " is-done" : ""}${busy === "Filling the bid package…" ? " hpd-sending" : ""}`} data-hpd-smoke="fc-bid-review" disabled={busy === "Filling the bid package…" || faxLocked || (leadNotReady && !reviewedSaved)} onClick={() => void review()}>
                  {busy === "Filling the bid package…" ? <><span className="hpd-spin" aria-hidden="true" /> Filling the package<span className="hpd-dots" /></> : leadNotReady && !faxLocked && !reviewedSaved ? `Put every rate on HPD's price list first (${leadPriced!.missing.length} to go)` : faxLocked ? `🔒 Package sent at ${money2(record.sentPrice || record.price)}` : reviewedSaved ? `✓ Package filled · ${money2(reviewedSaved.price)} · tap to refill` : revisedFrom(record) ? `Fill the revised package: ${money2(revisedFrom(record)!)} → ${money2(record.price)}${extraPages.length ? ` + ${extraPages.length} added page${extraPages.length === 1 ? "" : "s"}` : ""}` : `Fill the package at ${money2(record.price)}${extraPages.length ? ` + ${extraPages.length} added page${extraPages.length === 1 ? "" : "s"}` : ""}`}
                </button>
                <small className="fc-bid-note">Price on page 1, page 2 and the Work Description Form, plus your company details, signatures, date and the work description.{selected.lead ? " Then HPD's price list with your rates, line costs and totals." : ""}</small>
                {reviewedSaved ? (
                  <div className="fc-bid-done" data-hpd-smoke="fc-bid-done">
                    <b>✓ Package ready · {money2(reviewedSaved.price)}</b>
                    <a href={reviewedSaved.url} target="_blank" rel="noreferrer" data-hpd-smoke="fc-bid-open">Open to review</a>
                    <a href={reviewedSaved.url} download={reviewedSaved.name}>Save</a>
                    <button type="button" data-hpd-smoke="fc-bid-share" onClick={() => void share()}>Share</button>
                    {shareNote ? <small className="fc-bid-note" data-hpd-smoke="fc-bid-share-note">{shareNote}</small> : null}
                  </div>
                ) : null}
                <h4 className={step3Done ? `is-done is-${state}` : ""} data-hpd-smoke="fc-step-3">{step3Done ? (state === "confirmed" ? "✓" : state === "failed" ? "✗" : <span className="hpd-spin" aria-hidden="true" />) : "3"} · Send to HPD{step3Done ? (state === "confirmed" ? ` · fax confirmed ${money2(record.sentPrice || record.price)}` : state === "failed" ? " · fax failed" : ` · fax going through ${money2(record.sentPrice || record.price)}`) : ""}</h4>
                <button type="button" className={`fc-bid-fill is-send${step3Done && state === "confirmed" ? " is-done" : ""}${busy === "Sending the fax…" ? " hpd-sending" : ""}${armed === "send" ? " is-armed" : ""}`} data-hpd-smoke="fc-bid-send" disabled={faxLocked || !reviewedSaved || busy === "Sending the fax…"} onClick={() => void send("main")}>
                  {busy === "Sending the fax…" ? <><span className="hpd-spin" aria-hidden="true" /> Sending the fax to HPD<span className="hpd-dots" /></> : armed === "send" ? `✅ Tap again to send ${revisedFrom(record) ? "the REVISED bid" : "the bid"} at ${money2(record.price)} to HPD` : revisedFrom(record) ? "📠 Send revised bid to HPD" : state === "saved" ? "📠 Send bid by fax to HPD" : state === "failed" || state === "unconfirmed" ? "📠 Resend bid by fax" : state === "confirmed" ? "✓ Fax confirmed by HumbleFax · locked" : <><span className="hpd-spin" aria-hidden="true" /> Fax going through · send again</>}
                </button>
                {look ? (
                  <div className={`fc-bid-look${look.allGood ? " is-good" : " is-off"}`} data-hpd-smoke="fc-bid-look" role="status">
                    <b>{look.allGood ? "🔎 Second look: all good" : "🔎 Second look: check before sending"}</b>
                    <ul>{look.lines.map((l, i) => <li key={i} className={l.ok ? "is-ok" : "is-warn"} data-hpd-smoke="fc-bid-look-line">{l.ok ? "✓" : "⚠️"} {l.text}</li>)}</ul>
                  </div>
                ) : null}
                {armed === "send" ? <button type="button" className="fc-bid-link" data-hpd-smoke="fc-bid-send-cancel" onClick={() => setArmed("")}>Cancel, don&apos;t send</button> : null}
                {reviewedSaved || (record && record.status !== "saved") ? <FaxTracker packageReady={!!reviewedSaved} sending={busy === "Sending the fax…"} state={step3Done || record?.status !== "saved" ? state : "saved"} sentAt={record?.sentAt} confirmedAt={record?.confirmedAt} faxTo={record?.faxTo} error={/^Not sent/.test(busy) ? busy : ""} /> : null}
                {state === "failed" || state === "unconfirmed" ? (
                  <button type="button" className="fc-bid-fill is-send" data-hpd-smoke="fc-bid-resend" disabled={resending.current.has(record.omo) || busy === "Sending the fax…"} onClick={() => void resendFailed(record, nextLine(record), false)}>
                    🔁 Resend now to {FAX_LINES.find((l) => l.id === nextLine(record))!.label} at {money2(record.sentPrice || record.price)}
                  </button>
                ) : null}
                {state === "failed" || state === "unconfirmed" || (reviewedSaved && busy.startsWith("Not sent")) ? (
                  <div className="fc-bid-backup" data-hpd-smoke="fc-bid-backup">
                    <small>Didn&apos;t go through? Send to HPD&apos;s backup fax (HumbleFax):</small>
                    {FAX_LINES.filter((l) => l.id !== "main").map((l) => (
                      <button key={l.id} type="button" className="fc-bid-fill is-secondary" data-hpd-smoke={`fc-bid-send-${l.id}`} disabled={busy === "Sending the fax…"} onClick={() => void (reviewedSaved ? send(l.id) : resendFailed(record, l.id, false))}>
                        {armed === `send-${l.id}` ? `✅ Tap again to send to ${l.label}` : `📠 Send to backup ${l.label}`}
                      </button>
                    ))}
                  </div>
                ) : null}
                {busy.startsWith("Not sent") ? <p className="fc-bid-send-error" role="alert" data-hpd-smoke="fc-bid-send-error">❌ {busy}</p> : null}
                {busy.startsWith("Not sent") && /sign in|reconnect|google/i.test(busy) ? <ReconnectGoogle text="Reconnect Google, then tap Send again (you come straight back here)." /> : null}
                <small className="fc-bid-note">{reviewedSaved ? (armed === "send" ? (revisedFrom(record) ? `Old price ${money2(revisedFrom(record)!)} crossed out, new price ${money2(record.price)}; the cover asks HPD to disregard the old price.` : "This submits your bid to HPD's bid fax (212) 863-8655 through HumbleFax, with a cover sheet.") : "Goes to HPD's bid fax (212) 863-8655 through HumbleFax, with a cover sheet. Tap twice to send.") : "Fill and review the package first."}</small>
              </section>
            ) : null}
            {busy ? <p role="status" className="fc-bid-busy">{busy}</p> : null}
            {record ? (
              <section className="fc-bid-log" data-hpd-smoke="fc-bid-log">
                <h4>Bid history</h4>
                <ol>{bidHistory(record).map((e, i) => (
                  <li key={`${e.at}-${i}`}><time>{when(e.at)}</time><span>{e.what}</span></li>
                ))}</ol>
              </section>
            ) : null}
          </div>
          {/* Price, Save and Send always at hand at the bottom (owner, 22 Oct: "too many scrolls; when I enter the bid
              price, Save and Send should be right next to it"). Same steps and the same two-tap send as below. */}
          {/* 📤 30 Dec (owner: "it's not showing when in sending mode"): what is happening with this bid, big, above the price. */}
          {busy === "Sending the fax…" ? (
            <div className="fc-bid-sending is-sending" role="status" data-hpd-smoke="fc-bid-sending"><i aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M21 3L10 14" /><path d="M21 3l-7 18-4-7-7-4z" /></svg></i><div><b>Sending {selected.omo} to HPD…</b><small>{record ? `${money2(record.price)} · ` : ""}don&apos;t tap again</small></div></div>
          ) : sentLocked && state !== "failed" ? (
            <div className="fc-bid-sending is-sent" role="status" data-hpd-smoke="fc-bid-sending"><i aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 12.5l5 5L20 6.5" /></svg></i><div><b>{selected.omo} sent ✓</b><small>{busy.startsWith("Not sent: it already") ? "It already went before. Nothing was sent twice." : "Locked: it can't go twice"}</small></div></div>
          ) : null}
          <div className="fc-bid-quick" data-hpd-smoke="fc-bid-quick">
            {sentLocked ? (
              <p className={`fc-bid-quick-status is-${state}`} data-hpd-smoke="fc-bid-quick-status">
                {state === "confirmed" ? "✅" : state === "failed" ? "❌" : <span className="hpd-spin" aria-hidden="true" />} Sent {money2(record!.sentPrice || record!.price)} · {state === "confirmed" ? "HPD received it" : state === "failed" ? "fax failed: resend below" : "waiting for HPD to receive it"}
              </p>
            ) : (
              <>
                <label className="fc-bid-quick-price">
                  <span>$</span>
                  <input inputMode="decimal" aria-label="Bid price" data-hpd-smoke="fc-bid-quick-price" placeholder="Price" value={draft} onChange={(e) => setDraft(e.target.value)} />
                </label>
                <button type="button" className={`fc-bid-quick-save${step1Done ? " is-done" : ""}${armed === "high" ? " is-armed" : ""}`} data-hpd-smoke="fc-bid-quick-save" disabled={!(draftValue > 0) || (draftValue === record?.price && (reason.trim() || undefined) === record?.reason)} onClick={() => {
                  if (highPrice && draftValue !== record?.price && armed !== "high") { setArmed("high"); return; } // a high price takes a second tap
                  void savePrice();
                }}>
                  {armed === "high" && highPrice && draftValue !== record?.price ? "Tap again: high" : step1Done ? "✓ Saved" : "💾 Save"}
                </button>
                <button type="button" className={`fc-bid-quick-send${armed === "send" ? " is-armed" : ""}${busy === "Sending the fax…" || busy === "Filling the bid package…" ? " hpd-sending" : ""}`} data-hpd-smoke="fc-bid-quick-send" disabled={!step1Done || (leadNotReady && !reviewedSaved) || busy === "Sending the fax…" || busy === "Filling the bid package…"} onClick={() => { if (!reviewedSaved) void review(); else void send("main"); }}>
                  {busy === "Filling the bid package…" ? <><span className="hpd-spin" aria-hidden="true" /> Filling</>
                    : busy === "Sending the fax…" ? <><span className="hpd-spin" aria-hidden="true" /> Sending</>
                    : !step1Done ? "📠 Send" : !reviewedSaved ? "📄 Fill" : armed === "send" ? `✅ Tap again: send ${money2(record!.price)}` : "📠 Send"}
                </button>
              </>
            )}
            {!sentLocked && highPrice && draftValue !== record?.price ? <small className="fc-bid-quick-warn" data-hpd-smoke="fc-bid-quick-warn">⚠️ {money(draftValue)} will probably lose (best {money(highPrice.best)})</small> : null}
            {!sentLocked && busy.startsWith("Not sent") ? <small className="fc-bid-quick-warn" role="alert">❌ {busy}</small> : null}
          </div>
        </div>
      ) : (
        <>
        {pagesFor?.itbFile ? (
          <div className="fc-bid-pages-sheet" role="dialog" aria-label={`HPD's pages for ${pagesFor.omo}`} data-hpd-smoke="fc-bid-pages-sheet">
            <header>
              <button type="button" data-hpd-smoke="fc-bid-pages-close" onClick={() => setPagesFor(null)}>← Bids</button>
              <strong>{pagesFor.omo} · {pagesFor.address}</strong>
              <button type="button" className="is-go" data-hpd-smoke="fc-bid-pages-open" onClick={() => { const b = pagesFor; setPagesFor(null); openBid(b); }}>Price it →</button>
            </header>
            <div className="fc-bid-pages-body">
              <ItbPages pdfUrl={itbPdfUrl(pagesFor.itbFile)} pageCount={pagesFor.pages || 3} descPages={pagesFor.descPages} />
            </div>
          </div>
        ) : null}
        <aside className={`fc-bids-list is-${listSize}${listCollapsed ? " is-collapsed" : ""}${allOn && !pop ? " has-all" : ""}`} data-size={listSize} style={listRoom && !listCollapsed ? { height: `${Math.round(listSize === "full" ? listRoom : Math.min(listRoom - 60, Math.max(Math.min(340, listRoom * 0.8), listRoom * 0.6)))}px`, maxHeight: `${Math.round(listRoom)}px` } : undefined} aria-label="Invitations to bid" data-hpd-smoke="fc-bids-list">
          {allOn && !pop ? <AllBids bids={tiles} days={days} day={dayPick} onDay={(d) => { setWelcome(false); pickDay(d); }} room={Math.round((listRoom + 36) * 0.68)} small={typeof window !== "undefined" && window.innerHeight < 560} current={barOmo} view={barView} onCurrent={setBarOmo} onMore={() => { setBarView("bar"); setListSize("half"); }}
            onView={(v) => { setWelcome(false); setBarView(v); }} onHeight={(px) => { const first = !barHeight.current; barHeight.current = px; fitRef.current(first ? 0 : 0.6); }}
            onPick={(omo) => { const b = shownBids.find((x) => x.omo === omo); if (b && Number.isFinite(b.lat) && Number.isFinite(b.lng)) popOpenRef.current([omo]); else if (b) openBid(b); }} /> : null}
          {!(allOn && !pop) ? <button type="button" className="fc-bids-handle" data-hpd-smoke="fc-bids-collapse" aria-label={listSize === "full" ? "Make the list smaller" : "Show more of the list"}
            onClick={() => setListSize((v) => (v === "peek" ? "half" : v === "half" ? "full" : "half"))}
            onPointerDown={(e) => { dragRef.current = { y: e.clientY, size: listSize }; try { (e.currentTarget as HTMLButtonElement).setPointerCapture(e.pointerId); } catch { /* old browser */ } }}
            onPointerCancel={() => { dragRef.current = null; }}
            onPointerUp={(e) => {
              const d = dragRef.current; dragRef.current = null;
              if (!d || Math.abs(e.clientY - d.y) < 24) return; // a tap: onClick handles it
              e.preventDefault();
              const order = ["peek", "half", "full"] as const;
              const step = e.clientY < d.y ? 1 : -1;
              setListSize(order[Math.min(2, Math.max(0, order.indexOf(d.size) + step * (Math.abs(e.clientY - d.y) > 180 ? 2 : 1)))]);
              (e.currentTarget as HTMLButtonElement).dataset.dragged = "1";
            }}
            onClickCapture={(e) => { const t = e.currentTarget as HTMLButtonElement; if (t.dataset.dragged) { delete t.dataset.dragged; e.stopPropagation(); e.preventDefault(); } }}>
            <i className="fc-bids-grip" aria-hidden="true" />
            {listCollapsed ? `▲ ${list.length} invitation${list.length === 1 ? "" : "s"}${todayInfo.total ? ` · ${todayInfo.sent} of ${todayInfo.total} due today sent` : checklist.todo.length ? ` · ${checklist.todo.length} to bid` : ""}` : listSize === "half" ? "▲ Pull up for the whole list" : "▼ Smaller (see the map)"}
          </button> : null}
          {!listCollapsed ? <button type="button" className="fc-bids-tomap" data-hpd-smoke="fc-bids-peek" onClick={() => setListSize("peek")}>🗺 Map</button> : null}
          {(() => { const sentToday = Object.values(records).filter((r) => r.status !== "saved" && r.sentAt && NY_DAY.format(new Date(r.sentAt)) === today); const total = sentToday.reduce((a, r) => a + (r.sentPrice || r.price || 0), 0);
            return <p className="fc-bids-todayline" data-hpd-smoke="fc-bids-todayline">💵 Today: {sentToday.length} bid{sentToday.length === 1 ? "" : "s"} sent · {money2(total)} in sight</p>; })()}
          <div className="fc-bid-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === "open"} className={tab === "open" ? "is-active" : ""} onClick={() => setTab("open")}>Open ({shownBids.length})</button>
            <button type="button" role="tab" aria-selected={tab === "mine"} className={tab === "mine" ? "is-active" : ""} data-hpd-smoke="fc-bids-mine" onClick={() => { setTab("mine"); setListSize((v) => (v === "peek" ? "half" : v)); }}>Mine ({sentCount})</button>
            <button type="button" role="tab" aria-selected={tab === "stats"} className={tab === "stats" ? "is-active" : ""} data-hpd-smoke="fc-bids-stats" onClick={() => { setTab("stats"); setListSize("full"); }}>Stats</button>
            <button type="button" role="tab" aria-selected={tab === "history"} className={tab === "history" ? "is-active" : ""} data-hpd-smoke="fc-bids-history" onClick={() => { setTab("history"); setListSize((v) => (v === "peek" ? "half" : v)); }}>History</button>
          </div>
          {/* Today's checklist and the bidding session belong to Open (Mine / Stats / History start clean). */}
          {tab === "open" && checklist.rows.length ? (
            <section className={`fc-checklist${checklistOpen ? "" : " is-closed"}`} data-hpd-smoke="fc-checklist">
              <button type="button" className="fc-checklist-head" data-hpd-smoke="fc-checklist-toggle" aria-expanded={checklistOpen} onClick={() => setChecklistOpen((v) => { const next = !v; try { localStorage.setItem(`hpd-checklist-${today}`, next ? "open" : "closed"); } catch {} return next; })}>
                <b>☀️ Bid checklist · {checklist.sent} of {checklist.total} sent</b>
                <span>{checklist.todo.length ? `${checklist.todayLeft} due today, ${checklist.todo.length - checklist.todayLeft} tomorrow still to bid` : "everything due today and tomorrow is sent"}{checklist.missed ? ` · ${checklist.missed} past due without a bid` : ""}</span>
                <i className="fc-checklist-bar" aria-hidden="true"><i style={{ width: `${checklist.total ? Math.round((checklist.sent / checklist.total) * 100) : 0}%` }} /></i>
              </button>
              {sitting?.done ? (
                <p className="fc-sitting-summary" data-hpd-smoke="fc-sitting-summary">
                  {(() => {
                    const all = [...new Set(sitting.omos)];
                    const todo = new Set(checklist.todo.map((r) => r.omo));
                    const left = all.filter((o) => todo.has(o));
                    return <>🎯 Sitting done: {all.length - left.length} sent{left.length ? `, ${left.length} not bid (${left.join(", ")})` : ""}.</>;
                  })()}
                  <button type="button" onClick={() => setSitting(null)}>OK</button>
                </p>
              ) : null}
              {checklist.todo.length > 1 && !sitting ? (
                <button type="button" className="fc-sitting-start" data-hpd-smoke="fc-sitting-start" onClick={startSitting}>🎯 Bid all {checklist.todo.length} in a row · best price filled in</button>
              ) : null}
              {batchDone ? (
                <p className="fc-batch-done" data-hpd-smoke="fc-batch-done">📠 1 fax with {batchDone.omos.length} bids sent to HPD {batchDone.to}: {batchDone.omos.join(", ")}. Each is tracked on its own; HumbleFax&apos;s answer counts for all of them.
                  <button type="button" onClick={() => setBatchDone(null)}>OK</button>
                </p>
              ) : null}
              {(() => {
                // Saved, unsent, not a revision (a revised price goes in its own fax, with the old price crossed out).
                const ready = batchCandidates(checklist.rows).filter((r) => { const rec = records[r.omo]; return rec && !revisedFrom(rec) && (bids || []).some((b) => b.omo === r.omo); });
                if (ready.length < 2) return null;
                const picked = ready.filter((r) => !batchSkip.includes(r.omo)).slice(0, MAX_BATCH);
                const total = picked.reduce((sum, r) => sum + (records[r.omo]?.price || 0), 0);
                if (!batchOpen) return <button type="button" className="fc-batch-open" data-hpd-smoke="fc-batch-open" onClick={() => { setBatchOpen(true); setBatchArmed(false); setBatchBusy(""); }}>📠 Send {Math.min(ready.length, MAX_BATCH)} saved bids in one fax</button>;
                return (
                  <div className="fc-batch" data-hpd-smoke="fc-batch">
                    <b>📠 One fax to HPD {FAX_LINES[0].label}</b>
                    <small>A cover page lists every OMO and asks HPD to log each one under its own OMO. Then each bid&apos;s own package, in this order.</small>
                    <ul>{ready.map((r) => {
                      const on = !batchSkip.includes(r.omo) && picked.some((x) => x.omo === r.omo);
                      return (
                        <li key={r.omo} className={on ? "" : "is-off"}>
                          <label><input type="checkbox" data-hpd-smoke="fc-batch-pick" data-omo={r.omo} checked={on} disabled={!!batchBusy} onChange={() => { setBatchArmed(false); setBatchSkip((v) => (v.includes(r.omo) ? v.filter((o) => o !== r.omo) : [...v, r.omo])); }} />
                            <span><span><b>{r.omo}</b> · {money2(records[r.omo]?.price || 0)}</span><small>{r.address} · due {r.day === "today" ? "today" : "tomorrow"} {r.bidDueTime} · {timeLeft(r.minutesLeft)}</small></span></label>
                        </li>
                      );
                    })}</ul>
                    {ready.length > MAX_BATCH ? <small>Up to {MAX_BATCH} bids in one fax; the rest go in the next one.</small> : null}
                    {batchBusy ? <p className="fc-batch-busy" data-hpd-smoke="fc-batch-busy">{batchBusy}</p> : null}
                    <div className="fc-batch-actions">
                      <button type="button" className={`fc-batch-send${batchArmed ? " is-armed" : ""}`} data-hpd-smoke="fc-batch-send" disabled={picked.length < 2 || /^(Filling|Sending)/.test(batchBusy)} onClick={() => void sendBatch(picked)}>
                        {batchArmed ? `Tap again to fax ${picked.length} bids (${money2(total)} in all)` : picked.length < 2 ? "Pick at least 2 bids" : `Send 1 fax with ${picked.length} bids`}
                      </button>
                      <button type="button" className="fc-batch-cancel" data-hpd-smoke="fc-batch-cancel" disabled={/^(Filling|Sending)/.test(batchBusy)} onClick={() => { setBatchOpen(false); setBatchArmed(false); setBatchBusy(""); }}>Cancel</button>
                    </div>
                  </div>
                );
              })()}
              {checklistOpen ? (
                <div className="fc-cl-rows" role="list">
                  {checklist.rows.map((r) => {
                    const bid = (bids || []).find((b) => b.omo === r.omo);
                    const icon = r.state === "pending" ? <span className="hpd-spin" aria-hidden="true" /> : { "not-priced": "○", saved: "💾", pending: "", confirmed: "✓", failed: "!", past: "✕", "no-bid": "🚫" }[r.state];
                    const stateText = { "not-priced": "no price yet", saved: "price saved, not sent", pending: "fax going through", confirmed: "sent and confirmed", failed: "fax failed: resend", past: "past due, no bid", "no-bid": `no bid${noBids[r.omo]?.reason ? `: ${noBids[r.omo].reason}` : ""}` }[r.state];
                    return (
                      <div key={r.omo} role="listitem" className={`fc-cl-row is-${r.state}${urgency(r.minutesLeft, r.state === "pending" || r.state === "confirmed" || r.state === "no-bid") ? ` is-${urgency(r.minutesLeft, r.state === "pending" || r.state === "confirmed" || r.state === "no-bid")}` : ""}`} data-hpd-smoke="fc-checklist-row" data-omo={r.omo}>
                        <span className="fc-cl-icon" aria-hidden="true">{icon}</span>
                        <span className="fc-cl-main">
                          <b>{r.omo}{r.easy ? <em> · easy win</em> : null}</b>
                          <small>{r.address}{r.borough ? ` · ${r.borough}` : ""}</small>
                          <small>{r.day === "today" ? "Today" : "Tomorrow"} {r.bidDueTime}{earlyDeadline(r.bidDueTime) ? <em className="fc-cl-early"> early deadline</em> : null} · {timeLeft(r.minutesLeft)} · {stateText}</small>
                          {(() => {
                            const u = urgency(r.minutesLeft, r.state === "pending" || r.state === "confirmed" || r.state === "no-bid");
                            return u === "send-now" ? <small className="fc-cl-urgent" data-hpd-smoke="fc-cl-urgent">⚠️ Send now: a fax can take up to 25 min and HPD&apos;s line is busy before the deadline.</small>
                              : u === "too-late" ? <small className="fc-cl-urgent is-late" data-hpd-smoke="fc-cl-urgent">⛔ It may arrive too late: send it now and call HPD to say it&apos;s coming.</small> : null;
                          })()}
                        </span>
                        {bid && !bid.lead && (r.state === "saved" || r.state === "failed") && (records[r.omo]?.price || 0) > 0 ? (
                          <button type="button" className="is-primary" data-hpd-smoke="fc-checklist-send" onClick={() => void sendFromList(r.omo)}>{rowArm === r.omo ? "Tap again to send" : r.state === "failed" ? "🔁 Resend now" : `📤 Send ${money(records[r.omo].price)}`}</button>
                        ) : null}
                        {bid && (r.state === "not-priced" || r.state === "saved" || r.state === "failed") ? (
                          <button type="button" data-hpd-smoke="fc-checklist-bid" onClick={() => openFromChecklist(r.omo)}>{r.state === "not-priced" && r.best ? <>Bid {money(r.best)}<small>wins ~{Math.round((r.chance || 0) * 100)}%</small></> : r.state === "failed" ? "Resend" : "Review & send"}</button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </section>
          ) : null}
          {tab !== "open" ? null : sessionOn ? (
            <div className={`fc-session${todayInfo.allDone ? " is-done" : ""}`} data-hpd-smoke="fc-session">
              <div className="fc-session-head">
                <b>{todayInfo.allDone ? "✓ All bids due today sent and confirmed" : "Bidding session on"}</b>
                <button type="button" onClick={() => void endSession()}>End</button>
              </div>
              <p data-hpd-smoke="fc-session-count"><b>{todayInfo.sent} of {todayInfo.total}</b> due today sent · <b>{todayInfo.confirmed}</b> confirmed{todayInfo.pending ? ` · ${todayInfo.pending} going through` : ""}{todayInfo.failed ? ` · ${todayInfo.failed} failed` : ""}</p>
              {todayInfo.notSent.length ? (
                <ul className="fc-session-alerts" data-hpd-smoke="fc-session-alerts">{todayInfo.notSent.map((r) => (
                  <li key={r.omo}><button type="button" onClick={() => { const b = list.find((x) => x.omo === r.omo); if (b) goToBid(b); }}>⚠ <b>{r.omo}</b> due {r.bidDueTime} · {leftText(r.minutesLeft)} · {r.state === "failed" ? "fax FAILED: resend" : r.state === "saved" ? "price saved, not sent" : "not priced yet"}</button></li>
                ))}</ul>
              ) : null}
            </div>
          ) : todayInfo.total ? (
            <button type="button" className="fc-session-start" data-hpd-smoke="fc-session-start" onClick={() => void startSession()}>
              ▶ Start bidding · {todayInfo.total} due today{todayInfo.notSent.length ? ` · ${todayInfo.notSent.length} not sent` : " · all sent"}
            </button>
          ) : null}
          {tab === "open" ? (
            bids === null ? <Skeleton rows={4} label="Loading invitations" /> : shownBids.length ? (
              <>
              {(() => { const open = shownBids.filter((x) => !currentRecord(x, records)?.sentAt && !noBidOf(x)); const priced = open.map(predictFor).filter((p) => p?.sure); return priced.length ? <p className="fc-bar-total" data-hpd-smoke="fc-bar-total">If you win the {priced.length} with a price<b>{money(priced.reduce((n, p) => n + p!.price, 0))}</b></p> : null; })()}
              <ol className="fc-bars">{shownBids.map((bid) => {
                const due = dueWhen(bid);
                const b = badge(currentRecord(bid, records));
                const again = earlierRounds(bid, records)[0];
                const ew = stats && !currentRecord(bid, records) ? easyWin(bid.description, stats.workPrices) : null;
                const look = barLook(bid);
                return (
                  <li key={bid.omo}>
                    <button type="button" className={`fc-bar-row is-${look.tone}`} data-hpd-smoke="fc-bid-row" onClick={() => goToBid(bid)}>
                      <i className="fc-bar-fill" aria-hidden="true" style={{ width: `${look.fill}%` }} />
                      <span className="fc-bar-main">
                        <span className="fc-bar-addr">{bid.address}{bid.borough ? ` · ${bid.borough}` : ""}</span>
                      {(() => { const sm = rowSummary.get(bid.omo); if (!sm?.lines.length) return null; const mp = calcPrice(sm, rates, calcContext(sm, readScope(bid.description).tasks, bid.borough || "")); return <span className="fc-bid-sum" data-hpd-smoke="fc-bid-sum">📋 {sm.lines.map(lineText).join(" + ")}{mp.complete ? <b data-hpd-smoke="fc-bid-row-mine"> · 🧮 My price {money(mp.total)}</b> : null}</span>; })()}
                      <span className="fc-bid-row"><span className="fc-bid-row-ico" title={jobIcon(bid.description || "").label} data-icon={jobIcon(bid.description || "").icon} data-hpd-smoke="fc-bid-row-ico" dangerouslySetInnerHTML={{ __html: jobPictureSvg(jobIcon(bid.description || "").picture, 28) }} /><b>{bid.omo}</b> <span className={`fc-bid-chip is-${due.tone}`}>{dueLabel(bid)}</span>{b ? <span className={`fc-bid-chip is-${b.tone}`} data-hpd-smoke="fc-bid-badge">{b.text}</span> : null}{noBidOf(bid) && !b ? <span className="fc-bid-chip is-nobid" data-hpd-smoke="fc-bid-nobid-chip">🚫 No bid</span> : null}{again ? <span className="fc-bid-chip is-again" data-hpd-smoke="fc-bid-again-chip">🔁 bid before · {money(again.price)}</span> : null}{bid.kind === "lead" ? <span className="fc-bid-chip is-lead" data-hpd-smoke="fc-bid-lead-chip">☣️ Lead · 2 papers</span> : highPriceKind(bid.description || "") ? <span className="fc-bid-chip is-lead" data-hpd-smoke="fc-bid-highprice-chip">💲 High price · {highPriceKind(bid.description || "") === "lead" ? "lead" : "AEP"}</span> : null}{ew ? <span className="fc-bid-chip is-easy" data-hpd-smoke="fc-bid-easy-chip">Easy win · ~{money(ew.suggested)}</span> : null}</span>
                        <small>{due.text}</small>
                      </span>
                      <span className="fc-bar-side" data-hpd-smoke="fc-bid-predict"><b>{look.price}</b><small>{look.word}</small></span>
                    </button>
                    {bid.itbFile ? (
                      <button type="button" className="fc-bid-pages-btn" data-hpd-smoke="fc-bid-pages-btn" aria-label={`HPD's pages for ${bid.omo}`} onClick={() => setPagesFor(bid)}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {thumbs[bid.omo] ? <img src={thumbs[bid.omo]} alt="" data-hpd-smoke="fc-bid-thumb" /> : <span aria-hidden="true">📄</span>}
                        <small>Pages</small>
                      </button>
                    ) : null}
                  </li>
                );
              })}</ol>
              </>
            ) : <p>{list.length ? "No invitations due that day. Pick another day above." : "No open invitations right now. New ones are read through the day (8 AM to 9 PM)."}</p>
          ) : tab === "stats" ? (
            <>
              <div className="fc-stats-pages" role="tablist" data-hpd-smoke="fc-stats-pages">
                {([["mine", "📊 My bids"], ["progress", "📈 Progress"], ["prices", "🏆 Wins & prices"], ["costs", "🧾 Costs & rates"]] as const).map(([k, label]) => (
                  <button key={k} type="button" role="tab" aria-selected={statsPage === k} className={statsPage === k ? "is-on" : ""} data-hpd-smoke={`fc-stats-sub-${k}`} onClick={() => setStatsPage(k)}>{label}</button>
                ))}
              </div>
              {statsPage === "mine" ? (() => {
                // The first day with bids still to send: today, tomorrow or the day after.
                const left = (d: string) => list.filter((b) => b.bidDue === d && !noBidOf(b) && !["sent", "confirmed"].includes(currentRecord(b, records)?.status || ""));
                const n = dayKeys.findIndex((d) => left(d).length > 0);
                return <MyBids stats={stats} loading={market === null} due={n < 0 ? null : { count: left(dayKeys[n]).length, label: ["today", "tomorrow", "in 2 days"][n] }} onStart={() => { setDayPick(dayKeys[n]); setTab("open"); goToBid(left(dayKeys[n])[0]); }} />;
              })() : null}
              {statsPage === "progress" ? <BidProgress bids={list} mine={mine} awarded={awarded} today={today} rate={rate} /> : null}
              {statsPage === "costs" ? (
              <section className="fc-stats-block fc-floors" data-hpd-smoke="fc-floors">
                <h4>🧾 Your costs</h4>
                <p className="fc-stats-note">What each kind of work costs you (materials and labor), counted the same way as the price. The calculator shows your profit on every bid.</p>
                <div className="fc-costs" data-hpd-smoke="fc-costs">
                  {COST_ITEMS.map((it) => {
                    const c = costs[it.key];
                    const e = costEdit[it.key] || { material: c ? String(c.material || "") : "", labor: c ? String(c.labor || "") : "" };
                    const save = (next: { material: string; labor: string }) => { const m = Number(next.material.replace(/[^0-9.]/g, "")) || 0, l = Number(next.labor.replace(/[^0-9.]/g, "")) || 0; setCosts(saveCost(it.key, m || l ? { material: m, labor: l } : null)); };
                    return (
                      <div key={it.key} className="fc-cost-row" data-hpd-smoke="fc-cost-row" data-key={it.key}>
                        <span><b>{it.label}</b><small>{it.unit}{it.note ? ` · ${it.note}` : ""}</small></span>
                        <label>Materials $<input inputMode="decimal" aria-label={`Materials ${it.unit} for ${it.label}`} data-hpd-smoke="fc-cost-material" value={e.material} onChange={(ev) => setCostEdit((x) => ({ ...x, [it.key]: { ...e, material: ev.target.value } }))} onBlur={() => save(e)} /></label>
                        <label>Labor $<input inputMode="decimal" aria-label={`Labor ${it.unit} for ${it.label}`} data-hpd-smoke="fc-cost-labor" value={e.labor} onChange={(ev) => setCostEdit((x) => ({ ...x, [it.key]: { ...e, labor: ev.target.value } }))} onBlur={() => save(e)} /></label>
                      </div>
                    );
                  })}
                </div>
                <PaidProfit jobs={marketJobs} costs={costs} rates={rates} />
                <h4>Your rates</h4>
                {Object.keys(rates).length ? (
                  <ul data-hpd-smoke="fc-rates-list">{Object.entries(rates).sort((x, y) => x[0].localeCompare(y[0])).map(([key, amount]) => (
                    <li key={key}><span>{key.replace(/-/g, " ")}</span><b>{money2(amount).replace(".00", "")} {unitWord(unitOf(key))}</b><button type="button" data-hpd-smoke="fc-rates-remove" onClick={() => setRates(saveRate(key, null))}>Remove</button></li>
                  ))}</ul>
                ) : <p className="fc-stats-note">None yet. On a bid, tap a line under &quot;My price&quot; to set what you charge (per sq ft, per door, each part).</p>}
                <h4>Your minimums</h4>
                {Object.keys(floors).length ? (
                  <ul>{Object.entries(floors).sort((x, y) => x[0].localeCompare(y[0])).map(([kind, amount]) => (
                    <li key={kind}><span>{kind}</span><b>{money(amount)}</b><button type="button" data-hpd-smoke="fc-floors-remove" onClick={() => setFloors(saveFloor(kind, null))}>Remove</button></li>
                  ))}</ul>
                ) : <p className="fc-stats-note">None yet. Open a bid and tap &quot;Set my minimum&quot; under the best price: the least you&apos;ll take for that kind of work. The best price never goes below it.</p>}
                <p className={`fc-pricing-sync is-${pricingSync || "wait"}`} data-hpd-smoke="fc-pricing-sync">{pricingSync === "on" ? "☁️ Costs, rates and minimums are the same on your phone and computer (kept in your own Google Drive)." : pricingSync === "off" ? "📱 Kept on this device only: connect Google (Storage page) to have them on your phone and computer too." : "Checking your other devices…"}</p>
              </section>
              ) : null}
              {statsPage === "prices" ? <BidStatsView stats={stats} loading={market === null} jobs={marketJobs} learned={learned} /> : null}
            </>
          ) : tab === "history" ? (
            <JobHistory jobs={marketJobs} loading={market === null} />
          ) : (
            <div data-hpd-smoke="fc-my-bids">
              {(() => {
                const res = mine.filter((r) => r.status !== "saved").map((r) => ({ r, res: bidResult(r, awarded, today, marketAwards).result }));
                const counts = [
                  ["Won", res.filter((x) => x.res === "won").length, "is-won"],
                  ["Lost", res.filter((x) => x.res === "lost").length, "is-lost"],
                  ["Waiting on HPD", res.filter((x) => x.res === "pending").length, "is-wait"],
                  ["Price saved, not sent", mine.filter((r) => r.status === "saved").length, "is-saved"],
                ] as const;
                const maxC = Math.max(1, ...counts.map((c) => c[1]));
                const weekStart = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
                const weeks = Array.from({ length: 8 }, (_, i) => weekStart(Date.now()) - (7 - i) * 7 * 86400000);
                const perWeek = weeks.map((w) => ({ w, n: mine.filter((r) => r.sentAt && weekStart(Date.parse(r.sentAt)) === w).length, won: mine.filter((r) => r.sentAt && weekStart(Date.parse(r.sentAt)) === w && awarded.has(r.omo)).length }));
                const maxW = Math.max(1, ...perWeek.map((x) => x.n));
                return (
                  <section className="fc-mine-charts" data-hpd-smoke="fc-mine-charts">
                    <b>Your bids by result</b>
                    <ul className="fc-hbars">{counts.map(([label, n, cls]) => (
                      <li key={label} className={cls}><span>{label}</span><i style={{ width: `${(n / maxC) * 100}%` }} /><b>{n}</b></li>
                    ))}</ul>
                    <b>Bids sent per week</b>
                    <div className="fc-vbars" data-hpd-smoke="fc-mine-weeks">{perWeek.map((x) => (
                      <div key={x.w} title={`${x.n} sent, ${x.won} won`}>
                        <small>{x.n || ""}</small>
                        <i style={{ height: `${(x.n / maxW) * 100}%` }}>{x.won ? <em style={{ height: `${(x.won / Math.max(1, x.n)) * 100}%` }} /> : null}</i>
                        <span>{new Date(x.w).toLocaleDateString("en-US", { month: "numeric", day: "numeric" })}</span>
                      </div>
                    ))}</div>
                    <small className="fc-progress-legend"><i className="is-sent" /> sent <i className="is-won" /> won (part of the bar)</small>
                  </section>
                );
              })()}
              <p className="fc-bid-rate">{rate.decided ? `Won ${rate.won} of ${rate.decided} decided (${rate.percent}%)` : "No results yet"} · {rate.sent} sent{mine.length > sentCount ? ` · ${mine.length - sentCount} saved, not sent` : ""}</p>
              <ol>{mine.map((rec) => {
                const res = bidResult(rec, awarded, today, marketAwards);
                const yourPrice = rec.sentPrice || rec.price;
                const fax = faxState(rec);
                // Past bids open on the map too, to look at, revise or resend (10 Nov).
                const openBidData = list.find((b) => b.omo === rec.omo) || pastBids.find((b) => b.omo === rec.omo);
                return (
                  <li key={rec.omo}>
                    <button type="button" data-hpd-smoke="fc-my-bid" onClick={() => (openBidData ? openBid(openBidData) : setOpenRecord((o) => (o === rec.omo ? "" : rec.omo)))}>
                      <span className="fc-bid-row"><b>{rec.omo}</b> <span className="fc-bid-chip">{money2(rec.sentPrice || rec.price)}</span>
                        {rec.status === "saved" ? <span className="fc-bid-chip is-saved">saved, not sent</span>
                          : <span className={`fc-bid-chip is-${res.result === "won" ? "sent" : res.result === "lost" ? "past" : "later"}`}>{res.result === "won" ? `Won · awarded ${money(res.amount || 0)}` : res.result === "lost" ? (res.winningPrice ? `Lost · won at ${money(res.winningPrice)}` : "Not awarded") : "Awaiting award"}</span>}
                      </span>
                      <span>{rec.address}{rec.borough ? ` · ${rec.borough}` : ""}</span>
                      <small>Due {dueLabel(rec)}{rec.status !== "saved" ? ` · ${FAX_TEXT[fax as keyof typeof FAX_TEXT]}` : ""}{rec.sentAt && rec.status !== "saved" ? ` · sent ${when(rec.sentAt)}` : ""}{rec.revisions?.length ? ` · revised ${rec.revisions.length}x` : ""}</small>
                      {res.winningPrice && yourPrice > res.winningPrice ? <small className="fc-bid-lost" data-hpd-smoke="fc-bid-lost-by">You bid {money(yourPrice)}: {money(yourPrice - res.winningPrice)} ({Math.round(((yourPrice - res.winningPrice) / res.winningPrice) * 100)}%) above the winning price</small> : null}
                    </button>
                    {openRecord === rec.omo ? (
                      <div className="fc-my-bid-detail" data-hpd-smoke="fc-my-bid-detail">
                        <BidTimeline record={rec} />
                        <ol className="fc-my-bid-log">{bidHistory(rec).map((e, i) => <li key={`${e.at}-${i}`}><time>{when(e.at)}</time> <span>{e.what}</span></li>)}</ol>
                      </div>
                    ) : null}
                  </li>
                );
              })}</ol>
              {!mine.length ? <p>No bids yet. Save a price on an invitation to start.</p> : null}
            </div>
          )}
        </aside>
        </>
      )}
    </>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const ADVICE = { raise: "Raise your price", lower: "Others win cheaper", ok: "", few: "" } as const;

function GroupTable({ title, rows, smoke }: { title: string; rows: Group[]; smoke: string }) {
  return (
    <section className="fc-stats-block" data-hpd-smoke={smoke}>
      <h4>{title}</h4>
      <table>
        <thead><tr><th></th><th>Won</th><th>You</th><th>Others</th><th>90 days</th></tr></thead>
        <tbody>{rows.map((g) => (
          <tr key={g.name} className={`is-${g.advice}`}>
            <th>{g.name}{ADVICE[g.advice] ? <em>{ADVICE[g.advice]}</em> : null}</th>
            <td>{g.won}/{g.invitations}<small>{pct(g.winRate)}</small></td>
            <td>{g.yourPrice ? money(g.yourPrice) : "–"}</td>
            <td>{g.othersPrice ? money(g.othersPrice) : "–"}</td>
            <td className={g.change == null ? "" : g.change > 0 ? "is-up" : g.change < 0 ? "is-down" : ""}>{g.change == null ? "–" : `${g.change > 0 ? "▲" : g.change < 0 ? "▼" : ""}${Math.abs(g.change)}%`}</td>
          </tr>
        ))}</tbody>
      </table>
    </section>
  );
}

// Bid stats: every invitation HPD awarded, yours or not, with the winning price (NYC Open Data).
// Daily progress (owner, 19 Oct: "I need stats of daily progress"): today at a glance, then the last 7 days.
function BidProgress({ bids, mine, awarded, today, rate }: { bids: UpcomingBid[]; mine: BidRecord[]; awarded: Map<string, number>; today: string; rate: { won: number; decided: number; percent: number; sent: number } }) {
  const NY = (t: number | string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(t));
  const dueToday = bids.filter((b) => b.bidDue === today);
  const recToday = (omo: string) => mine.find((r) => r.omo === omo && r.bidDue === today);
  const t = {
    due: dueToday.length,
    priced: dueToday.filter((b) => recToday(b.omo)).length,
    sent: dueToday.filter((b) => { const r = recToday(b.omo); return r && r.status !== "saved"; }).length,
    confirmed: dueToday.filter((b) => recToday(b.omo)?.status === "confirmed").length,
    failed: dueToday.filter((b) => recToday(b.omo)?.status === "failed").length,
  };
  const left = t.due - t.sent;
  const days = Array.from({ length: 7 }, (_, i) => NY(Date.now() - i * 86400000));
  const rows = days.map((d) => {
    const sent = mine.filter((r) => r.sentAt && NY(r.sentAt) === d);
    return {
      day: d,
      received: bids.filter((b) => b.receivedAt && NY(b.receivedAt) === d).length,
      sent: sent.length,
      confirmed: sent.filter((r) => r.status === "confirmed").length,
      failed: sent.filter((r) => r.status === "failed").length,
      won: sent.filter((r) => awarded.has(r.omo)).length,
      value: sent.reduce((a, r) => a + (r.sentPrice || r.price || 0), 0),
    };
  });
  const max = Math.max(1, ...rows.map((r) => Math.max(r.sent, r.received)));
  const week = rows.reduce((a, r) => ({ sent: a.sent + r.sent, won: a.won + r.won, value: a.value + r.value, received: a.received + r.received }), { sent: 0, won: 0, value: 0, received: 0 });
  const label = (d: string) => (d === today ? "Today" : new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "numeric", day: "numeric" }));
  return (
    <section className="fc-progress" data-hpd-smoke="fc-progress">
      <div className="fc-progress-today" data-hpd-smoke="fc-progress-today">
        <b>Today · {t.due} due</b>
        <div className="fc-progress-bar" aria-label={`${t.sent} of ${t.due} sent`}><span style={{ width: `${t.due ? Math.round((t.sent / t.due) * 100) : 0}%` }} /></div>
        <div className="fc-progress-tiles">
          <span><b>{t.priced}</b>priced</span>
          <span className="is-sent"><b>{t.sent}</b>sent</span>
          <span className="is-ok"><b>{t.confirmed}</b>confirmed</span>
          <span className={t.failed ? "is-bad" : ""}><b>{t.failed}</b>failed</span>
          <span className={left ? "is-left" : "is-ok"}><b>{left}</b>to go</span>
        </div>
      </div>
      <div className="fc-progress-week" data-hpd-smoke="fc-progress-week">
        <b>Last 7 days</b>
        <div className="fc-progress-tiles">
          <span><b>{week.received}</b>received</span>
          <span className="is-sent"><b>{week.sent}</b>sent</span>
          <span className="is-ok"><b>{week.won}</b>won</span>
          <span><b>${Math.round(week.value).toLocaleString("en-US")}</b>bid</span>
        </div>
        <ol className="fc-progress-days">
          {rows.map((r) => (
            <li key={r.day} data-hpd-smoke="fc-progress-day">
              <span className="fc-progress-day">{label(r.day)}</span>
              <span className="fc-progress-bars">
                <i className="is-recv" style={{ width: `${(r.received / max) * 100}%` }} title={`${r.received} received`} />
                <i className="is-sent" style={{ width: `${(r.sent / max) * 100}%` }} title={`${r.sent} sent`} />
              </span>
              <small>{r.received} in · {r.sent} sent{r.confirmed ? ` · ${r.confirmed} ✓` : ""}{r.failed ? ` · ${r.failed} ✗` : ""}{r.won ? ` · ${r.won} won` : ""}</small>
            </li>
          ))}
        </ol>
        <small className="fc-progress-legend"><i className="is-recv" /> received <i className="is-sent" /> sent</small>
      </div>
      <p className="fc-stats-note" data-hpd-smoke="fc-progress-rate">{rate.decided ? `All time: won ${rate.won} of ${rate.decided} decided (${rate.percent}%) · ${rate.sent} sent.` : `${rate.sent} sent so far; results come as HPD awards them.`}</p>
    </section>
  );
}

function BidStatsView({ stats, loading, jobs, learned }: { stats: ReturnType<typeof bidStats> | null; loading: boolean; jobs: MarketJob[]; learned: Map<string, { price: number; omo: string }[]> }) {
  if (!stats) return <p>{loading ? "Loading bid history…" : "No award history yet."}</p>;
  const o = stats.overall;
  return (
    <div className="fc-stats" data-hpd-smoke="fc-bid-stats">
      <div className="fc-stats-tiles">
        <div><b>{o.won} / {o.invitations}</b><small>invitations won ({pct(o.winRate)})</small></div>
        <div><b>{pct(stats.last90.winRate)}</b><small>last 90 days ({stats.last90.won}/{stats.last90.invitations})</small></div>
        <div><b>{money(o.moneyWon)}</b><small>you won</small></div>
        <div><b>{money(o.moneyLost)}</b><small>went to other contractors</small></div>
      </div>
      <SentBidStats />
      <p className="fc-stats-note">From {o.invitations.toLocaleString()} invitations you received that HPD awarded, with the price each was won at (NYC Open Data, updated nightly). &quot;You&quot; is your typical winning price, &quot;Others&quot; other contractors&apos; typical winning price. Won counts every invitation received, including ones you didn&apos;t bid on.</p>
      {stats.moves.length ? (
        <section className="fc-stats-block" data-hpd-smoke="fc-stats-moves">
          <h4>Where to change your price</h4>
          <ul className="fc-stats-moves">{stats.moves.map((g) => (
            <li key={g.name} className={`is-${g.advice}`}>
              <b>{g.advice === "raise" ? "▲ Raise" : "▼ Sharpen"} · {g.name}</b>
              <span>{g.advice === "raise"
                ? `Your wins here were ${Math.round((1 - (g.under || 1)) * 100)}% under what other contractors won the same work for (${g.won} of ${g.invitations} won). You can charge more and still come in under them.`
                : `You won ${g.won} of ${g.invitations}. Winners came in about ${Math.round((1 - (g.beaten || 1)) * 100)}% under your usual price for the same work${g.change != null ? `; prices here ${g.change > 0 ? "up" : "down"} ${Math.abs(g.change)}% lately` : ""}. Sharpen your price to win more.`}</span>
            </li>
          ))}</ul>
        </section>
      ) : null}
      <section className="fc-stats-block" data-hpd-smoke="fc-stats-months">
        <h4>Your win rate by month</h4>
        <table className="fc-month-table">
          <thead><tr><th>Month</th><th>Won</th><th>Rate</th><th>You won</th></tr></thead>
          <tbody>{stats.byMonth.slice(0, 15).map((m) => (
            <tr key={m.month} className={m.winRate < 0.2 ? "is-low" : m.winRate >= 0.3 ? "is-high" : ""}>
              <th>{new Date(`${m.month}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" })}</th>
              <td>{m.won} of {m.invitations}</td>
              <td className="fc-rate-cell"><b>{Math.round(m.winRate * 100)}%</b><i className="fc-rate-bar" style={{ width: `${Math.min(100, Math.round(m.winRate * 100) * 2)}%` }} /></td>
              <td>{money(m.moneyWon)}</td>
            </tr>
          ))}</tbody>
        </table>
        <p className="fc-stats-note">By award month: invitations you received that HPD awarded, and how many you won (from your award emails).</p>
      </section>
      <ShouldHaveBid stats={stats} />
      <PriceList rows={stats.priceList} jobs={jobs} learned={learned} />
      <GroupTable title="By kind of work" rows={stats.byTrade} smoke="fc-stats-trade" />
      <GroupTable title="By borough" rows={stats.byBoro} smoke="fc-stats-boro" />
      <GroupTable title="By neighborhood (8+ invitations)" rows={stats.byArea.slice(0, 25)} smoke="fc-stats-area" />
      <section className="fc-stats-block" data-hpd-smoke="fc-stats-losses">
        <h4>Recent jobs won by others</h4>
        <ol className="fc-stats-losses">{stats.losses.map((l) => (
          <li key={l.omo}><b>{l.omo} · {money(l.amount)}</b><span>{l.address}{l.area ? ` · ${l.area}` : ""}</span><small>{l.trade} · awarded {l.awardDate.slice(5, 7)}/{l.awardDate.slice(8, 10)}</small></li>
        ))}</ol>
      </section>
    </div>
  );
}

// Where this bid stands, with the time of each step (kept with the bid): price saved, package filled,
// sent to HPD, confirmed by HumbleFax.
function BidTimeline({ record }: { record?: BidRecord | null }) {
  const at = (v?: string) => (v ? new Date(v).toLocaleString("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");
  const sent = record && record.status !== "saved" ? record.sentAt : undefined;
  const failed = record?.status === "failed";
  const steps: { label: string; when: string; done: boolean; bad?: boolean }[] = [
    { label: record ? `Price ${money2(record.price)}` : "Price", when: at(record?.savedAt), done: !!record },
    { label: "Package filled", when: record?.filledAt && record.filledPrice === record.price ? at(record.filledAt) : "", done: !!record?.filledAt && record.filledPrice === record.price },
    { label: failed ? "Fax failed" : "Sent to HPD", when: at(sent), done: !!sent, bad: failed },
    { label: "Confirmed", when: at(record?.confirmedAt), done: !!record?.confirmedAt && !failed },
  ];
  return (
    <ol className="fc-bid-timeline" data-hpd-smoke="fc-bid-timeline">
      {steps.map((st) => (
        <li key={st.label} className={st.bad ? "is-bad" : st.done ? "is-done" : ""}>
          <b>{st.bad ? "✗" : st.done ? "✓" : "○"} {st.label}</b>
          <small>{st.when || "not yet"}</small>
        </li>
      ))}
    </ol>
  );
}

// One tap to reconnect Google (sending the fax uses your Gmail); comes back to the invitations afterwards.
function ReconnectGoogle({ text }: { text: string }) {
  return (
    <form className="fc-reconnect" method="post" action="/api/drive/start?back=%2Fmap%2F%3Fbids%3D1" data-hpd-smoke="fc-reconnect-google">
      <span>⚠️ {text}</span>
      <button type="submit">Reconnect Google</button>
    </form>
  );
}

// HPD writes the description as one long line: start each numbered item ("1)", "2-", "3.") on its own
// line. Every word stays exactly as HPD wrote it.
export function readableDescription(text: string) {
  return text
    .replace(/\s+(?=\d{1,2}\s?\)\s)/g, "\n")
    .replace(/\s+(?=\d{1,2}\s?[-.]\s(?=[A-Za-z]))/g, "\n")
    .replace(/\s+(?=\*[A-Za-z])/g, "\n") // HPD's standard *NOTES* on their own line
    .replace(/\s+(?=NYC HPD EMERGENCY OPERATIONS)/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

// The price HPD already has, when a new one has been saved since: the revised package crosses it out.
function revisedFrom(record?: BidRecord) {
  if (!record) return undefined;
  const sent = record.status !== "saved" ? record.sentPrice : record.priorPrice;
  return sent && sent > 0 && sent !== record.price ? sent : undefined;
}

// Jobs awarded to someone else in the last 90 days for more than your usual price for that exact work.
function ShouldHaveBid({ stats }: { stats: ReturnType<typeof bidStats> }) {
  const [all, setAll] = useState(false);
  const rows = all ? stats.shouldHaveBid : stats.shouldHaveBid.slice(0, 15);
  if (!stats.shouldHaveBid.length) return null;
  return (
    <section className="fc-stats-block" data-hpd-smoke="fc-stats-should">
      <h4>Should have bid · last 90 days</h4>
      <p className="fc-stats-note"><b>{stats.shouldHaveBid.length} jobs</b> went to other contractors for more than you usually charge for that exact work: <b>{money(stats.shouldHaveBidTotal)}</b> at your usual prices. Each is a real award from HPD&apos;s data.</p>
      <ol className="fc-stats-losses">{rows.map((j) => (
        <li key={j.omo}>
          <b>{j.omo} · won at {money(j.amount)} · your usual {money(j.yours)}</b>
          <span>{j.address}{j.area ? ` · ${j.area}` : ""}</span>
          <small>{j.work} · awarded {j.awardDate.slice(5, 7)}/{j.awardDate.slice(8, 10)}/{j.awardDate.slice(2, 4)} · your usual is from {j.yoursN} of your wins</small>
        </li>
      ))}</ol>
      {stats.shouldHaveBid.length > 15 ? <button type="button" className="fc-bid-link" onClick={() => setAll((v) => !v)}>{all ? "Show fewer" : `Show all ${stats.shouldHaveBid.length}`}</button> : null}
    </section>
  );
}

// Your usual price next to what other contractors won the same work for, with a suggested price and how
// many of the recent winners it would have beaten.
function PriceList({ rows, jobs, learned }: { rows: WorkPrice[]; jobs: MarketJob[]; learned: Map<string, { price: number; omo: string }[]> }) {
  const [openKey, setOpenKey] = useState("");
  if (!rows.length) return null;
  return (
    <section className="fc-stats-block" data-hpd-smoke="fc-stats-prices">
      <h4>Your prices vs the market</h4>
      <p className="fc-stats-note">Same work, same size. &quot;Winners&quot; = other contractors&apos; typical winning price in the last 12 months. &quot;Suggested&quot; = 10% under that, never below your usual. &quot;Beats&quot; = how many of those winning prices the suggested price is under.</p>
      <table className="fc-price-list">
        <thead><tr><th>Work</th><th>You</th><th>Winners</th><th>Suggested</th></tr></thead>
        <tbody>{rows.map((p) => {
          const b = beats(p, p.suggested);
          return (
            <Fragment key={p.key}>
            <tr className={`${p.suggested > p.yours ? "is-raise" : ""} is-tappable${openKey === p.key ? " is-open" : ""}`} data-hpd-smoke="fc-price-row" onClick={() => setOpenKey(openKey === p.key ? "" : p.key)}>
              <th>{p.label}<em className="fc-price-more">{openKey === p.key ? "▲ hide history" : "▼ price history"}</em></th>
              <td>{money(p.yours)}<small>{p.yoursN} wins</small>{learned.get(p.key)?.length ? <small className="fc-price-mine" data-hpd-smoke="fc-price-mine">your last bid {money(learned.get(p.key)![0].price)}</small> : null}</td>
              <td>{money(p.others)}<small>{p.othersN} jobs</small></td>
              <td><b>{money(p.suggested)}</b><small>beats {b.n}/{b.of}</small></td>
            </tr>
            {openKey === p.key ? <tr className="fc-price-detail"><td colSpan={4}><WorkHistoryView jobs={jobs} work={p} /></td></tr> : null}
            </Fragment>
          );
        })}</tbody>
      </table>
    </section>
  );
}

// Every awarded invitation: search and filter, with what each was won for and by whom.
function JobHistory({ jobs, loading }: { jobs: MarketJob[]; loading: boolean }) {
  const rows = useMemo(() => historyRows(jobs), [jobs]);
  const [filter, setFilter] = useState<HistoryFilter>({ text: "", trade: "", boro: "", who: "all" });
  const [limit, setLimit] = useState(40);
  const [openOmo, setOpenOmo] = useState("");
  const result = useMemo(() => filterHistory(rows, filter), [rows, filter]);
  if (!rows.length) return <p>{loading ? "Loading job history…" : "No award history yet."}</p>;
  const trades = [...new Set(rows.map((r) => r.trade))].sort();
  const boros = [...new Set(rows.map((r) => r.boro).filter(Boolean))].sort();
  const set = (patch: Partial<HistoryFilter>) => { setFilter((f) => ({ ...f, ...patch })); setLimit(40); };
  return (
    <div className="fc-stats fc-history" data-hpd-smoke="fc-history">
      <input className="fc-history-search" placeholder="Search OMO, address, neighborhood or work (e.g. glass)" aria-label="Search job history" data-hpd-smoke="fc-history-search" value={filter.text} onChange={(e) => set({ text: e.target.value })} />
      <div className="fc-history-filters">
        <select aria-label="Kind of work" data-hpd-smoke="fc-history-trade" value={filter.trade} onChange={(e) => set({ trade: e.target.value })}><option value="">All work</option>{trades.map((t) => <option key={t} value={t}>{t}</option>)}</select>
        <select aria-label="Borough" data-hpd-smoke="fc-history-boro" value={filter.boro} onChange={(e) => set({ boro: e.target.value })}><option value="">All boroughs</option>{boros.map((b) => <option key={b} value={b}>{b}</option>)}</select>
        <select aria-label="Who won" data-hpd-smoke="fc-history-who" value={filter.who} onChange={(e) => set({ who: e.target.value as HistoryFilter["who"] })}><option value="all">Everyone</option><option value="you">You won</option><option value="others">Others won</option></select>
      </div>
      <p className="fc-history-summary" data-hpd-smoke="fc-history-summary">
        <b>{result.count.toLocaleString()} jobs</b> · typical {money(result.median)} · {money(result.total)} in all · you won {result.yours} ({result.count ? Math.round((result.yours / result.count) * 100) : 0}%){result.yours && result.count > result.yours ? ` · yours typical ${money(result.yoursMedian)}, others ${money(result.othersMedian)}` : ""}
      </p>
      <ol className="fc-history-list">{result.rows.slice(0, limit).map((r) => (
        <li key={r.omo} className={r.won ? "is-yours" : ""}>
          <button type="button" onClick={() => setOpenOmo(openOmo === r.omo ? "" : r.omo)}>
            <span><b>{r.omo} · {money(r.amount)}</b><em>{r.won ? "you won" : "other contractor"}</em></span>
            <span>{r.address}{r.area ? ` · ${r.area}` : ""}{r.boro ? ` · ${r.boro}` : ""}</span>
            <small>{r.summary} · awarded {r.awardDate.slice(5, 7)}/{r.awardDate.slice(8, 10)}/{r.awardDate.slice(2, 4)}</small>
          </button>
          {openOmo === r.omo ? <p className="fc-history-desc" data-hpd-smoke="fc-history-desc">{r.description}</p> : null}
        </li>
      ))}</ol>
      {result.rows.length > limit ? <button type="button" className="fc-bid-fill is-secondary" onClick={() => setLimit((n) => n + 60)}>Show more ({(result.rows.length - limit).toLocaleString()} left)</button> : null}
    </div>
  );
}

// 💵 Profit after HPD paid (plan, Next level item C, 15 Nov): HPD's payments (PIP, pip_paid.json) minus your costs
// for each paid job, counted like the calculator does; only jobs with every kind of work costed.
function PaidProfit({ jobs, costs, rates }: { jobs: MarketJob[]; costs: Costs; rates: Rates }) {
  const [pip, setPip] = useState<{ asOf: string; paid: PaidJob[] } | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let live = true;
    fetch("/data/pip_paid.json").then((r) => (r.ok ? r.json() : null)).then((d: { generatedAt?: string; jobs?: Record<string, { paid: number; closedDate?: string; lastDate?: string }> } | null) => {
      if (!live || !d?.jobs) return;
      setPip({ asOf: d.generatedAt || "", paid: Object.entries(d.jobs).map(([omo, j]) => ({ omo, paid: Number(j.paid) || 0, date: j.closedDate || j.lastDate || "" })) });
    }).catch(() => {});
    return () => { live = false; };
  }, []);
  const res = useMemo(() => {
    if (!pip || !jobs.length) return null;
    const desc = new Map(jobs.filter((j) => j.won).map((j) => [j.omo, j.description] as [string, string]));
    return paidProfit(pip.paid, (omo) => {
      const d = desc.get(omo);
      if (!d) return undefined;
      const sm = jobSummary(d);
      if (!sm.lines.length) return null;
      return jobCost(calcPrice(sm, rates, calcContext(sm, readScope(d).tasks, "")).lines, costs);
    });
  }, [pip, jobs, costs, rates]);
  if (!res) return null;
  const label = (key: string) => COST_ITEMS.find((c) => c.key === key)?.label || key.replace(/-/g, " ");
  const workOf = (omo: string) => { const j = jobs.find((x) => x.omo === omo); return j ? workLabel(j.description) : ""; };
  const asOf = pip?.asOf ? new Date(pip.asOf).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
  const row = (r: (typeof res.rows)[number]) => (
    <li key={r.omo} data-hpd-smoke="fc-paid-profit-row"><span><b>{r.omo}</b><small>{workOf(r.omo)}{r.date ? ` · ${r.date}` : ""}</small></span><span>paid {money(r.paid)} − cost {money(r.cost)} = <b className={r.profit < 0 ? "is-loss" : ""}>{r.profit < 0 ? `−${money(-r.profit)}` : money(r.profit)} ({r.pct}%)</b></span></li>
  );
  return (
    <div className="fc-paid-profit" data-hpd-smoke="fc-paid-profit">
      <h4>💵 Profit after HPD paid</h4>
      {res.rows.length ? (
        <>
          <p className="fc-paid-profit-sum" data-hpd-smoke="fc-paid-profit-sum">{res.rows.length} paid job{res.rows.length === 1 ? "" : "s"}: HPD paid <b>{money(res.totalPaid)}</b>, your costs {money(res.totalCost)} → profit <b className={res.profit < 0 ? "is-loss" : ""}>{res.profit < 0 ? `−${money(-res.profit)}` : money(res.profit)} ({res.pct}%)</b>.</p>
          <p className="fc-stats-note">Lowest profit first:</p>
          <ul className="fc-paid-profit-list">{(all ? [...res.rows].sort((a, b) => a.profit - b.profit) : res.lowest).map(row)}</ul>
          {res.rows.length > res.lowest.length ? <button type="button" className="fc-bid-link" data-hpd-smoke="fc-paid-profit-all" onClick={() => setAll((v) => !v)}>{all ? "Show the lowest 5" : `Show all ${res.rows.length}`}</button> : null}
        </>
      ) : <p className="fc-stats-note" data-hpd-smoke="fc-paid-profit-sum">No paid job has all its work costed yet.</p>}
      {res.notCosted ? <p className="fc-stats-note" data-hpd-smoke="fc-paid-profit-missing">{res.notCosted} other paid job{res.notCosted === 1 ? "" : "s"} not counted{res.missing.length ? <>: add a cost above for {res.missing.slice(0, 4).map((m) => `${label(m.key)} (${m.n})`).join(", ")}</> : " (work not read from the description)"}.</p> : null}
      {asOf ? <p className="fc-stats-note">HPD payments as of {asOf}.</p> : null}
    </div>
  );
}

// Month-by-month winning prices for one kind of work: yours (blue) and other contractors' (orange).
function WorkHistoryView({ jobs, work }: { jobs: MarketJob[]; work: WorkPrice }) {
  const h = useMemo(() => workHistory(jobs, work.key), [jobs, work.key]);
  // Cost and profit for this kind of work (plan, Next level item D, 12 Nov): your costs list (on this phone) applied to
  // the newest job of this kind, then the profit at your usual winning price and at other winners' typical price.
  const money5 = useMemo(() => {
    const newest = h.jobs[0] && jobs.find((j) => j.omo === h.jobs[0].omo);
    if (!newest) return null;
    const sm = jobSummary(newest.description);
    if (!sm.lines.length) return null;
    const cost = jobCost(calcPrice(sm, readRates(), calcContext(sm, readScope(newest.description).tasks, "")).lines, readCosts());
    return cost.total ? cost : null;
  }, [h.jobs, jobs]);
  const [tip, setTip] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const [all, setAll] = useState(false);
  if (!h.months.length) return <p className="fc-stats-note">No awards for this work yet.</p>;
  const W = 340, H = 170, L = 44, R = 12, T = 14, B = 26;
  const vals = h.months.flatMap((m) => [m.yours, m.others]).filter((v): v is number => v != null);
  const top = Math.max(...vals), low = Math.min(...vals);
  const step = top - low > 1500 ? 500 : top - low > 600 ? 200 : top - low > 250 ? 100 : 50;
  const y0 = Math.max(0, Math.floor((low * 0.9) / step) * step), y1 = Math.ceil((top * 1.05) / step) * step;
  const x = (i: number) => L + (h.months.length === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (h.months.length - 1));
  const y = (v: number) => T + ((y1 - v) * (H - T - B)) / (y1 - y0 || 1);
  const ticks: number[] = []; for (let v = y0; v <= y1; v += step) ticks.push(v);
  const path = (k: "yours" | "others") => {
    let d = "", pen = false;
    h.months.forEach((m, i) => { const v = m[k]; if (v == null) { pen = false; return; } d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true; });
    return d;
  };
  const label = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });
  const last = (k: "yours" | "others") => { for (let i = h.months.length - 1; i >= 0; i--) if (h.months[i][k] != null) return i; return -1; };
  const ly = last("yours"), lo = last("others");
  const t = tip != null ? h.months[tip] : null;
  return (
    <div className="fc-workhist" data-hpd-smoke="fc-work-history">
      <div className="fc-workhist-legend"><span><i className="is-you" />You</span><span><i className="is-others" />Other winners</span><small>typical winning price per month</small></div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Monthly winning prices for ${work.label}`} onMouseLeave={() => setTip(null)}>
        {ticks.map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="grid" /><text x={L - 6} y={y(v) + 3.5} textAnchor="end" className="axis">${v >= 1000 ? `${(v / 1000).toFixed(v % 1000 ? 1 : 0)}k` : v}</text></g>)}
        {h.months.map((m, i) => (i % Math.ceil(h.months.length / 5) === 0 || i === h.months.length - 1) ? <text key={m.month} x={x(i)} y={H - 8} textAnchor="middle" className="axis">{label(m.month)}</text> : null)}
        {tip != null ? <line x1={x(tip)} x2={x(tip)} y1={T} y2={H - B} className="cross" /> : null}
        <path d={path("others")} className="line is-others" />
        <path d={path("yours")} className="line is-you" />
        {h.months.map((m, i) => <g key={m.month}>
          {m.others != null ? <circle cx={x(i)} cy={y(m.others)} r={4} className="dot is-others" /> : null}
          {m.yours != null ? <circle cx={x(i)} cy={y(m.yours)} r={4} className="dot is-you" /> : null}
        </g>)}
        {lo >= 0 ? <text x={Math.min(x(lo) + 6, W - R)} y={y(h.months[lo].others!) - 7} textAnchor={x(lo) > W - 60 ? "end" : "start"} className="direct">${h.months[lo].others}</text> : null}
        {ly >= 0 ? <text x={Math.min(x(ly) + 6, W - R)} y={y(h.months[ly].yours!) + 15} textAnchor={x(ly) > W - 60 ? "end" : "start"} className="direct">${h.months[ly].yours}</text> : null}
        {h.months.map((m, i) => <rect key={m.month} x={x(i) - (W - L - R) / Math.max(h.months.length - 1, 1) / 2} y={T} width={(W - L - R) / Math.max(h.months.length - 1, 1)} height={H - T - B} fill="transparent" onMouseEnter={() => setTip(i)} onClick={() => setTip(i)} />)}
      </svg>
      <p className="fc-workhist-tip" data-hpd-smoke="fc-work-tip">{t ? <><b>{label(t.month)}</b> · other winners {t.others != null ? `${money(t.others)} (${t.othersN} job${t.othersN === 1 ? "" : "s"})` : "none"} · you {t.yours != null ? `${money(t.yours)} (${t.yoursN} win${t.yoursN === 1 ? "" : "s"})` : "none"}</> : "Tap a month to see its prices."}</p>
      {money5 ? (() => { const you = work.yoursN ? profitAt(work.yours, money5.total) : null; const oth = work.othersN ? profitAt(work.others, money5.total) : null; return (
        <p className="fc-workhist-profit" data-hpd-smoke="fc-work-profit">💵 Your cost for a job like this ≈ <b>{money(money5.total)}</b>{you ? <> · profit at your usual {money(work.yours)}: <b className={you.profit < 0 ? "is-loss" : ""}>{money(you.profit)} ({you.pct}%)</b></> : null}{oth ? <> · at other winners&apos; {money(work.others)}: <b className={oth.profit < 0 ? "is-loss" : ""}>{money(oth.profit)} ({oth.pct}%)</b></> : null}{money5.missing.length ? <small> (no cost set for {money5.missing.map((k) => COST_ITEMS.find((c) => c.key === k)?.label || k).join(", ")})</small> : null}</p>
      ); })() : <p className="fc-workhist-profit is-empty" data-hpd-smoke="fc-work-profit">💵 Add your costs (🧾 Costs &amp; rates) to see the profit on this kind of work.</p>}
      <button type="button" className="fc-bid-link" onClick={() => setTable((v) => !v)}>{table ? "Hide table" : "Show as a table"}</button>
      {table ? (
        <table className="fc-workhist-table" data-hpd-smoke="fc-work-table">
          <thead><tr><th>Month</th><th>Other winners</th><th>You</th></tr></thead>
          <tbody>{[...h.months].reverse().map((m) => <tr key={m.month}><th>{label(m.month)}</th><td>{m.others != null ? `${money(m.others)} · ${m.othersN}` : "–"}</td><td>{m.yours != null ? `${money(m.yours)} · ${m.yoursN}` : "–"}</td></tr>)}</tbody>
        </table>
      ) : null}
      <ol className="fc-stats-losses fc-workhist-jobs">{(all ? h.jobs : h.jobs.slice(0, 8)).map((j) => (
        <li key={j.omo}><b>{j.omo} · {money(j.amount)} · {j.won ? "you won" : "other contractor"}</b><span>{j.address}{j.area ? ` · ${j.area}` : ""} · awarded {j.awardDate.slice(5, 7)}/{j.awardDate.slice(8, 10)}/{j.awardDate.slice(2, 4)}</span></li>
      ))}</ol>
      {h.jobs.length > 8 ? <button type="button" className="fc-bid-link" onClick={() => setAll((v) => !v)}>{all ? "Show fewer" : `All ${h.jobs.length} jobs`}</button> : null}
    </div>
  );
}
