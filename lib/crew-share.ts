// 👷 Send a job to your worker (app idea list: "one tap texts a worker the address, the work and the photos needed"):
// the text for the phone's share sheet. The tenant's name and phone go in only when you tick it; the super (saved on
// this phone) goes in when there is one.

export type CrewJob = {
  id: string; address: string; apt?: string; work: string[]; completeBy?: string;
  contact?: { name: string; phone: string; note?: string } | null;
  tenant?: { name?: string; phone?: string } | null; // only when you chose to include it
  photos?: { label: string; done: boolean }[];
  where?: string | null; // 20 Nov: "is this location apartment or public hallway?" (from workWhere)
  full?: string; // 20 Nov: "the description should be in the package": HPD's whole work description
};

// 📍 Where the work is (owner, 20 Nov: "Where's the location? Public hallway? Or is this location apartment"), read from
// HPD's description: the first "AT …" / "LOCATION: …" / "LOCATED AT …" line, and whether it's inside an apartment or a public part.
const PUBLIC = /PUBLIC\s*HAL\s*L?|HALLWAY|STAIR|BULKHEAD|ROOF|ENTRANCE|VESTIBULE|LOBBY|CELLAR|BASEMENT|LANDING|COURTYARD|BOILER|COMMON AREA|ENTIRE BUILDING/i;
const INSIDE = /\bAPT\b|APARTMENT|KITCHEN|BATH\s*ROOM|BEDROOM|LIVING\s*ROOM|DINING|FOYER|CLOSET/i;
export function workWhere(desc: string, apt?: string): string | null {
  const lines = String(desc || "").split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const spot = lines.find((l) => /^(AT\b|LOCATIONS?\b)|LOCATED AT/i.test(l)) || "";
  const detail = spot.replace(/^LOCATIONS?:?\s*/i, "").replace(/^AT\s+/i, "").replace(/[.,;:]\s*$/, "").slice(0, 120);
  const look = spot || lines.slice(0, 6).join(" ");
  const aptNo = (apt || "").replace(/^apt\.?\s*/i, "");
  const inside = /\bAPT\b|APARTMENT/i.test(spot) || (!PUBLIC.test(look) && (INSIDE.test(look) || Boolean(aptNo)));
  if (inside) return `Inside the apartment${aptNo ? ` (apt ${aptNo})` : ""}${detail && !/^APT\b/i.test(detail) ? `: ${detail.toLowerCase()}` : ""}`;
  if (PUBLIC.test(look)) return `Public part of the building (not inside an apartment)${detail ? `: ${detail.toLowerCase()}` : ""}`;
  return null;
}

// HPD's whole description for the worker, without the banner lines and anything with a price.
// 2 Dec (owner: "he doesn't need to know all those phone numbers on the bottom after the description"): lines with a
// phone number are left out too (the worker page has its own Call buttons).
export function workFull(desc: string): string {
  return String(desc || "").split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim())
    // 11 Dec (owner: "missing last page because it has 10 doors", ER07755): the whole list, not the first 1500 letters.
    .filter((l, i, all) => l && all.indexOf(l) === i && !/EMERGENCY OPERATIONS DIVISION|ESSENTIAL SERVICE WORK/i.test(l) && !/\$\s*\d/.test(l) && !/\(?\b\d{3}\)?[\s.-]*\d{3}[\s.-]?\d{4}\b/.test(l)).join("\n").slice(0, 5000);
}

