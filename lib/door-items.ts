// 🚪 One door = one item (owner, 22 Dec: "there's only one thing that we need to do is to fix the door. It says total doors
// one, that means there's only one item ... self closing hinges, latching: these items are part of that one job ... just
// tell me there's like two items to fix, like vestibule door and entrance door"). A door job is read as its doors: which
// door, then one short line of the work on it. HPD's TOTAL DOORS is the count. By rules, no paid AI.
// null when the job isn't only doors (a leak, a floor, a window ...): those keep HPD's own steps.
import { readScope } from "./bid-price";
import { normalizeTerms } from "./construction-terms";

export type DoorItem = { door: string; count: number; work: string };
export type DoorItems = { total: number; items: DoorItem[]; shared: string };

// Work that isn't on a door.
const OTHER = /\bwindows?\b(?!\s*(?:lite|light))|ceiling|\bsinks?\b|mail ?box|baseboard|\bleak|\btiles?\b|floor(?:ing)? (?:repair|replac)|sheetrock|plaster|\bstairs? treads?|toilet|\btub\b|radiator|smoke|detector|cabinet|light fixture|\brailing|\broof(?:ing)? (?:leak|repair)|remove (?:all )?(?:garbage|rubbish)/;

const ACT = /\b(?:install\w*|replac\w*|repair\w*|remov\w*|suppl(?:y|ied)|provid\w*|adjust\w*|align\w*|re-?align\w*|make|restor\w*|fix|secure|prime|paint|ensure|clear|rewire|refit)\b/;

function kindsIn(s: string, apt: string): string[] {
  // Where a door leads, or what it is next to, isn't another door.
  const t = s.replace(/\(from [^)]*\)/g, " ")
    .replace(/\b(?:located )?(?:next to|near|inside|adjacent to)\s+(?:the\s+)?(?:apt\.?|apartment)?\s*#?\s*\w+(?:\s+closet)?/g, " ")
    .replace(/(\bentrance door\b[^.]{0,12}?)\bleading to (?:the )?vestibule/g, "$1");
  const out: [number, string][] = [];
  const add = (re: RegExp, name: string) => { const m = re.exec(t); if (m) out.push([m.index, name]); };
  add(/\bvestibule\b/, "Vestibule door");
  add(/\b(?:hopper|chute)\b/, "Hopper door");
  if (!/\bhopper\b/.test(t)) add(/\bcomp\w*ctor (?:closets?|room)\b|\bcomp\w*ctor doors?/, "Compactor closet door");
  add(/\bbulk ?head\b|\broof doors?\b|door (?:leading )?to (?:the )?roof/, "Bulkhead door to the roof");
  add(/\byard\b/, "Yard door");
  add(/\b(?:cellar|basement) door|door (?:leading )?to (?:the )?(?:cellar|basement)/, "Basement door");
  add(/\bbed ?room door|\bbedroom\b[^.]{0,20}\bdoor/, "Bedroom door");
  add(/\bbath ?room door/, "Bathroom door");
  add(/(?<!ctor )\bcloset door/, "Closet door");
  add(/\bstair(?:case|way|well)?s?\s+(?:"?[a-z]"?\s+)?doors?\b/, "Stair door");
  if (!/\byard\b|\bbulk ?head\b/.test(t)) {
    const both = /\b(east|west|north|south) and (east|west|north|south)\s+fire doors?\b/.exec(t);
    const side = /\b(east|west|north|south)\s+fire doors?\b/.exec(t);
    const named = (x: string) => `${x[0].toUpperCase()}${x.slice(1)} fire door`;
    if (both) add(/\bfire doors?\b/, named(both[1]));
    add(/(?<!rated )\bfire ?doors?\b/, side ? named(side[1]) : "Fire door");
  }
  const sideEnt = /\bdoor at (?:the )?(east|west|north|south) entrance\b/.exec(t);
  if (sideEnt) add(/\bdoor at (?:the )?\w+ entrance\b/, `${sideEnt[1][0].toUpperCase()}${sideEnt[1].slice(1)} entrance door`);
  const aptHere = /\b(?:apt\.?|apartment)\s*#?\s*(?:[a-z]?\d{1,4}[a-z]?|[a-z]\d{0,3})\b|\b(?:apt\.?|apartment)\b/.test(t);
  if (/\b(?:building|buildi?gn?|bldg\.?|street)\s*,?\s*(?:front |main )?(?:ent(?:rance)?|front|entrace|enrance)\b/.test(t)) add(/\b(?:building|buildi?gn?|bldg\.?|street)\b/, "Building entrance door");
  else if (aptHere || /\b(?:entrance|front|ent) door/.test(t)) add(/\b(?:apt\.?|apartment)\b|\b(?:entrance|front|ent) door/, apt ? `Apartment ${apt} entrance door` : aptHere ? "Apartment entrance door" : "Building entrance door");
  return [...new Set(out.sort((a, b) => a[0] - b[0]).map(([, n]) => n))];
}

