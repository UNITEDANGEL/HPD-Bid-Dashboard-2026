// 🗣 The bid told like a person would (owner, 29 Dec: "it needs to be more human ... just tell me the address, the borough,
// apartment or hallway, and then the description ... there's two things you need to do, first the vestibule door, the second is
// the entrance door ... so we're gonna need two locks and two sets of hinges, and how many days we have to complete the job").
// No job number, no "Item 1", no HPD boilerplate. The same facts, very short, run along the strip under HPD's page.
// By rules, no paid AI. Counts are only said when HPD's text gives each door its own work; never guessed.
import { bidDetail, finishDays, type BidDates } from "./bid-detail";
import { doorItems, workOn, type DoorItems } from "./door-items";
import { jobSummary, lineText } from "./job-summary";
import { normalizeTerms } from "./construction-terms";

export type BidSay = { lines: string[]; strip: string[] };
export type SayAbout = { address?: string; borough?: string };

const BORO: Record<string, string> = { MN: "Manhattan", BX: "the Bronx", BK: "Brooklyn", QN: "Queens", SI: "Staten Island" };
const NUM = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const num = (n: number) => NUM[n] || String(n);
const cap = (s: string) => s.replace(/^[a-z]/, (c) => c.toUpperCase());
const low = (s: string) => (/^[A-Z][a-z]/.test(s) && !/^(?:Secure Tech|Adams)/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const ORD = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth"];

export function niceAddress(a: string) {
  return String(a || "").toLowerCase().replace(/\s+/g, " ").trim().replace(/(^|[\s-])([a-z])/g, (_, s: string, c: string) => s + c.toUpperCase());
}

// "Apartment 4A", "hallway, 5th floor", "basement".
export function spotOf(description: string) {
  const t = normalizeTerms(String(description || "")).replace(/\s+/g, " ").toLowerCase();
  const apts = [...new Set([...t.matchAll(/\b(?:apt\.?|apartment|unit)\s*#?\s*:?\s*([a-z]?\d{1,4}[a-z]?|[a-z]\d{1,3}|ph\w?)\b/g)].map((m) => m[1].toUpperCase()))];
  const floors = [...new Set([...t.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)[ -]+(?:story|floor|fl)\b/g)].map((m) => Number(m[1])))];
  const th = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
  const floor = floors.length === 1 ? `${th(floors[0])} floor` : "";
  if (apts.length) return `${apts.length > 1 ? "Apartments" : "Apartment"} ${list(apts.slice(0, 4))}`;
  if (/public hall|hallway|corridor/.test(t)) return floor ? `Hallway, ${floor}` : "Hallway";
  if (/\bcellar\b|\bbasement\b|boiler room/.test(t)) return "Basement";
  if (/building ent|entrance door|vestibule/.test(t)) return "Building entrance";
  return floor ? cap(floor) : "";
}

// "new fire-rated door and frame with passage lock; make it close and latch by itself; paint it" -> what to do, and what to buy.
function doorWork(work: string) {
  const say: string[] = [], buy: string[] = [];
  let latch = false;
  for (const w of work.split(/;\s*/).filter(Boolean)) {
    if (/^new /.test(w)) {
      const door = /^new ((?:fire-rated )?door(?: and frame)?)(?: with (.+))?$/.exec(w);
      const parts = (door ? door[2] || "" : w.slice(4)).split(/,\s*|\s+and\s+/).map((x) => x.trim()).filter(Boolean);
      buy.push(...(door ? [door[1]] : []), ...parts);
      const said = list(parts.map((p) => (/hinges$/.test(p) ? `new ${p}` : p === "glass" ? "new glass" : `a new ${p}`)));
      say.push(door ? `put in a new ${door[1]}${parts.length ? ` with ${said}` : ""}` : `put in ${said}`);
    } else if (/^make it close/.test(w)) latch = true;
    else if (w === "keep the same cylinder") say.push("keep the same cylinder");
    else say.push(w);
  }
  if (latch) say.push("make sure it closes and latches by itself");
  return { say: say.length > 1 ? `${say.slice(0, -1).join(", ")}, and ${say[say.length - 1]}` : say.join(""), buy };
}

const many = (part: string, n: number) => {
  if (/hinges$/.test(part)) return n === 1 ? `one set of ${part}` : `${num(n)} sets of ${part}`;
  if (part === "glass") return "glass";
  if (n === 1) return `one ${part}`;
  return `${num(n)} ${/^(?:fire-rated )?door and frame$/.test(part) ? part.replace("door and frame", "doors with frames") : /(?:latch|switch)$/.test(part) ? `${part}es` : `${part}s`}`;
};

function tally(d: DoorItems) {
  const n = new Map<string, number>();
  if (!d.items.length || d.items.some((x) => !x.work)) { return n; } // which door gets what isn't clear: no counts
  for (const x of d.items) for (const p of doorWork(x.work).buy) n.set(p, (n.get(p) || 0) + x.count);
  // "hinges" on one door and "self-closing hinges" on the other are bought as one kind.
  n.delete("glass"); // how many panes isn't counted
  if (n.has("hinges") && n.has("self-closing hinges")) { n.set("self-closing hinges", n.get("self-closing hinges")! + n.get("hinges")!); n.delete("hinges"); }
  return n;
}

// HPD's spelling and side words that hide a plain door job ("boiler room" isn't heat work, "roof bulkhead" isn't a roof repair).
const tidy = (raw: string) => raw.replace(/\s+/g, " ")
  .replace(/\broof bulk?h\w*d\b|\bbulkh\w*d\b/gi, "bulkhead").replace(/\bboiler room\b/gi, "basement")
  .replace(/\b(basement|cellar) entrance door/gi, "$1 door").replace(/\bspring hinges?/gi, "self-closing hinges")
  .replace(/\bpush ?bar lock\b/gi, "push bar").replace(/electro-?\s?magnetic strike ?plate/gi, "electric strike")
  .replace(/(total (?:number of )?)?\bdoors?\s*=\s*\(?\s*(\d{1,2})\s*\)?/gi, " TOTAL DOORS=$2 . ").replace(/\bwood(?:en)? saddle and\b/gi, " ");

function placeName(p: string) {
  const s = p.toLowerCase();
  const nth = (/\b(1st|2nd|3rd|first|second|third) door\b/.exec(s) || [])[1];
  const n = nth ? { "1st": "first ", "2nd": "second ", "3rd": "third " }[nth] || `${nth} ` : "";
  if (/boiler room/.test(s)) return "boiler room door";
  if (/vestibule/.test(s)) return "vestibule door";
  if (/bulkh|roof/.test(s)) return "bulkhead door to the roof";
  if (/door (?:leading )?to (?:the )?(?:basement|cellar)|(?:basement|cellar)(?: entrance)? door/.test(s)) return `${n}door to the basement`;
  if (/yard/.test(s)) return "exit door to the yard";
  const stair = /\bstair(?:case|way|well)?\s+"?([a-z])"?\b/.exec(s);
  if (/exit/.test(s)) return stair ? `stair ${stair[1].toUpperCase()} exit door` : "exit door";
  if (stair) return `stair ${stair[1].toUpperCase()} door`;
  const apt = /\b(?:apt\.?|apartment)\s*#?\s*([a-z]?\d{1,4}[a-z]?)\b/.exec(s);
  if (apt) return `apartment ${apt[1].toUpperCase()} door`;
  if (/entrance|front/.test(s)) return "building entrance door";
  return "";
}

// "AT <this door>: <its work>", door after door. Used only when it finds exactly the number of doors HPD counts.
function doorByDoor(raw: string): DoorItems | null {
  const t = raw.replace(/\s+/g, " ").replace(/\bpush ?bar lock\b/gi, "push bar").replace(/\bspring hinges?/gi, "self-closing hinges")
    .replace(/\bcomplete with\b/gi, "provide").replace(/self[- ]?close (?:and|&|\/) ?latch\b/gi, "self-closing");
  const total = Number((/total[^.;(=]{0,16}(?:doors?)?[^\d.;]{0,6}(\d{1,2})/i.exec(t) || [])[1] || 0);
  if (total < 2) return null;
  const items: { door: string; count: number; work: string }[] = [];
  for (const seg of t.split(/(?:^|[.;:-]\s*|\b\d\s*[-).]\s*)(?=at (?:the )?[^.;:]{3,140}(?:door|exit|entrance))/i)) {
    if (!/^at /i.test(seg)) continue;
    const v = /:|\b(?:install|replace|supply|provide|repair|make|adjust|remove|fix)\b/i.exec(seg);
    if (!v) continue;
    const door = placeName(seg.slice(0, v.index)), work = workOn(seg.slice(v.index).replace(/\btotal\b[\s\S]*$/i, "").toLowerCase());
    if (!door || !work) return null;
    items.push({ door, count: 1, work });
  }
  if (items.length !== total || new Set(items.map((x) => x.door)).size !== total) return null;
  return { total, items, shared: "" };
}

function doorsOf(raw: string): DoorItems | null {
  const own = doorByDoor(raw);
  if (own) return own;
  const d = doorItems(tidy(raw));
  if (d && /boiler room/i.test(raw)) for (const x of d.items) if (x.door === "Basement door") x.door = "Boiler room door";
  if (d && d.items.length === 1 && /\bwood(?:en)? saddle and\b/i.test(raw)) d.items[0].work = `fix the wooden saddle; ${d.items[0].work}`;
  if (d && d.items.length === 1 && /\binstall (?:the )?existing locks?\b/i.test(raw)) d.items[0].work = d.items[0].work.replace(/;|$/, "; put the old lock back on;").replace(/;$/, "");
  return d;
}

// The rooms of the job. Only these words are ever said as a place: HPD's older forms run a tenant's name and phone into the heading.
const ROOM = /\b(?:(?:north|south|east|west|private|public|1st|2nd|3rd|4th|5th|first|second|third)\s+)?(?:kitchen(?:ette)?|bath ?room|bed ?room|living ?room|dining room|foyer|hallway|hall|closet|vestibule|lobby|stair(?:case|way|well|s)?|basement|cellar|roof|yard|room)\b/i;
const roomOf = (p: string) => (ROOM.exec(p) || [""])[0].toLowerCase().replace(/^public hall$/, "public hallway");

// HPD's own paragraph and closing lines, taken out before the steps are made.
const strip0 = (raw: string) => raw.replace(/\s+/g, " ")
  .replace(/(?:nyc\W+)?(?:hpd\W+)?emergency operations? division\W*(?:essentials? service (?:work|repairs?)s?)?[\s"“”'-]*/gi, " . ").replace(/\W*essentials? service (?:work|repairs?)[\s"“”'-]*/gi, " . ")
  .replace(/:?\s*remove all work[- ]related debris[.:]?/gi, " . ").replace(/all work must be done[^.:]*[.:]?/gi, " ")
  .replace(/\bin(\d(?:st|nd|rd|th))\b/gi, "in $1").replace(/\b(\d(?:st|nd|rd|th))\.\s+/gi, "$1 ")
  .replace(/\bnote ?\d?\s*:[\s\S]*$/i, " ").replace(/\bcontractor must (?:sign|contact|notify)[\s\S]*$/i, " ").replace(/\bcall tenant[\s\S]*$/i, " ");

// HPD's stiff phrases in the steps, said simply; the "restore to safe working order" tails go.
const plain = (s: string) => s.replace(/\.$/, "")
  .replace(/,?\s*(?:and )?(?:restore|return)\b[^.;]*\b(?:order|condition)\b/gi, "")
  .replace(/\b(?:make|perform) all (?:the )?necessary (?:repairs?|adjustments?|alignments?|preparations?)[\s,\/&]*(?:(?:and )?(?:repairs?|adjustments?|alignments?)[\s,\/]*)*(?:to|of|on|at|for)\b/gi, "fix")
  .replace(/\bdefective plastered surfaces?\b/gi, "bad plaster").replace(/\b(?:broken\s*\/\s*)?(?:defective|deteriorated)\b/gi, "bad")
  .replace(/\b(?:supply|provide|furnish) (?:and|&) (?:properly )?install\b/gi, "put in").replace(/\buse fire retardant materials,?\s*(?:and )?/gi, "").replace(/\bat (?:the )?(?=(?:\w+ )?(?:ceiling|walls?)\b)/gi, "on the ").replace(/\bsimilar to (?:the )?existing\b/gi, "like the one there now")
  .replace(/\bto re-?install\b/gi, "and put back").replace(/\b(?:closely )?matching (?:the )?existing colou?rs?\b/gi, "to match the color there now")
  .replace(/,? ?(?:as per|in accordance with|according to|per) (?:the )?(?:nyc|hpd|manufactur|code|local)[^,.;]*/gi, "")
  .replace(/\(?\s*approx(?:imately|\.)?[\s.:]*(\d+(?:\.\d+)?)[\s.]*(?:sq\.? ?ft\.?|sqft|sf)\s*\)?/gi, ", about $1 square feet,").replace(/\bsq\.? ?ft\b\.?/gi, "square feet").replace(/\bapprox(?:imately|\.)?(?=\s*\d)/gi, "about").replace(/(\d)\s*[”"]/g, "$1 inch")
  .replace(/\b(\d+(?:st|nd|rd|th)) story\b/gi, "$1 floor").replace(/\s*&\s*/g, " and ")
  .replace(/\bfix (?=(?:replace|repair|install|make|adjust|remove)\b)/gi, "").replace(/\bmake all necessary (?=make\b)/gi, "").replace(/\breplace with new (the [^,.;]+)/gi, "replace $1 with new")
  .replace(/\s+,/g, ",").replace(/,(?:\s*,)+/g, ",").replace(/\s{2,}/g, " ").replace(/[\s,:;–-]+$/, "").trim();
const NOISE = /debris|specification|essential|emergency operations|local law|^total\b|guidelines?$|\bphotos?\b|\bcontractor\b|\bvendor\b|^use fire retardant materials$|^radiators?\s*\(/i;
const VERB = /^(?:install|put|replace|repair|fix|remove|tear|scrape|tape|plaster|prime|paint|apply|find|trace|clean|seal|supply|provide|secure|adjust|make|re-?\w+|patch|demo\w*|cut|use|skim|sand|treat|level|refit|restore|ensure|check|test|snake|clear|disconnect|connect|caulk|grout|cover|close|open|build|frame|lay|furnish|perform|correct|wire|rewire|spackle|wash|strip|take|do|set|add|finish|fill|give|hang|reinstall|dispose|eliminate|abate|encapsulate|point|waterproof)\b/i;

// "the first door to the basement" and "the second door to the basement" = "the two doors to the basement".
const twoDoors = (xs: string[]) => {
  const a = xs.indexOf("the first door to the basement"), b = xs.indexOf("the second door to the basement");
  return list(a >= 0 && b >= 0 ? xs.map((x, i) => (i === a ? "the two doors to the basement" : x)).filter((_, i) => i !== b) : xs);
};
const INNER = /[\s–:-](install|put in|replace|repair|fix|remove|scrape|supply|provide|apply)\b/i;
const theDoors = (xs: { door: string; count: number }[]) => twoDoors(xs.map((x) => (x.count > 1 ? `the ${num(x.count)} ${low(x.door).replace(/^door to/, "doors to").replace(/door to the/, "doors to the").replace(/door$/, "doors")}` : `the ${low(x.door)}`)));

// Small things HPD asks for on a door that cost money or a second trip: said when the telling didn't already say them.
const EXTRA: [RegExp, RegExp, string][] = [
  [/re-?\s?entry (?:handle|knob|lever|lock|trim|passage)?/i, /re-entry/, "a re-entry handle on the outside"],
  [/without (?:a )?key cylinder/i, /no key/, "no key cylinder"],
  [/\btransom\b/i, /transom/, "the transom"],
  [/(?:install|replace|new|missing|broken)[^.;]{0,40}\b(?:door ?)?knobs?\b/i, /knob/, "a door knob"],
  [/(?:install|replace|new|missing|broken)[^.;]{0,30}\bdoor (?:sweep|bottom)\b/i, /sweep/, "a door sweep"],
  [/(?:install|replace|new|missing|broken)[^.;]{0,40}\bdoor chain|\bchain lock/i, /chain/, "a door chain"],
  [/\bwired? glass\b/i, /glass/, "wired glass"],
  [/\bmagnetic lock\b/i, /magnet/, "a magnetic lock"],
  [/(?:install|replace|new|missing|broken)[^.;]{0,40}\bmou?ldings?\b/i, /molding/, "the molding"],
  [/\b(?:prime|paint)(?:ed|ing)?\b/i, /paint/, "paint it"],
  [/restor\w*[^.;]{0,25}affected|affected (?:areas?|finishes)/i, /patch/, "patch the wall around it when you're done"],
];

export function bidSay(description: string, dates: BidDates = {}, about: SayAbout = {}): BidSay {
  const raw = String(description || "");
  const boro = BORO[String(about.borough || "").toUpperCase()] || String(about.borough || "");
  const d = raw.trim() ? doorsOf(raw) : null;
  let spot = spotOf(raw);
  // "at the building entrance" and then "the building entrance door" is the same thing twice.
  if (d && spot === "Building entrance" && d.items.some((x) => /building entrance|vestibule/i.test(x.door))) spot = "";
  const days = finishDays(dates).replace(" to finish this job.", " to finish the job.");
  const dayStrip = (/\d+ days?/.exec(days) || [])[0] || "";
  const at = niceAddress(about.address || "");
  const hall = /^Hallway(?:, (.+))?$/.exec(spot);
  const spoken = hall ? `in the hallway${hall[1] ? ` on the ${hall[1]}` : ""}` : /^Basement$/.test(spot) ? "in the basement" : /^Building/.test(spot) ? "at the building entrance" : / floor$/.test(spot) ? `on the ${spot}` : low(spot);
  const lines: string[] = [];
  const where = [at && boro ? `${at} in ${boro}` : at || boro, spoken].filter(Boolean).join(", ");
  if (where) lines.push(`${cap(where)}.`);
  const strip: string[] = [cap(boro.replace(/^the /, "")), spot].filter(Boolean);
  if (!raw.trim()) return { lines, strip };

  if (d) {
    const n = d.items.reduce((t, x) => t + x.count, 0);
    const known = n === d.total && d.items.every((x) => x.work);
    if (d.items.length > 1) {
      // Doors with the same work are told together.
      const groups: { work: string; items: typeof d.items }[] = [];
      for (const x of d.items) { const g = groups.find((y) => y.work === x.work); if (g) g.items.push(x); else groups.push({ work: x.work, items: [x] }); }
      lines.push(d.items.length <= 3
        ? `There's ${num(d.items.length)} things you need to do. ${d.items.map((x, i) => (i === 0 ? `First, ${theDoors([x])}` : i === d.items.length - 1 ? `and ${i === 1 ? "second" : "third"}, ${theDoors([x])}` : `second, ${theDoors([x])}`)).join(", ")}.`
        : `There's ${num(n)} doors to do: ${theDoors(d.items)}.`);
      if (known) for (const g of groups) lines.push(groups.length === 1 ? `Same work on each one: ${doorWork(g.work).say}.` : `For ${theDoors(g.items)}, ${doorWork(g.work).say}${g.items.length > 1 ? ". Same on each one" : ""}.`);
      else lines.push(`On these doors, ${doorWork(d.shared).say.replace("it closes and latches by itself", "they close and latch by themselves")}.`);
    } else if (d.items.length === 1) {
      const x = d.items[0];
      lines.push(x.count > 1 ? `You need to fix ${theDoors([x])}. On each one, ${doorWork(x.work).say}.` : `You need to fix ${theDoors([x])}. ${cap(doorWork(x.work).say)}.`);
    } else lines.push(`There's ${num(d.total)} doors to fix. ${cap(doorWork(d.shared).say).replace("it closes and latches by itself", "they close and latch by themselves")}.`);
    const parts = known ? [...tally(d)] : [];
    const heard = lines.join(" ").toLowerCase();
    const extra = EXTRA.filter(([asks, has]) => asks.test(raw) && !has.test(heard)).map(([, , w]) => w);
    if (extra.length) lines.push(`Don't miss: ${list(extra)}.`);
    if (parts.length && d.total > 1) lines.push(`So we're gonna need ${list(parts.map(([p, k]) => many(p, k)))}.`);
    strip.push(...(d.items.length > 3 || !d.items.length ? [`${d.total} doors`] : d.items.map((x) => (x.count > 1 ? cap(theDoors([x]).replace(/^the \w+/, String(x.count))) : cap(x.door)))));
    strip.push(...(parts.length ? parts.map(([p, k]) => (/hinges$/.test(p) ? `${k} set${k > 1 ? "s" : ""} of ${p}` : `${k} ${k > 1 ? many(p, k).replace(/^\S+ /, "") : p}`)) : doorWork(d.shared).buy.map((p) => `New ${p}`)));
    strip.push(...extra.map((w) => cap(w.replace(/^an? /, "").replace(/ needs work too| on the outside| when you're done/, ""))));
  } else {
    const clean = strip0(raw);
    const { sections } = bidDetail(clean, dates), { story } = bidDetail(raw, dates);
    const steps: string[] = [];
    let place = "";
    const found = (sections.find((s) => s.key === "steps") || { lines: [] as string[] }).lines;
    // HPD's own sentences too when the steps came out empty or lost some.
    const own = clean.split(/[.;]\s+/).map((x) => normalizeTerms(x).toLowerCase().trim()).filter(Boolean);
    const foundN = found.filter((x) => !x.startsWith("📍")).length;
    const ownN = own.filter((x) => { const w = plain(x); return !NOISE.test(w) && (VERB.test(w) || INNER.test(w)); }).length;
    for (const l of foundN > 1 && (foundN > 2 || ownN <= foundN) ? found : own) {
      if (/^…/.test(l) || NOISE.test(l.replace(/\.$/, "")) || /\d{3}\W{1,3}\d{3}\W?\d{4}|\bphone\b|\btenant\b/i.test(l)) continue;
      if (l.startsWith("📍")) { place = roomOf(l); continue; }
      // "At apt 4A, east wall – fix the floor": the work starts at the verb; HPD's title lines without a verb go.
      let w = plain(l);
      const v = VERB.test(w) ? null : INNER.exec(w);
      if (v) w = w.slice(v.index).replace(/^[\s–:-]+/, "");
      if (!VERB.test(w) || w.length < 8) continue;
      w = low(w);
      if (steps.some((x) => x.toLowerCase().includes(w.toLowerCase()))) continue;
      steps.push(place ? `${/^(?:roof|yard)$/.test(place) ? "on" : "in"} the ${place}, ${w}` : w);
      place = "";
    }
    // HPD's title says the whole job once more: when the steps after it cover it, it goes.
    if (steps.length > 1) {
      const rest = steps.slice(1).join(" ");
      const words = (steps[0].match(/[a-z]{4,}/g) || []).filter((x) => !/^(?:install|repair|replace|with|from|apartment|remove|shut)$/.test(x));
      if (words.length && words.every((x) => rest.includes(x.slice(0, 6)))) steps.shift();
    }
    // One room in the text and nobody said it yet: say it with the first step.
    const rooms = jobSummary(clean).rooms.filter((r) => !/hall|vestibule|roof/.test(r));
    if (steps.length && rooms.length === 1 && !steps.join(" ").includes(rooms[0]) && !/^(?:in|on) the /.test(steps[0])) steps[0] = `in the ${rooms[0]}, ${steps[0]}`;
    const told = steps.slice(0, 8);
    told.forEach((w, i) => lines.push(i === 0 ? (/^(?:in|on) the /.test(w) ? `${cap(w)}.` : `You need to ${w}.`) : /^(?:in|on) the /.test(w) ? `Then ${w}.` : i === told.length - 1 ? `And then ${w}.` : `Then ${w}.`));
    if (steps.length > told.length) lines.push("There's more after that. Look at the page.");
    const fix = (story.find((l) => /^Fix:/.test(l)) || "").replace(/^Fix:\s*/, "").replace(/\.$/, "");
    if (!told.length) lines.push(fix && !/general repair/.test(fix) ? `The job is ${fix}.` : "HPD's text doesn't say it clearly. Look at the page.");
    // One step or less, but HPD's text has other work in it: say that too, so nothing is missed.
    else if (told.length < 2) {
      const heard = told.join(" ").toLowerCase();
      const more = jobSummary(clean).lines.filter((l) => l.key !== "aep" && !`${l.label} ${l.detail}`.toLowerCase().split(/[^a-z]+/).some((x) => x.length > 3 && heard.includes(x.slice(0, 5))));
      if (more.length) lines.push(`There's also ${list(more.map((l) => l.label.toLowerCase().replace(/\s*[\/(].*$/, "") + (l.unit === "sqft" && l.qty ? `, ${l.qty} square feet` : l.unit === "each" && l.qty > 1 ? `, ${l.qty} of them` : "")))}. Look at the page.`);
    }
    const boiler = /boiler room/i.test(raw) && !/radiator|heat(?:ing)? |no heat/i.test(raw);
    strip.push(...jobSummary(raw).lines.filter((l) => l.key !== "aep" && !(boiler && l.key === "heat")).map((l) => cap(lineText(l).replace(/ · size not given$/, ""))).slice(0, 6));
  }
  if (days) lines.push(days);
  if (dayStrip) strip.push(`${dayStrip} to finish`);
  return { lines, strip: [...new Set(strip)] };
}
