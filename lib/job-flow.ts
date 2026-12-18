// 🧭 The job card reacts to every move (owner, 14 Dec: "the whole flow for the job card ... if you send a message, or we
// say okay let's go here, the app needs to react and lap that in"). Two pure helpers for the card's top block:
//  - jobStory: one list, newest first, of everything that happened on the job (your taps saved in FieldVisitHistory:
//    on the way, arrived, called / texted the tenant, photos ... plus the worker chat both ways and his moves).
//  - jobFlowStep: the ONE next step for the big button, and where the job is on its road of 5.

export type StoryWho = "you" | "worker" | "tenant" | "app" | "hpd" | "job";
export type TimelinePhoto = { id: string; src: string; video?: boolean };
export type StoryLine = { at: string; icon: string; text: string; who: StoryWho; key: string; photos?: TimelinePhoto[]; kind?: string };
export type TimelineMedia = { id: string; kind: string; at: string; src: string; video?: boolean; worker?: boolean };
export type FlowStepKey = "go" | "arrive" | "before" | "after" | "record" | "papers" | "watch" | "his-reply" | "check" | "look" | "paid" | "done" | "noaccess" | "second";
export type FlowStep = { key: FlowStepKey; icon: string; label: string; hint: string; turn: "you" | "worker" | "wait"; stage: number };

export const FLOW_ROAD = ["Go", "On the way", "There", "Work", "Close out"] as const;

type Hist = { recordedAt?: string; note?: string | null; outcome?: string | null };
type Msg = { at: string; from: "boss" | "worker"; text: string; clock?: { kind: "in" | "out" } };
type Move = { at: string; icon: string; text: string; tone?: string };

const t = (iso: string) => { const n = Date.parse(iso || ""); return Number.isFinite(n) ? n : 0; };

export function storyIcon(note: string) {
  const n = note.toLowerCase();
  if (/on the way/.test(n)) return "🚗";
  if (/arrived|at the building/.test(n)) return "📍";
  if (/called/.test(n)) return "📞";
  if (/replied/.test(n)) return "📩";
  if (/text/.test(n)) return "💬";
  if (/photo|video/.test(n)) return "📷";
  if (/worker/.test(n)) return "📤";
  if (/on site|left the building/.test(n)) return "⏱";
  if (/work|completed|refused|no access/.test(n)) return "✅";
  return "📝";
}

const OUTCOME_WORDS: Record<string, string> = {
  WORK_COMPLETED: "Saved: work completed", PARTIAL_WORK: "Saved: partly done", REFUSED_ACCESS: "Saved: refused access",
  NO_ACCESS_1_WAITING_72H: "Saved: no access (1st try)", NO_ACCESS_2_COMPLETE: "Saved: no access (2nd try)", WORK_COMPLETED_BY_OTHERS: "Saved: done by others",
};