// The work on one door in a few words: "new self-closing hinges and Adams Rite lock; make it close and latch by itself".
const PARTS: [RegExp, string][] = [
  [/hinges?/, "hinges"], [/closers?|overhead arm|hydr[ao]u?lic (?:closer )?arm|closing arm/, "door closer"],
  [/secur[a-z]*[ -]?te(?:c|ch|hc)\b|securi?tech/, "Secure Tech lock"], [/adams? ?w?rite?/, "Adams Rite lock"],
  [/mortise/, "mortise lock"], [/electr\w* stri\w*(?: plate)?/, "electric strike"], [/push ?bar|panic bar/, "push bar"],
  [/passage (?:lock|latch)\w*|passs?ag\w* lock\w*/, "passage lock"], [/latch ?-?sets?|\blatch\b(?! as| properly| plate|,? acc| in)/, "latch"], [/\block ?sets?\b|\blocks?\b|locking device/, "lock"],
  [/(?<!electr\w{0,4} )(?:strik\w*|latch) plate/, "strike plate"], [/peep ?hole/, "peephole"],
  [/(?<!plexi ?)glass (?:pane|lites?)|tempered glass/, "glass"], [/intercom|buzzer/, "intercom / buzzer"], [/saddle/, "saddle"],
];
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

export function workOn(text: string): string {
  const sentences = text.split(/[.;]+/).map((s) => s.trim()).filter((s) => s && !/to remain\b/.test(s));
  const newDoor = readScope(text).items.includes("door-new");
  const fresh: string[] = [], fix: string[] = [];
  for (const [re, name] of PARTS) {
    let isNew = false, isFix = false;
    for (const s of sentences) for (const m of s.matchAll(new RegExp(re.source, "g"))) {
      const before = s.slice(0, m.index);
      const verbs = [...before.matchAll(/\b(install\w*|replac\w*|suppl\w*|provid\w*|new|include|including|with|adjust\w*|align\w*|repair\w*|fix|restor\w*|rewire|existing|same|remov\w*|defective)\b/g)].map((x) => x[1]);
      const last = verbs[verbs.length - 1] || "";
      if (/^(existing|same)$/.test(last)) continue;
      if (/repair\w* or replac/.test(before)) isFix = true;
      else if (verbs.some((v) => /^(install|replac|suppl|provid|new)/.test(v)) && !/^(adjust|align|repair|rewire|restor)/.test(last)) isNew = true;
      else if (/^(adjust|align)/.test(last) ? /^(?:door closer|strike plate|lock)$/.test(name) : /^(repair|fix|rewire|restor)/.test(last)) isFix = true;
      else if (newDoor && name !== "hinges") isNew = true;
    }
    if (isNew) fresh.push(name); else if (isFix) fix.push(name);
  }
  // A named lock says it all: no plain "lock" / "latch" next to it.
  const named = (x: string) => /Secure Tech|Adams|mortise|passage/.test(x);
  const trim = (xs: string[]) => xs.filter((x) => !((x === "lock" || x === "latch") && [...fresh, ...fix].some(named)) && !(x === "latch" && [...fresh, ...fix].includes("lock")) && !(x === "passage lock" && [...fresh, ...fix].some((y) => /Secure Tech|Adams|mortise/.test(y))));
  const hingeWord = (x: string) => (x === "hinges" && /self[- ]?clos\w*\s+(?:door\s+|type\s+)?hinge/.test(text) ? "self-closing hinges" : x);
  const news = trim(fresh).map(hingeWord), fixes = trim(fix).map(hingeWord);
  const out: string[] = [];
  if (newDoor) out.push(`new ${/fire[- ]?rated/.test(text) ? "fire-rated " : ""}door${/\b(?:frame|jamb)\b/.test(text) ? " and frame" : ""}${news.length ? ` with ${list(news)}` : ""}`);
  else if (news.length) out.push(`new ${list(news)}`);
  if (fixes.length) out.push(`fix the ${list(fixes)}`);
  if (/\b(?:same|existing|re-?us\w*|keep\w*|previous)\b[^.;]{0,20}cylinder/.test(text)) out.push("keep the same cylinder");
  if (/self[- ]?(?:clos|latch)|\blatching\b|adjust|align/.test(text)) out.push("make it close and latch by itself");
  if (/\bpaint/.test(text)) out.push("paint it");
  if (/\bkeys\b/.test(text)) out.push("give keys to the tenants");
  return out.join("; ");
}