const phone = (p: string) => { const d = String(p || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : p; };
const mapsLink = (address: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${address}, NY`)}`;

// 20 Nov (owner: "I opened the job card, it takes me to navigation; it should take me to the real job card"): the job card
// link comes right under the job number (the phone opens the first link of a message), and no map link (the card has Navigate).
export function crewText(j: CrewJob, cardLink = "") {
  // 30 Nov (owner: "one link for one job ... the job link includes the navigation link and all the other link"): ONE link.
  // It opens the job with 🧭 Navigate, the work, HPD's description, clock in and the photos, and adds the job to the
  // worker's list by itself. No separate map link or PDF.
  const out = [`HPD job ${j.id}`, ...(cardLink ? [`👷 Open your job (navigate, the work, clock in, photos): ${cardLink}`] : []), `📍 ${j.address.replace(/,\s*\d{5}$/, "")}${j.apt ? `, apt ${j.apt.replace(/^apt\.?\s*/i, "")}` : ""}`];
  if (j.where) out.push(`🚪 Where: ${j.where}`);
  if (j.completeBy) out.push(`⏰ HPD expects it done by ${j.completeBy}`);
  if (j.work.length) out.push("", "The work:", ...j.work.slice(0, 10).map((w) => `• ${w}`));
  if (j.full) out.push("", "HPD's full description:", j.full);
  const missing = (j.photos || []).filter((p) => !p.done).map((p) => p.label.toLowerCase());
  out.push("", `📸 Photos HPD needs: ${missing.length ? missing.join(", ") : "all taken already"}. Same spot before and after, lights on.`);
  if (cardLink) out.push("Take them on the job link: tap BEFORE or AFTER, then Photo or Video. They go straight to the boss's job card, labeled. No WhatsApp needed.");
  if (j.contact) out.push("", `🏢 Building: ${j.contact.name} ${phone(j.contact.phone)}${j.contact.note ? ` (${j.contact.note})` : ""}`);
  if (j.tenant && (j.tenant.name || j.tenant.phone)) out.push(`🔔 Tenant: ${[j.tenant.name, j.tenant.phone ? phone(j.tenant.phone) : ""].filter(Boolean).join(" ")}`);
  if (!cardLink) out.push("", `Map: ${mapsLink(j.address)}`);
  return out.join("\n");
}

// 📍 The rooms / spots HPD's description names (owner, 26 Nov: "the description tells you where you are ... the kitchen
// window, add it in the list"): "AT BUILDING ENTRANCE DOOR. AT PUBLIC HALL 1ST STORY" -> "Building entrance door",
// "Public hall 1st story"; "WASH BASIN IN THE BATHROOM" -> "Bathroom wash basin"; "AT BEDROOM:" -> "Bedroom".
// 15 Dec (owner: "label those pictures ... the glass pane in the kitchen ... the upper sash, the lower sash ... very detailed"):
// "4th room from north", "2nd window from south", laundry / recycle / compactor rooms, window sash, glass pane, counterbalance.
const SIDE = "(?:NORTH|SOUTH|EAST|WEST)";
const ROOM = `\\d{1,2}(?:ST|ND|RD|TH) (?:ROOM|BEDROOM|BATHROOM|WINDOW|DOOR) FROM (?:THE )?${SIDE}|ROOM ${SIDE} \\d{1,2}|LAUNDRY ROOM|RECYCLE ROOM|COMPACTOR (?:CLOSET|ROOM)|KITCHEN|BATHROOM|BEDROOM|LIVING ROOM|DINING ROOM|FOYER|HALLWAY|PUBLIC HALL(?:WAY)?|HALL|LOBBY|VESTIBULE|CORRIDOR|STAIR(?:S|CASE|WELL)?|ROOF|BASEMENT|CELLAR|BOILER ROOM|CLOSET|ENTRANCE|COURTYARD|YARD|FIRE ESCAPE`;
const FIX = "GLASS PANES?|WINDOW GUARDS?|(?:UPPER |LOWER )?SASH(?:ES)?|COUNTER ?BALANCES?|WINDOWS?|DOORS?|CEILING|WALLS?|FLOOR(?:ING)?|SINK|WASH BASIN|BASIN|TUB|BATHTUB|SHOWER|TOILET|RADIATORS?|OUTLETS?|LIGHT(?:ING)?|FIXTURES?|CABINETS?|STOVE|RANGE|REFRIGERATOR|FAUCET|TILES?|PIPES?|BELL|INTERCOM|SMOKE DETECTOR|CARBON MONOXIDE DETECTOR";
// Photo labels up to 48 letters (15 Dec: "4th room from north window upper sash" must fit; was 30).
export const SPOT_MAX = 48;
// HPD's short forms and words broken by its line ends: "BLDG" -> building, "STY" -> story, "IST" -> 1st, "LIVINGROOM".
export function tidyHpd(t: string) {
  return t.replace(/\bBLDG\b\.?/g, "BUILDING").replace(/\bB(?:UU|LU)I?LDING\b/g, "BUILDING").replace(/\bSTY\b\.?/g, "STORY").replace(/\bIST\b/g, "1ST")
    .replace(/\bLIVINGROOM\b/g, "LIVING ROOM").replace(/\bBATH ROOM\b/g, "BATHROOM").replace(/\bBED ROOM\b/g, "BEDROOM").replace(/\bCOUNTERBALANCE/g, "COUNTER BALANCE")
    .replace(/\b(APT|APARTMENT)\s*#\s*/g, "$1 ").replace(/\bT HE\b/g, "THE");
}
const nice = (v: string) => { const t = v.toLowerCase().replace(/\s+/g, " ").replace(/[\s/&,-]+$/, "").replace(/\bapt ([0-9a-z-]+)/g, (_m, n: string) => `apt ${n.toUpperCase()}`).trim(); const cut = t.length > SPOT_MAX ? t.slice(0, SPOT_MAX).replace(/\s+\S*$/, "").replace(/\s+(and|or|&|to|the|of|at|in)$/, "") : t; return cut ? cut[0].toUpperCase() + cut.slice(1) : ""; };
export function workRooms(desc: string): string[] {
  const text = tidyHpd(String(desc || "").replace(/\r?\n/g, " ").split(/CONTRACTOR MUST|NOTE\s*\d*\s*[:-]/i)[0].replace(/\s+/g, " ").toUpperCase());
  const listed = workNumbered(text);
  if (listed.length > 1) return listed;
  const out: string[] = [];
  const add = (v: string) => { const n = nice(v); if (n && n.length > 2 && !out.some((o) => o.toLowerCase() === n.toLowerCase())) out.push(n); };
  // "MAKE APT 6B DOOR SELF CLOSE", "AT APT#1B ENTRANCE DOOR": the apartment's own door, with its number.
  for (const m of text.matchAll(/\b(?:APT|APARTMENT)\s+([0-9]{1,4}[A-Z]?|[A-Z]{1,2}-?[0-9]{0,4})\s+(ENTRANCE\s+)?DOOR\b/g)) add(`Apt ${m[1]} entrance door`);
  // "UPPER SASH COUNTER BALANCE AT WINDOW IN THE 4TH ROOM FROM NORTH" -> "4th room from north window upper sash".
  const sash = text.match(/\b(UPPER|LOWER) SASH/);
  for (const m of text.matchAll(new RegExp(`\\bWINDOWS?\\s+(?:IN|OF|AT|ON)\\s+(?:THE\\s+)?(${ROOM})\\b`, "g"))) add(`${m[1]} window${sash ? ` ${sash[1]} sash` : ""}`);
  for (const m of text.matchAll(/\bAT\s+(?:THE\s+)?([A-Z0-9 /&-]+?)(?=[.:;,/]|\bLOCATED\b|\bLOCATION\b|\bAT\b|\bIN PROPER\b|$)/g)) {
    const v = m[1].trim().replace(/\s+(AND|OR|&)$/, "");
    if (/\b(IN THE|LEADING|FROM)\b/.test(v)) continue;
    if (/^(APT|APARTMENT)\b/.test(v) || /^\d/.test(v) || /^(LEAST|ALL|EACH|ONCE|NO|A|AN)\b/.test(v) || v.split(" ").length > 6) continue;
    if (new RegExp(`\\b(${ROOM}|${FIX})\\b`).test(v)) add(v);
  }
  for (const m of text.matchAll(new RegExp(`\\b(${FIX})\\s+(?:IN|OF|AT|ON)\\s+(?:THE\\s+)?(${ROOM})\\b`, "g"))) add(`${m[2]} ${m[1]}`);
  for (const m of text.matchAll(new RegExp(`\\b(${ROOM})\\s+(${FIX})\\b`, "g"))) add(`${m[1]} ${m[2]}`);
  for (const m of text.matchAll(new RegExp(`\\b(${ROOM})\\b`, "g"))) add(m[1]);
  return out.slice(0, 6);
}

// 🚪 11 Dec (owner: "if there is multiple doors it should know that is multiple doors", ER07755 lists 10): when HPD numbers
// the work "1) AT HOPPER DOOR … 2) AT STAIR A BULKHEAD DOOR … 10) AT BUILDING ENTRANCE DOOR", every number is its own place
// ("#1 Hopper door" … "#10 Building entrance door"), so the worker is asked for each one and none is missed.
export function workNumbered(desc: string): string[] {
  return workNumberedItems(desc).map((it) => it.label);
}

// The same numbered list with each item's own words (the invoice reads its materials item by item, 11 Dec).
export function workNumberedItems(desc: string): { n: number; label: string; text: string }[] {
  const text = tidyHpd(String(desc || "").replace(/\s+/g, " ").toUpperCase());
  const marks: { n: number; at: number; end: number }[] = [];
  // "1.REPLACE THE BROKEN GLASS PANE" (no space after the number) counts too.
  for (const m of text.matchAll(/(?:^|[\s.:;,])#?\s?(\d{1,2})\s?[)\-:.]\s*(?=[A-Z]{2})/g)) {
    if (Number(m[1]) !== marks.length + 1) continue; // 1, 2, 3 … in order (a repeated "8)" stays inside item 8)
    marks.push({ n: Number(m[1]), at: m.index!, end: m.index! + m[0].length });
  }
  if (marks.length < 2) return [];
  return marks.slice(0, 20).map((k, i) => {
    const part = text.slice(k.end, marks[i + 1]?.at ?? text.length);
    const at = part.match(/^\s*(?:AT|LOCATED AT)\s+:?\s*(?:THE\s+)?([A-Z0-9 /&'-]+?)(?=\s*(?:\.{1,}|,|;|:|\bLOCATED\b|\bMAKE\b|\bREPLACE\b|\bINSTALL\b|\bREPAIR\b|$))/);
    // An item that starts with the work ("REPLACE THE BROKEN GLASS PANE AT BATHROOM") is named by the thing and the room:
    // "Bathroom glass pane"; "REPAIR ... AT 2ND WINDOW FROM SOUTH" -> "2nd window from south".
    let raw = at ? at[1] : "";
    if (!raw || /^\s*(?:REPAIR|REPLACE|INSTALL|MAKE|PROVIDE|REMOVE|SUPPLY|PROPERLY|TRACE)\b/.test(part)) {
      const fr = part.match(new RegExp(`\\b(${FIX})\\s+(?:IN|OF|AT|ON)\\s+(?:THE\\s+)?(${ROOM})\\b`));
      const spot = part.match(new RegExp(`\\b(\\d{1,2}(?:ST|ND|RD|TH) (?:ROOM|BEDROOM|BATHROOM|WINDOW|DOOR) FROM (?:THE )?${SIDE})`));
      raw = fr ? `${fr[2]} ${fr[1]}` : spot ? spot[1] : raw;
    }
    const name = nice((raw || part.split(/[.,;:]/)[0]).replace(/\s+(AND|OR|&)$/, "")) || "Item";
    // "#10 Building entrance door": the worker page keeps a place to SPOT_MAX letters, numbers, spaces and # (cleanSpot).
    const label = `#${k.n} ${name}`.replace(/[^\p{L}\p{N} #'-]/gu, "").replace(/\s+/g, " ");
    return { n: k.n, label: label.length > SPOT_MAX ? label.slice(0, SPOT_MAX).replace(/\s+\S*$/, "") : label, text: part.trim() };
  });
}

// 📍 The different places HPD's description names, one per place: "Kitchen faucet" and "Kitchen" are the same place
// (the shorter one is inside the longer one), so they count once. 4 Dec (owner: "if there's only one location you
// automatically do that for him ... if there's two locations then you ask the worker"): one place = picked by itself.
export function workPlaces(rooms: string[]): string[] {
  const words = (v: string) => ` ${v.toLowerCase()} `;
  return rooms.filter((r) => !rooms.some((o) => o.length > r.length && words(o).includes(words(r))));
}

// The one place to label the photos with, or "" when the worker must pick: one place, or several spots of the same room
// ("Bathroom ceiling" + "Bathroom wall" = the bathroom). Two rooms (bathroom and hallway) = ask the worker.
export function workOnePlace(rooms: string[]): string {
  const places = workPlaces(rooms);
  if (places.length === 1) return places[0];
  if (!places.length) return "";
  const words = (v: string) => ` ${v.toLowerCase()} `;
  return rooms.find((r) => places.every((p) => words(p).includes(words(r)))) || "";
}
