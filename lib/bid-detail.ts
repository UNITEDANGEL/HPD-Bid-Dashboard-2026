// 📝 The bid in detail (owner, 1 Dec: "Make the summary of the bids better ... you need to go into more details"):
// HPD's description turned into plain sections you can read in a few seconds, by rules (no paid AI):
//   🛠 The work, step by step (room by room, HPD's own order)   📏 Sizes (each room / part, what the price uses)
//   🧱 Materials   ⚠️ Watch out   📋 HPD wants   📅 Time
// Shown on HPD's page (📝 Summary) and on the bid card (More detail); the phone's voice reads the same lines.
// No tenant names or phone numbers: only the work.
import { jobStory } from "./job-story";
import { jobSummary, lineText } from "./job-summary";
import { myPrice, unitWord, type Rates } from "./my-rates";
import { normalizeTerms } from "./construction-terms";
import { doorItems, doorItemLines, type DoorItems } from "./door-items";

export type DetailSection = { key: string; title: string; lines: string[]; plain?: boolean };
export type BidDates = { bidDue?: string; bidDueTime?: string; workStart?: string; workCompletion?: string };

const cap = (s: string) => s.replace(/^\s*([a-z])/, (m) => m.toUpperCase());

// HPD's shouting text, in plain lower case words.
export function plainWords(s: string) {
  return normalizeTerms(s)
    .toLowerCase()
    .replace(/[’‘]/g, "'").replace(/[“”]|''/g, '"')
    .replace(/\(aka:?\s*([^)]+)\)/g, "($1)")
    .replace(/\b(?:sq\.?\s*f(?:ee)?t\.?|sqft|s\.f\.)/g, "sq ft")
    .replace(/\blin(?:ear)?\.?\s*f(?:ee)?t\.?/g, "linear ft")
    .replace(/\bapprox(?:imately|\.)?\s*/g, "about ")
    .replace(/\bgwb\b|gypsum (?:wall )?board/g, "sheetrock")
    .replace(/semi[- ]glass/g, "semi-gloss")
    .replace(/(\d)\s*s\.?f\b\.?/g, "$1 sq ft").replace(/\bl\.f\b\.?/g, "linear ft")
    .replace(/\(?\b\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b/g, "")
    .replace(/completel+y/g, "completely").replace(/flooringg/g, "flooring").replace(/\bbellow\b/g, "below")
    .replace(/\blivingroom\b/g, "living room").replace(/\bbedroom\s*\(?e\d\)?/g, "bedroom")
    .replace(/\bdemo(?:lish)?\b/g, "tear out")
    .replace(/\btrace,? locate,? and (?:properly )?repair\b/g, "find and fix")
    .replace(/\b(?:provide|supply|furnish) and install\b/g, "put in")
    .replace(/\bremove and replace\b/g, "replace")
    .replace(/\bscrap\b/g, "scrape")
    .replace(/\bsheetrock sheetrock\b/g, "sheetrock")
    .replace(/^(?:properly|carefully|neatly) /, "").replace(/\bensure\b/g, "make sure")
    .replace(/,? as below:?\s*\.?$/, "")
    .replace(/\b(one|two|three)\s*\((\d)\)/g, "$2")
    .replace(/\b(\d)\s*\(\1\)/g, "$1")
    .replace(/\bone coat\b/g, "1 coat").replace(/\btwo coats\b/g, "2 coats")
    .replace(/(\d)\s*'\s*x\s*(\d)\s*'/g, "$1 ft × $2 ft")
    .replace(/\s+([,.;:)])/g, "$1").replace(/\(\s+/g, "(")
    .replace(/\s{2,}/g, " ")
    .trim();
}

// HPD's rules and paperwork, not the work itself (they go to "HPD wants").
const BOILER = /photo|picture|contractors? (?:must|are|is|shall|to)|vendors? (?:must|shall|is)|sign and return|field dimension|unit breakdown|affidavit|invoice|@hpd|call (?:the )?tenant|appointment|access|^note\b|^\W*all work|guarantee|warrant|insurance|licen[cs]e|permit|\bs\.?w\.?p\b|safe work practice|debris|clean ?up|broom|bid (?:must|should|price)|aep\b|alternative enforcement|in compliance|code requirement/i;
const ACT = /^(?:then |and |also |carefully |properly |completely |neatly )?(?:tear out|find and fix|put in|make sure|remove|trace|provide|supply|install|replace|scrape|tape|apply|paint|repair|fasten|patch|prime|plaster|ensure|test|perform|restore|seal|clean|adjust|reinforce|secure|cut|frame|grout|caulk|level|sand|refinish|treat|connect|check|make|fix|reinstall|re-?hang|hang|disconnect|reconnect|lubricate|tighten|align|strip|skim|spackle|furnish|open|rebuild|reset|re-?set|re-?secure|re-?attach|attach|anchor|mount|lay|glue|clear|snake|unclog|flush|exterminate|spray|wash)\b/;