export function doorItems(description: string): DoorItems | null {
  const all = normalizeTerms(String(description || "")).replace(/\s+/g, " ").toLowerCase().replace(/[“”]/g, '"')
    .replace(/\*?\s*contractors? (?:are required|must)[\s\S]*$/, " ").replace(/\bnote\s*[:;][\s\S]*$/, " ").replace(/\*?\s*vendor (?:is|shall|must)[\s\S]*$/, " ")
    .replace(/["']?remove all work[- ]related debris[^a-z0-9]*/g, " . ").replace(/all work must be done[^.]*\.?/g, " ")
    // The law's own paragraph names every kind of door: not this job's list, but the self-closing hinges are part of the work.
    .replace(/self[- ]closing door hinges to be installed as per local law[\s\S]*$/, " install new self-closing hinges . ")
    // "2 pair of keys to all apartments - apt.1a, 1b ...": the apartments get keys, their doors aren't in the job.
    .replace(/\b(?:provide|supply)\b[^.;]{0,40}\bkeys?\b(?:\s*to\b)?[^;]*(?:;|$)/g, " provide keys ; ")
    .replace(/,? ?(?:as per|according to|following) (?:nyc|n yc|hpd)[^.;]*/g, " ");
  if (!/\bdoors?\b|\bvestibule\b/.test(all) || OTHER.test(all)) return null;
  const scope = readScope(description);
  if (scope.windows > 0 || scope.items.some((k) => /^(?:lead|leak|sheetrock|ceiling|floor|mold|fire-escape|masonry|metal|roof|heat|cabinet|obstruction|seal|detector|window|hopper-chute|compactor)/.test(k))) return null;
  const apt = ((/\b(?:apt\.?|apartment)\s*#?\s*([a-z]?\d{1,4}[a-z]?|ph\w?)\b/.exec(all) || [])[1] || "").toUpperCase();

  // HPD's title says the doors again; the work follows its "essential service work" line.
  const cut = all.search(/essentials? service work/);
  const tail = cut >= 0 ? all.slice(cut).replace(/^essentials? service work\s*["']?\s*[:-]?/, "") : "";
  const body = tail && ACT.test(tail) ? tail : all;
  const segs = body
    .replace(/(?:total[^.;=(]{0,14}doors?|doors? total\w*|number of doors?)[^a-z0-9]*\d{0,2}[^a-z0-9]*(?:\((?:one|two|three)\))?|total (?:one|two|three|\d) doors?/g, " . ")
    .split(/[.;:]+\s*|\s(?=#?\d\s*[)-]\s*[a-z])|,\s+(?=at (?:the )?(?:vestibule|bulkhead|hopper|building))/).map((s) => s.trim()).filter((s) => /[a-z]{3}/.test(s));
  const seen = segs.map((s) => ({ s, k: kindsIn(s, apt), act: ACT.test(s) }));
  const names: string[] = [...new Set(seen.flatMap((x) => x.k))];
  if (!names.length) names.push(...kindsIn(all, apt));
  const stated = scope.doors || (/total one door/.test(all) ? 1 : 0);
  const total = stated || names.length || 1;
  // No count from HPD and "doors" in the text ("at stair A and stair B bulkhead doors"): how many isn't sure, so no guess.
  if (!stated && names.length < 2 && /\bdoors\b(?! is\b)/.test(body)) return null;
  const shared = workOn(body);
  if (!shared) return null;
  if (total === 1) return { total, items: [{ door: names[0] || kindsIn(all, apt)[0] || "The door", count: 1, work: shared }], shared };
  // "2 bulkhead doors" only when HPD writes them together; another door it doesn't name plainly stays "2 doors".
  const together = names.length === 1 && new RegExp(`\\b${names[0].toLowerCase().split(" ")[0]}\\b[^.;]{0,20}\\bdoors\\b|\\bdoors\\b[^.;]{0,12}\\b${names[0].toLowerCase().split(" ")[0]}\\b`).test(all);
  if (together) return { total, items: [{ door: names[0], count: total, work: shared }], shared };
  if (names.length !== total) return { total, items: [], shared };

  // Each door's own work: a line that names a door starts it ("at vestibule door: install ..."), or ends it when HPD
  // writes the place after the work ("install a new closer. at the fire exit door.").
  let lastPlace = -1, lastAct = -1;
  seen.forEach((x, i) => { if (x.k.length && !x.act) lastPlace = i; if (x.act) lastAct = i; });
  const trailing = lastPlace > lastAct && lastAct >= 0;
  const own: Record<string, string[]> = {};
  let now: string[] = [], waiting: string[] = [], worked = true;
  for (const x of seen) {
    if (x.k.length && !x.act) {
      if (trailing) { for (const n of x.k) (own[n] ||= []).push(...waiting); waiting = []; }
      now = worked ? x.k : [...now, ...x.k];
      worked = false;
    } else if (x.act) {
      if (x.k.length) { now = x.k; for (const n of x.k) (own[n] ||= []).push(x.s); }
      else if (trailing) waiting.push(x.s);
      else for (const n of now) (own[n] ||= []).push(x.s);
      worked = true;
    }
  }
  const works = names.map((n) => workOn((own[n] || []).join(". ")));
  // Not sure which work goes with which door: name the doors, and say the work once.
  const sure = works.every(Boolean);
  return { total, items: names.map((door, i) => ({ door, count: 1, work: sure ? works[i] : "" })), shared };
}

const plural = (d: string) => (/ to the roof$/.test(d) ? d.replace("door to", "doors to") : d.replace(/door$/, "doors"));

// What the voice and the screen say: "Item 1: Vestibule door: new door closer; make it close and latch by itself."
export function doorItemLines(d: DoorItems): string[] {
  const cap = (s: string) => s.replace(/^[a-z]/, (c) => c.toUpperCase());
  if (!d.items.length) return [`${d.total} doors: ${d.shared}.`];
  const lines = d.items.map((x) => (x.count > 1 ? `${x.count} ${plural(x.door).replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}, the same work on each: ${x.work}.` : `${x.door}${x.work ? `: ${x.work}` : ""}.`));
  return d.items.some((x) => !x.work) ? [...lines, `${cap("the work on them")}: ${d.shared}.`] : lines;
}