export function jobStory(input: { history?: unknown; msgs?: Msg[]; moves?: Move[]; max?: number }): StoryLine[] {
  const out: StoryLine[] = [];
  const hist = Array.isArray(input.history) ? (input.history as Hist[]) : [];
  for (const h of hist) {
    const at = String(h?.recordedAt || "");
    if (!t(at)) continue;
    const outcome = String(h?.outcome || "");
    const note = String(h?.note || "").trim() || OUTCOME_WORDS[outcome] || (outcome ? `Saved: ${outcome.toLowerCase().replace(/_/g, " ")}` : "");
    if (!note) continue;
    const who: StoryWho = /tenant replied/i.test(note) ? "tenant" : "you";
    out.push({ at, icon: outcome && !h?.note ? "✅" : storyIcon(note), text: note.slice(0, 90), who, key: `h|${at}|${note}` });
  }
  // His "On my way" / "Starting the work" / "Job done" messages are already his moves (🚗 / 🔨 / ✅): shown once.
  const moveAt = new Set((input.moves || []).filter((mv) => !(mv.tone === "msg" && mv.icon === "💬") && mv.tone !== "photo").map((mv) => Math.floor(t(mv.at) / 1000)));
  for (const m of input.msgs || []) {
    if (!t(m.at) || m.clock || !String(m.text || "").trim()) continue;
    if (m.from === "worker" && moveAt.has(Math.floor(t(m.at) / 1000))) continue;
    const text = String(m.text).replace(/\s+/g, " ").trim();
    out.push(m.from === "boss"
      ? { at: m.at, icon: "💬", text: `You → worker: ${text.slice(0, 70)}`, who: "you", key: `m|${m.at}|b` }
      : { at: m.at, icon: "👷", text: `Worker: ${text.slice(0, 70)}`, who: "worker", key: `m|${m.at}|w` });
  }
  for (const mv of input.moves || []) {
    if (!t(mv.at) || (mv.tone === "msg" && mv.icon === "💬")) continue; // his messages are already in from the chat
    if (mv.tone === "sent") { out.push({ at: mv.at, icon: "📤", text: "Sent to the worker", who: "you", key: `w|${mv.at}|sent` }); continue; }
    out.push({ at: mv.at, icon: mv.icon, text: `Worker: ${mv.text}`.slice(0, 90), who: "worker", key: `w|${mv.at}|${mv.text}` });
  }
  // Same thing twice within a minute (e.g. a tap saved on two phones) shows once.
  const seen = new Set<string>();
  return out.sort((a, b) => t(b.at) - t(a.at)).filter((l) => {
    const k = `${l.text}|${Math.floor(t(l.at) / 60000)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, input.max ?? 30);
}

const CLOSED = /WORK_COMPLETED|PARTIAL|REFUSED|COMPLETED_BY_OTHERS|NO_ACCESS/;

// 🚪 16 Dec (owner, ER00255: "the job is marked description does not match. That should automatically tell us that we need
// to send this job as no access"): a chat line or a saved note saying HPD's description doesn't match what's there.
const MISMATCH = /\b(description|desc\.?|scope)\s+(does\s*n[o']?t|doesn'?t|do\s*not|not)\s+match|\b(does\s*n[o']?t|doesn'?t|do\s*not|not)\s+match(ing|es)?\s+(the\s+|hpd'?s?\s+)?(description|scope)|\b(wrong|different)\s+(description|size|measurements?)\b|\bdescription\s+mismatch/i;
export function descMismatch(input: { msgs?: Msg[]; row?: Record<string, unknown> }): { at: string; text: string } | null {
  const hits: { at: string; text: string }[] = [];
  for (const m of input.msgs || []) if (!m.clock && MISMATCH.test(String(m.text || ""))) hits.push({ at: m.at, text: String(m.text).replace(/\s+/g, " ").trim() });
  const hist = Array.isArray(input.row?.FieldVisitHistory) ? (input.row!.FieldVisitHistory as Hist[]) : [];
  for (const h of hist) if (MISMATCH.test(String(h?.note || ""))) hits.push({ at: String(h?.recordedAt || ""), text: String(h?.note).replace(/\s+/g, " ").trim() });
  for (const k of ["FieldNotes", "Notes", "VisitNotes", "WorkerNote"]) { const v = String(input.row?.[k] ?? ""); if (MISMATCH.test(v)) hits.push({ at: "", text: v.replace(/\s+/g, " ").trim() }); }
  if (!hits.length) return null;
  return hits.sort((a, b) => t(a.at) - t(b.at))[0];
}

// 📜 16 Dec (owner, ER00255: "the timeline ... I'm not able to see it clearly ... it needs to have exactly what happened
// with this job"; HPD's ask "should be in the timeline"): the whole job from the award to today, newest first: the award
// and HPD's finish date, HPD asking (who and what), your taps, the worker's moves and chat, the description flag, papers
// sent and HPD closing it.
export function jobTimeline(input: {
  row: Record<string, unknown>; msgs?: Msg[]; moves?: Move[];
  hpdAsk?: { at: string; who?: string; what?: string } | null;
  sentAt?: string; closed?: { reason?: string; at?: string } | null; now?: number;
  media?: TimelineMedia[];
}): StoryLine[] {
  const r = input.row;
  const s = (k: string) => String(r[k] ?? "").trim();
  // 📸 16 Dec (owner: "this timeline needs to look really, really nice. I need to see the images"): the photos and videos
  // saved on the job, one line per side per 20 minutes, with the pictures in it. The same moment's "📸 3 before photos"
  // from the worker's record and your own "photos" taps then don't show twice.
  const KIND_WORD: Record<string, string> = { before: "before", after: "after", no_access: "no access", refused_access: "refused access", completed_by_others: "done by others", general: "" };
  const groups: StoryLine[] = [];
  const media = (input.media || []).filter((m) => t(m.at)).sort((a, b) => t(a.at) - t(b.at));
  for (const kind of [...new Set(media.map((m) => m.kind))]) {
    let cur: TimelineMedia[] = [];
    const flush = () => {
      if (!cur.length) return;
      const vids = cur.filter((m) => m.video).length, pics = cur.length - vids;
      const word = KIND_WORD[kind] ?? kind.replace(/_/g, " ");
      const what = [pics ? `${pics} ${word} photo${pics === 1 ? "" : "s"}` : "", vids ? `${vids} ${word} video${vids === 1 ? "" : "s"}` : ""].filter(Boolean).join(" + ").replace(/\s+/g, " ");
      const worker = cur.filter((m) => m.worker).length > cur.length / 2;
      const last = cur[cur.length - 1];
      groups.push({ at: last.at, icon: kind === "after" ? "✨" : kind === "before" ? "📸" : "🚪", text: what, who: worker ? "worker" : "you", key: `p|${kind}|${last.at}`, kind, photos: cur.map((m) => ({ id: m.id, src: m.src, video: m.video })) });
      cur = [];
    };
    for (const m of media.filter((x) => x.kind === kind)) { if (cur.length && t(m.at) - t(cur[0].at) > 20 * 60000) flush(); cur.push(m); }
    flush();
  }
  const nearGroup = (at: string, text: string) => groups.some((g) => Math.abs(t(g.at) - t(at)) < 40 * 60000 && (!g.kind || !/before|after/.test(text) || text.includes(g.kind)));
  const moves = (input.moves || []).filter((mv) => !(mv.tone === "photo" && nearGroup(mv.at, mv.text)));
  const out = jobStory({ history: r.FieldVisitHistory, msgs: input.msgs, moves, max: 200 })
    .filter((l) => !(l.who === "you" && /\bphoto|\bvideo/i.test(l.text) && !/^You → worker/.test(l.text) && nearGroup(l.at, l.text.toLowerCase())));
  out.push(...groups);
  const now = input.now ?? Date.now();
  const day = (v: string) => { const m = v.match(/^(\d{4})-(\d{2})-(\d{2})/) || v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/); if (!m) return ""; const iso = m[0].includes("/") ? `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : m[0]; return `${iso}T05:00:00.000Z`; }; // the start of that New York day: a day-only line sits under that day's events
  const add = (at: string, icon: string, text: string, who: StoryWho) => { if (t(at)) out.push({ at, icon, text, who, key: `x|${at}|${text}` }); };
  add(day(s("AwardDate")), "🏆", "Job awarded", "job");
  const finish = day(s("WorkCompletionDate") || s("MaturityDate"));
  if (finish && t(finish) <= now) add(finish, "⏰", "HPD's finish date passed", "job");
  if (input.hpdAsk?.at) add(input.hpdAsk.at, "🔥", `HPD asked${input.hpdAsk.who ? ` (${input.hpdAsk.who})` : ""}${input.hpdAsk.what ? `: ${input.hpdAsk.what}` : " about this job"}`, "hpd");
  const mm = descMismatch({ msgs: input.msgs, row: r });
  if (mm?.at) add(new Date(t(mm.at) + 1000).toISOString(), "⚠️", "Description doesn't match → this job goes as No access", "app");
  // 📜 17 Dec: the dates you put on the affidavit (saved when you approve the papers), on their own days, at 10 AM NY.
  try {
    const ad = JSON.parse(s("AffidavitDates") || "{}") as Record<string, string>;
    const out10 = (v: string) => { const d = day(v); return d ? `${d.slice(0, 10)}T15:00:00.000Z` : ""; };
    const oc = s("AffidavitOutcome");
    if (oc === "no_access") {
      add(out10(ad.attempt1), "🚪", "1st visit: no access (on the affidavit)", "you");
      add(out10(ad.attempt2), "🚪", "2nd visit: no access (on the affidavit)", "you");
      if (ad.call1) add(out10(ad.call1).replace("T15:", "T14:"), "📞", "Called the tenant: no answer (on the affidavit)", "you");
      if (ad.call2 && ad.call2 !== ad.call1) add(out10(ad.call2).replace("T15:", "T14:"), "📞", "Called the tenant again (on the affidavit)", "you");
    } else if (oc === "refused_access") add(out10(ad.attempt2 || ad.field), "🚫", "Refused access (on the affidavit)", "you");
    else if (oc === "completed_by_others") add(out10(ad.attempt2 || ad.field), "👷", "Found done by others (on the affidavit)", "you");
    else if (oc) {
      add(out10(ad.workStart), "▶", "Work started (on the affidavit)", "you");
      if (ad.workComplete && ad.workComplete !== ad.workStart) add(out10(ad.workComplete), "✅", "Work finished (on the affidavit)", "you");
    }
  } catch { /* no affidavit dates saved */ }
  if (input.sentAt) add(input.sentAt, "📤", "Paperwork sent to HPD", "you");
  if (input.closed?.at) add(input.closed.at, "✅", `HPD closed it${input.closed.reason ? `: ${input.closed.reason}` : ""}`, "hpd");
  const seen = new Set<string>();
  return out.sort((a, b) => t(b.at) - t(a.at)).filter((l) => { const k = `${l.text}|${Math.floor(t(l.at) / 60000)}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

export function jobFlowStep(input: {
  row: Record<string, unknown>;
  media: { before: number; after: number };
  done?: boolean; sentAt?: string;
  msgs?: Msg[]; workerFinished?: boolean;
  review?: { total: number; approved: number }; // his items (reviewItems): you approve each one before the papers
  today?: string; // NY yyyy-mm-dd: an "on the way" from another day doesn't count
  photosChecked?: boolean; // you went through the photos big, one by one (🔍), on this phone
}): FlowStep {
  const r = input.row;
  const s = (k: string) => String(r[k] ?? "").trim();
  const outcome = s("FieldOutcome").toUpperCase();
  if (input.done) return { key: "done", icon: "✅", label: "Job closed", hint: "Nothing left to do", turn: "wait", stage: 5 };
  if (input.sentAt) return { key: "paid", icon: "💵", label: "Waiting for HPD's payment", hint: "The app watches HPD's emails and the payment site", turn: "wait", stage: 4 };
  // 🚪 16 Dec: the description doesn't match what's there: the job goes to HPD as No access (unless it's already closed another way).
  const mm = descMismatch({ msgs: input.msgs, row: r });
  if (mm && !CLOSED.test(s("FieldOutcome").toUpperCase())) {
    const day = mm.at ? new Date(t(mm.at)).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric" }) : "";
    return { key: "noaccess", icon: "🚪", label: "Send as No access", hint: `Description doesn't match${day ? ` (${day})` : ""}: ${mm.text.slice(0, 80)}`, turn: "you", stage: 4 };
  }
  // ✅ 15 Dec (owner: "I hit approve and that gets locked in ... until I approve, then job done, then invoice"): his items
  // wait for your approval before the papers.
  const rv = input.review;
  if (rv && rv.total > 0 && rv.approved < rv.total && s("WorkerSentAt")) {
    const left = rv.total - rv.approved;
    return { key: "check", icon: "👀", label: `Check his work (${left} left)`, hint: `${rv.approved} of ${rv.total} approved 🔒 · the papers wait for the rest`, turn: "you", stage: 3 };
  }
  // 🔒 16 Dec (owner: "when I say no access, I want to save the date for once, and the next step should be the next no
  // access date, on the bottom button"): 1st no access saved, the 2nd isn't: the big button asks for the 2nd date.
  // 🔁 18 Dec (owner, EQ30786: "we're at this location for the second attempt; it should tell me to start the second attempt,
  // not ask me to pick a date"): once the 72 hours are up, the big button starts the 2nd try (did you get in?).
  if (outcome === "NO_ACCESS_1_WAITING_72H" && !s("NoAccessSecondAttemptAt") && !s("noAccessSecondAttemptAt")) {
    const first = t(s("NoAccessFirstAttemptAt") || s("noAccessFirstAttemptAt"));
    const opens = first ? first + 72 * 3600000 : 0;
    const fmt = (n: number) => new Date(n).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric" });
    if (!opens || Date.now() >= opens) return { key: "second", icon: "🔁", label: "Start the 2nd try", hint: `${first ? `1st try ${fmt(first)}: no access · ` : ""}knock again: got in, still no access or refused`, turn: "you", stage: 3 };
    return { key: "second", icon: "🔒", label: `2nd try opens ${fmt(opens)}`, hint: "72 hours after the 1st, no Sundays · tap if it happened another day", turn: "you", stage: 3 };
  }
  // 🔍 18 Dec: work completed with after photos: check them big before the papers.
  if (input.media.after > 0 && !input.photosChecked && /^WORK_COMPLET/.test(outcome) && !(rv && rv.total > 0 && rv.approved >= rv.total)) return { key: "look", icon: "🔍", label: "Check the photos", hint: "Big, one by one: before, then after · ✓ Approve or Next", turn: "you", stage: 3 };
  if (CLOSED.test(outcome)) return { key: "papers", icon: "📄", label: "Make the papers", hint: "Filled in, signed and notarized for you", turn: "you", stage: 4 };
  const workerSent = Boolean(s("WorkerSentAt"));
  const youArrived = Boolean(s("FieldArrivedAt"));
  // 🔍 18 Dec (owner: "if I say I have arrived I'm the one ... I need to verify the images, nice large images ... before:
  // next, next, approve; after: next, next, approve"): with the after photos in, you check them big first, then save.
  if (input.media.after > 0 && (!workerSent || youArrived) && !input.photosChecked) return { key: "look", icon: "🔍", label: "Check the photos", hint: "Big, one by one: before, then after · ✓ Approve or Next", turn: "you", stage: 3 };
  if (input.media.after > 0 && (!workerSent || youArrived)) return { key: "record", icon: "✅", label: "Save how it went", hint: "One tap: work completed, no access…", turn: "you", stage: 3 };
  // 🚗 18 Dec (owner: "Start the visit means the job goes to the worker AND we start heading there; when I arrive I tap
  // arrived"): you on the way yourself = the next step stays 📍 I'm here until his photos come in.
  const youGoing = Boolean(s("TravelStartedAt")) && !input.media.before && !input.workerFinished;
  if (workerSent && !youArrived && !youGoing) {
    if (input.workerFinished || input.media.after > 0) return { key: "check", icon: "👀", label: "Check his photos", hint: "He's done: look, then save how it went", turn: "you", stage: 3 };
    const last = (input.msgs || []).filter((m) => !m.clock && String(m.text || "").trim()).slice(-1)[0];
    if (last?.from === "boss") return { key: "his-reply", icon: "⏳", label: "Waiting for his reply", hint: "His answer shows up here by itself", turn: "worker", stage: 3 };
    return { key: "watch", icon: "👷", label: "His turn: just watch", hint: "His moves fill in by themselves", turn: "worker", stage: input.media.before > 0 ? 3 : 2 };
  }
  if (youArrived) return input.media.before > 0
    ? { key: "after", icon: "📷", label: "After photos", hint: "When the work is done", turn: "you", stage: 3 }
    : { key: "before", icon: "📷", label: "Before photos", hint: "Before you start", turn: "you", stage: 2 };
  const travel = s("TravelStartedAt");
  const travelDay = travel ? new Date(t(travel)).toLocaleDateString("en-CA", { timeZone: "America/New_York" }) : "";
  if (travel && (!input.today || travelDay === input.today)) return { key: "arrive", icon: "📍", label: "I'm here", hint: "Pops up by itself when you reach the building", turn: "you", stage: 1 };
  return { key: "go", icon: "🚗", label: "Let's go", hint: "Opens directions and writes 'On the way' on the job", turn: "you", stage: 0 };
}

// 👀 15 Dec (owner: "see the before and after pictures nice and clear ... hit approve and it gets locked in"): his photos and
// videos grouped by the item he took them for (the place his page asked: "#1 Bathroom glass pane"), before and after
// together. An item is approved when every one of its files carries your 👍 (Drive hpdOk, the same mark his page shows).
export type ReviewFile = { id: string; side: "before" | "after"; taken?: string; where?: string; mime?: string; name?: string; ok?: boolean };
export type ReviewItem = { key: string; where: string; before: ReviewFile[]; after: ReviewFile[]; approved: boolean };
export function reviewItems(files: ReviewFile[]): ReviewItem[] {
  const byKey = new Map<string, ReviewItem>();
  const newest = (a: ReviewFile, b: ReviewFile) => (Date.parse(b.taken || "") || 0) - (Date.parse(a.taken || "") || 0);
  for (const f of files) {
    const where = String(f.where || "").trim();
    const key = where.toLowerCase() || "-";
    const it = byKey.get(key) || { key, where: where || "His photos", before: [], after: [], approved: false };
    (f.side === "after" ? it.after : it.before).push(f);
    byKey.set(key, it);
  }
  const num = (w: string) => { const m = w.match(/^#(\d+)/); return m ? Number(m[1]) : 999; };
  return [...byKey.values()].map((it) => ({ ...it, before: it.before.sort(newest), after: it.after.sort(newest), approved: [...it.before, ...it.after].every((f) => f.ok) }))
    .sort((a, b) => num(a.where) - num(b.where) || a.where.localeCompare(b.where));
}
export const reviewCount = (files: ReviewFile[]) => { const items = reviewItems(files); return { total: items.length, approved: items.filter((i) => i.approved).length }; };