// HPD's text in pieces: sentences, "1." / "2)." / "A)." items and "****" breaks.
function pieces(raw: string) {
  const t = String(raw || "").replace(/\s+/g, " ")
    .replace(/\b(approx|apt|sq|lin|nos?|bldg|fl|incl|e\.g|i\.e)\./gi, "$1")
    .replace(/\(aka:?\s*([^)]+)\)/gi, "($1)")
    .replace(/\blocation\s*:\s*/gi, "")
    .replace(/\bft\.\s+(?=(?:of|in|at|with|and|to|for|on|including)\b)/gi, "ft ")
    .replace(/(\d)\.(\d)/g, "$1·$2");
  return t
    .split(/(?<=[.;!])\s+(?=[A-Z(*@0-9•])|\s*•\s*|\s*\*{2,}\s*|\s+(?=\d{1,2}\s*(?:\)\.?|\.\)?\.?)\s+[A-Z])|\s+(?=[A-H]\s*\)\.?\s+[A-Z])/)
    .map((s) => s.replace(/·/g, ".").replace(/^[\s*•-]+/, "").replace(/^\(?(?:\d{1,2}|[A-H])\s*(?:\)\.?|\.\)?\.?)\s*/, "").trim())
    .filter(Boolean);
}

// "AT KITCHEN:", "BATHROOM CEILING & WEST WALL:", "(APT#4D) @ FOYER, KITCHEN AND ROOM E1 (BEDROOM):" → the place.
function placeOf(head: string) {
  const p = plainWords(head)
    .replace(/\(?apt\.?\s*#?\s*\w{1,4}\)?\s*@?\s*/g, "")
    .replace(/^(?:at|@|in|location)\s*:?\s*(?:the\s+)?/, "")
    .replace(/\broom e\d\s*/g, "")
    .replace(/[():]/g, "").replace(/\s{2,}/g, " ").replace(/,\s*$/, "").trim();
  const q = p.replace(/[.;,]+$/, "").trim();
  if (/\b(?:total|number|note|qty|quantity|scope|description|work)\b/.test(q)) return "";
  return q.length >= 3 && q.length <= 48 ? cap(q) : "";
}

const THING = /(ceiling and (?:west |east |north |south )?walls?|ceiling|(?:west |east |north |south )?walls?|sub-?floor\w*|floor(?:ing)? tiles?|(?:vinyl |hardwood |wood |ceramic )?floor(?:ing)?|wall tiles?|glass pane|window frame|hardwood|roof|stairs?|treads?)/;

export function bidDetail(description: string, dates: BidDates = {}, rates?: Rates): { story: string[]; sections: DetailSection[]; doors?: DoorItems | null } {
  const raw = String(description || "");
  const story = jobStory(raw);
  if (!raw.trim()) return { story, sections: [] };
  const text = plainWords(raw);
  const work = text.replace(/contractors? must (?:contact|sign)[\s\S]*$/, " ");

  // 🛠 Step by step.
  const steps: string[] = [];
  const sizes: string[] = [];
  const seen = new Set<string>();
  let place = "", lastPlace = "";
  for (const seg of pieces(raw)) {
    let body = seg;
    const head = /^([^:]{2,70}?):\s+(?=\S)/.exec(seg);
    if (head && !ACT.test(plainWords(head[1]))) { const p = placeOf(head[1]); if (p) place = p; body = seg.slice(head[0].length); }
    else if (/^(?:at|@)\s/i.test(seg) && seg.length < 60 && !ACT.test(plainWords(seg.replace(/^(?:at|@)\s+/i, "")))) { const p = placeOf(seg); if (p) place = p; continue; }
    let w = plainWords(body).replace(/[.;:]+$/, "");
    // A title, then the work in the same sentence ("aep ... at apt 3i private hallway perform all necessary repairs ...").
    if (w && !ACT.test(w)) {
      const v = / (perform|remove|replace|install|put in|tear out|find and fix|scrape|apply) /.exec(w);
      if (v && w.length - v.index > 12) {
        const at = / at ([^]*)$/.exec(w.slice(0, v.index));
        const p = at ? placeOf(at[1]) : "";
        if (p) place = p;
        w = w.slice(v.index + 1);
      }
    }
    w = w.replace(/^(?:aep|alternative enforcement program)\W+/, "");
    if (!w || BOILER.test(w)) continue;
    // "1. bedroom about 432 sq ft" (a list of rooms under one step): a size, not a step.
    const roomSize = /^([a-z][a-z ,&/-]{2,40}?)\s*:?\s*(?:about )?(\d{1,5})\s*sq ft$/.exec(w);
    if (roomSize && !ACT.test(w)) { sizes.push(`${cap(roomSize[1].trim())}: ${roomSize[2]} sq ft`); continue; }
    if (!ACT.test(w)) continue;
    const key = w.replace(/[^a-z0-9]/g, "");
    if (seen.has(key) || [...seen].some((k) => k.includes(key))) continue;
    seen.add(key);
    // A size inside the step: "Kitchen · ceiling: 96 sq ft".
    for (const m of w.matchAll(/(?:about )?(\d{1,5})\s*(sq ft|linear ft)/g)) {
      const before = w.slice(Math.max(0, m.index! - 140), m.index);
      const things = [...before.matchAll(new RegExp(THING, "g"))];
      const thing = things.length ? things[things.length - 1][1] : "";
      const label = [place, thing].filter(Boolean).join(" · ") || "Work area";
      const line = `${cap(label)}: ${m[1]} ${m[2]}`;
      // The same area again ("tear out 96 sq ft ... put in 96 sq ft"): once.
      if (!sizes.some((x) => x.endsWith(`: ${m[1]} ${m[2]}`) && (!place || x.startsWith(cap(place))))) sizes.push(line);
    }
    for (const m of w.matchAll(/(\d+ ft × \d+ ft)/g)) sizes.push(`${cap([place, "glass"].filter(Boolean).join(" · "))}: ${m[1]}`);
    if (place && place !== lastPlace) { steps.push(`📍 ${place}`); lastPlace = place; }
    // One long HPD sentence with many jobs ("tear out ..., install new ..., tape ..., prime and paint ..."): one step each.
    const parts: string[] = [];
    for (const part of w.split(/,\s+(?=(?:install|put in|tape|prime|apply|paint|replace|remove|find and fix|tear out|scrape|seal|adjust|make sure|restore)\b)/)) {
      // "scrape, tape, plaster and apply ...": a word or two is part of the next job, not a step of its own.
      if (parts.length && parts[parts.length - 1].split(" ").length < 4) parts[parts.length - 1] += `, ${part}`;
      else parts.push(part);
    }
    if (parts.length > 1 && parts[parts.length - 1].split(" ").length < 4) parts[parts.length - 2] += `, ${parts.pop()}`;
    for (const part of parts) steps.push(cap(part.replace(/^(?:then |and |also )/, "").replace(/[.;,]+$/, "")) + ".");
  }
  const sections: DetailSection[] = [];
  // 🚪 A door job: one door = one item (owner, 22 Dec). The steps under it are how to do that door, so they carry no numbers.
  const doors = doorItems(raw);
  if (doors) sections.push({ key: "items", title: `🚪 ${doors.total} item${doors.total === 1 ? "" : "s"} to fix`, lines: doorItemLines(doors) });
  if (steps.length) sections.push({ key: "steps", title: "🛠 The work, step by step", ...(doors ? { plain: true } : {}), lines: steps.slice(0, 16).concat(steps.length > 16 ? ["…and more on HPD's page."] : []) });

  // 📏 Sizes (and what the price box works from).
  const uniqSizes = [...new Set(sizes.map((s) => s.replace(/: about /, ": ")))].slice(0, 10);
  const summary = jobSummary(raw);
  const priced = summary.lines.filter((l) => l.key !== "aep").map(lineText).map((t) => t.replace(/ · size not given$/, ""));
  if (uniqSizes.length || priced.length) {
    const lines = [...uniqSizes];
    if (priced.length) lines.push(`Your price works from: ${priced.join(" + ")}.`);
    sections.push({ key: "sizes", title: "📏 Sizes", lines });
  }

  // 💵 At your rates (2 Dec, "keep upgrading"): each part with your own saved rate, so you see where the money is while you
  // read. A part with no rate yet, or no size in HPD's text, says so (never a made-up number).
  if (rates && Object.keys(rates).length) {
    const p = myPrice(summary, rates);
    const rows = p.rows.filter((r) => r.line.key !== "aep");
    if (rows.some((r) => r.amount !== null)) {
      const money = (n: number) => `$${n.toLocaleString("en-US")}`;
      const lines = rows.map((r) => `${lineText(r.line).replace(/ · size not given$/, "")}: ${r.amount !== null ? `${money(r.amount)} (${money(r.rate || 0)} ${unitWord(r.line.unit)})` : r.why === "no rate yet" ? "no rate saved yet" : "no size from HPD: measure it"}`);
      const missing = rows.filter((r) => r.amount === null).length;
      lines.push(missing ? `So far ${money(p.total)}; ${missing} part${missing === 1 ? "" : "s"} still to price.` : `All in: ${money(p.total)} at your rates.`);
      sections.push({ key: "money", title: "💵 At your rates", lines });
    }
  }

  // 🧱 Materials.
  const MAT: [RegExp, string | ((t: string) => string)][] = [
    [/sheetrock/, (t) => (/5\/8/.test(t) ? '5/8" sheetrock' : /1\/2/.test(t) ? '1/2" sheetrock' : "sheetrock") + (/mold[- ]?resist|green board|moisture[- ]resist/.test(t) ? " (mold / moisture resistant)" : "") + ", tape and joint compound"],
    [/mold[- ]kill\w*|anti[- ]?mold|mold[- ]resist\w* (?:primer|paint)/, "mold-killing primer"],
    [/\bprimer\b|\bprime\b/, (t) => `primer + ${/2 coats|two coats/.test(t) ? "2 coats" : "finish coats"} of paint${/semi-gloss/.test(t) ? " (semi-gloss)" : /eggshell/.test(t) ? " (eggshell)" : /satin/.test(t) ? " (satin)" : ""}${/match\w* (?:to )?(?:the )?existing (?:color|colour)|matching to existing/.test(t) ? ", same color as now" : ""}`],
    [/vinyl (?:floor )?tiles?|vinyl floor/, (t) => `vinyl floor tiles${/similar to existing|match/.test(t) ? " (like the ones there now)" : ""}`],
    [/\bvct\b|vinyl composition/, "VCT tiles"],
    [/hardwood/, (t) => `hardwood flooring${/polyurethane/.test(t) ? " (polyurethane finish)" : ""}`],
    [/sub-?floor/, "plywood for the subfloor"],
    [/ceramic (?:wall )?tiles?/, (t) => (/ceramic wall tiles?/.test(t) ? "ceramic wall tiles" : "ceramic tiles")],
    [/shower body|shower valve/, "shower body / valve"],
    [/mortise lock/, "mortise lock"],
    [/cylinder/, "lock cylinder"],
    [/secur\w*\s*tech|securitech/, "Secure Tech lock"],
    [/(?:electric|electronic) strike/, "electric strike"],
    [/door closer|\bcloser\b/, "door closer"],
    [/glass pane|\bpane\b|\bglass\b/, (t) => `glass pane${/(\d+ ft × \d+ ft)/.exec(t) ? ` (${/(\d+ ft × \d+ ft)/.exec(t)![1]})` : ""}`],
    [/spring balance/, "window spring balances"],
    [/window frame/, "window frame"],
    [/smoke (?:and |& )?(?:co |carbon monoxide )?detector|smoke detector/, "smoke detector"],
    [/carbon monoxide|\bco detector/, "CO detector"],
    [/caulk/, "caulk"],
    [/grout/, "grout"],
  ];
  const mats = [...new Set(MAT.filter(([re]) => re.test(work)).map(([, m]) => (typeof m === "string" ? m : m(work))))];
  if (mats.length) sections.push({ key: "materials", title: "🧱 Materials", lines: mats.map(cap) });

  // ⚠️ Watch out.
  const watch: string[] = [];
  const hard = story[2] && /^Watch out:/.test(story[2]) ? story[2].replace(/^Watch out:\s*/, "").replace(/\.\s*Sizes are.*$/, "").replace(/\.$/, "") : "";
  if (hard) watch.push(cap(hard) + ".");
  // 💲 AEP / lead (owner, 4 Dec, ER11993): HPD's page 2 says to follow the lead-safe procedures in the description: costly.
  if (/aep|alternative enforcement/.test(text) && !/delead|lead abatement/.test(text)) watch.unshift("💲 AEP job: follow the lead-safe steps like lead abatement (HPD's page 2: \"please see the description\"). They cost more: price it high.");
  if (/leak/.test(work)) watch.push(`Find and stop the leak first${/(?:above|upstairs) (?:apt|apartment)|apartment above|from above/.test(work) ? " (HPD thinks it comes from the apartment above: you may need in there too)" : ""}; the ceiling and walls get closed only after.`);
  if (/light fixture|fixture/.test(work)) watch.push("Take down the light fixture first and put it back after.");
  if (/entire apartment|whole apartment/.test(work)) watch.push("The whole apartment: furniture has to move.");
  if (/match\w* (?:to )?(?:the )?existing|similar to existing/.test(work)) watch.push("It has to match what's there now (color / tile).");
  if (/occupied/.test(work)) watch.push("People live there: keep it clean and safe each day.");
  if (/about \d/.test(work)) watch.push("Sizes are HPD's guess: measure on site before you price.");
  if (watch.length) sections.push({ key: "watch", title: "⚠️ Watch out", lines: watch });

  // 📋 HPD wants (the paperwork side).
  const wants: string[] = [];
  if (/photo|picture/.test(text)) {
    const mails = [...new Set([...text.matchAll(/[a-z0-9._-]+@hpd\.nyc\.gov/g)].map((m) => m[0]))];
    wants.push(`Photos before, during and after${/affidavit|invoice/.test(text) ? ", sent with the affidavit and invoice" : ""}${mails.length ? ` (to ${mails.slice(0, 3).join(", ")})` : ""}.`);
  }
  if (/unit breakdown/.test(text)) wants.push("A unit breakdown of your price if you win.");
  if (/no "?s\.?w\.?p"?|swp not required|no safe work/.test(text)) wants.push("No lead-safe work (SWP) needed.");
  else if (/\bs\.?w\.?p\b|safe work practice/.test(text)) wants.push("Lead-safe work practices (SWP) required.");
  if (/call (?:the )?tenant|appointment/.test(text)) wants.push("Call the tenant for access (the number is on HPD's page).");
  if (/field dimension|verif/.test(text)) wants.push("Check the sizes on site before you bid.");
  if (/sign and return/.test(text)) wants.push("Sign and return the bid.");
  if (wants.length) sections.push({ key: "hpd", title: "📋 HPD wants", lines: wants });

  // 📍 On site (2 Dec, "keep upgrading"): what to measure (HPD's guessed sizes) and the before photos to take, room by
  // room, so a site visit or the worker's first visit gets everything in one go.
  const site: string[] = [];
  for (const sz of uniqSizes) {
    const m = /^(.+?): (\d[\d ×ft]*?(?: sq ft| linear ft| ft)?)$/.exec(sz);
    if (m) site.push(`📏 Measure ${m[1].replace(/ · /g, " ").toLowerCase()} (HPD says ${m[2]})`);
  }
  // Each room once: HPD's rooms, then a heading only when it names a spot not in that list ("Entrance door lock").
  const roomNames = summary.rooms.map(cap);
  const placesOnly = steps.filter((l) => l.startsWith("📍")).map((l) => l.replace(/^📍\s*/, ""))
    .filter((p) => !summary.rooms.some((r) => p.toLowerCase().includes(r)));
  const roomsSeen = [...new Set([...roomNames, ...placesOnly])].slice(0, 8);
  if (roomsSeen.length) site.push(`📸 Before photos: ${roomsSeen.join(", ")}${/leak/.test(work) ? " (and where the water comes in)" : ""}`);
  else if (steps.length) site.push(`📸 Before photos of every spot in the work${/leak/.test(work) ? " (and where the water comes in)" : ""}`);
  if (/leak/.test(work) && /(?:above|upstairs) (?:apt|apartment)|apartment above|from above/.test(work)) site.push("🚪 Ask for the apartment above too (the leak may start there)");
  if (/match\w* (?:to )?(?:the )?existing|similar to existing/.test(work)) site.push("🎨 Take a close photo of the tile / paint to match");
  if (site.length) sections.push({ key: "site", title: "📍 On site", lines: site.slice(0, 10) });

  // 📅 Time.
  const time = timeLines(dates);
  if (time.length) sections.push({ key: "time", title: "📅 Time", lines: time });
  return { story, sections, doors };
}

function toDate(s?: string) {
  const t = String(s || "").trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(t);
  if (m) return new Date(Date.UTC(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[1] - 1, +m[2]));
  return null;
}
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const short = (d: Date) => `${DOW[d.getUTCDay()]} ${d.getUTCMonth() + 1}/${d.getUTCDate()}`;

export function timeLines(dates: BidDates) {
  const out: string[] = [];
  const due = toDate(dates.bidDue), start = toDate(dates.workStart), end = toDate(dates.workCompletion);
  if (due) out.push(`Bid due ${short(due)}${dates.bidDueTime ? ` by ${dates.bidDueTime}` : ""}.`);
  if (start && end) {
    const days = Math.round((end.getTime() - start.getTime()) / 86400000);
    out.push(`Work from ${short(start)} to ${short(end)}: ${days} day${days === 1 ? "" : "s"} to finish if you win.`);
  } else if (end) out.push(`Work done by ${short(end)}.`);
  return out;
}

// What the phone's voice reads: each section's title and lines.
// Owner, 14 Dec: "just give me the description and then at the end tell me how many days I have to finish this job ...
// no risk, no leak, be careful": only the work, step by step, then the days to finish. No watch-outs, materials,
// sizes, money or paperwork in the voice (they stay on the screen).
// Owner, 16 Dec: "tell me which borough ... start from number one, the first, 2nd, third, that way we can keep track ...
// where is your job located, what the description is all about, how many items are there": first "Bid 2 of 7",
// the borough and address, what the job is about and how many items, then "Item 1: ...", "Item 2: ..." in HPD's
// order (a room heading before its items), then the days to finish.
// Owner, 22 Dec: "total doors one, that means there's only one item": a door job's items are its doors, each with its
// work in one short line (hinges, latching, adjusting are part of that door, not items of their own).
export type SpeechAbout = { omo?: string; borough?: string; address?: string; pos?: number; of?: number; skipped?: boolean };
const BORO_WORD: Record<string, string> = { MN: "Manhattan", BX: "Bronx", BK: "Brooklyn", QN: "Queens", SI: "Staten Island" };
export function detailSpeech(d: { story: string[]; sections: DetailSection[]; doors?: DoorItems | null }, dates: BidDates = {}, about: SpeechAbout = {}) {
  const all = (d.sections.find((s) => s.key === "steps") || { lines: [] as string[] }).lines;
  const more = all.some((l) => /^…and more/.test(l));
  const lines = all.filter((l) => !/^…and more/.test(l));
  let n = 0;
  const steps = lines.map((l) => (l.startsWith("📍") ? `${l.replace(/^📍\s*/, "")}:` : `Item ${++n}: ${l}`));
  const work = steps.length ? steps : d.story.filter((l) => /^(Fix|Where):/.test(l));
  const intro: string[] = [];
  if (about.pos && about.of) intro.push(`Bid ${about.pos} of ${about.of}${about.skipped ? ", the one you skipped" : ""}.`);
  const boro = BORO_WORD[String(about.borough || "").toUpperCase()] || String(about.borough || "");
  const where = [boro, about.address].filter(Boolean).join(", ");
  if (where || about.omo) intro.push(`${where ? `${where}` : ""}${about.omo ? `${where ? ", " : ""}job ${about.omo}` : ""}.`);
  if (d.doors) {
    const { total, items } = d.doors;
    const said = doorItemLines(d.doors).map((l, i) => (items.length === total && i < total ? `Item ${i + 1}: ${l}` : l));
    const left = finishDays(dates);
    return [...intro, `${total === 1 ? "There is 1 item" : `There are ${total} items`} to fix.`, ...said, ...(left ? [left] : [])];
  }
  const fix = d.story.find((l) => /^Fix:/.test(l));
  if (steps.length && fix) intro.push(`This job is about: ${fix.replace(/^Fix:\s*/, "").replace(/\.$/, "")}.`);
  if (n) intro.push(`${n === 1 ? "There is 1 item" : `There are ${n} items`}${more ? ", and more on HPD's page" : ""}.`);
  const days = finishDays(dates);
  return [...intro, ...work, ...(n > 1 ? ["That's all the items."] : []), ...(days ? [days] : [])];
}

// "You have 14 days to finish this job." from HPD's work start / completion dates ("" when HPD gave none).
export function finishDays(dates: BidDates) {
  const start = toDate(dates.workStart), end = toDate(dates.workCompletion);
  if (start && end) {
    const n = Math.round((end.getTime() - start.getTime()) / 86400000);
    return `You have ${n} day${n === 1 ? "" : "s"} to finish this job.`;
  }
  return end ? `Finish this job by ${short(end)}.` : "";
}
