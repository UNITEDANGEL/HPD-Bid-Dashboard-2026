// Invoice material list built from the job's scope of work.
// The invoice has 12 material rows.
// 11 Dec (owner: "the invoice is the material list ... calculate everything from the description ... just put the name of
// the material ... we don't need any quantity ... be very specific with the details ... how many doors"): each numbered item
// of HPD's description is read on its own, the material names say which doors / places they are for, and the quantity
// stays empty (only a size the owner measured himself still fills it). The everyday basics come after, if rows are left.

import { workNumberedItems } from "./crew-share";
import { materialList } from "./material-list";

export type InvoiceMaterial = { name: string; qty: string };

export const INVOICE_MATERIAL_ROWS = 12;

// Used on every job where work was done (after the job's own materials).
const BASIC_MATERIALS = ["SCREWS", "TRASH BAGS", "DISPOSABLE RAGS", "WD-40"];

// Each test runs on the words as written AND with every space taken out, because HPD's PDF text breaks words
// ("HOPP ER DOOR", "DO OR"). Order is the order they print.
type Rule = { test: RegExp; name: string | ((text: string) => string); skipIf?: RegExp };

const RULES: Rule[] = [
  { test: /NEWHOPPERDOOR|HOPPERDOORANDFRAME/, name: (t) => `${/FIRERATED/.test(t) ? "FIRE RATED " : ""}HOPPER DOOR AND FRAME` },
  { test: /(?:INSTALLNEW|SUPPLYANDINSTALL(?:NEW)?|REPLACE\w{0,20}WITHNEW)(?:FIRERATED|METAL|STEEL|WOOD|KALAMEIN|SOLIDCORE|ENTRANCE|APARTMENT)*DOOR(?!CLOSER|SWEEP|STOP|KNOB|HANDLE|VIEWER)/, name: (t) => `${/FIRERATED/.test(t) ? "FIRE RATED " : ""}DOOR${/DOORANDFRAME/.test(t) ? " AND FRAME" : ""}`, skipIf: /HOPPERDOOR/ },
  { test: /HINGE/, name: "SELF CLOSING HINGES", skipIf: /HEAVYDUTYHINGE|BUTTHINGE/ },
  { test: /HEAVYDUTYHINGE|BUTTHINGE/, name: "HEAVY DUTY HINGES" },
  { test: /CLOSER/, name: "DOOR CLOSER" },
  { test: /MORTISE/, name: (t) => (/MORTISELATCH/.test(t) ? "MORTISE LATCH SET" : "MORTISE LOCKSET") },
  { test: /PUSHBAR|PUSHPADDLE|PANICBAR|PANICDEVICE|PANICHARDWARE|EXITDEVICE/, name: (t) => (/PUSHPADDLE/.test(t) ? "PUSH PADDLE / PANIC BAR" : "PUSH BAR / PANIC BAR") },
  { test: /ADAMRITE/, name: "ADAM RITE LOCK" },
  { test: /PASSAGE(?:LOCK|SET|LATCH)/, name: (t) => (/PASSAGELATCH/.test(t) ? "PASSAGE LATCH SET" : "PASSAGE LOCK") },
  { test: /LATCHSET/, name: "LATCH SET", skipIf: /MORTISE|PASSAGE(?:LOCK|SET|LATCH)/ },
  { test: /LOCKSET|NEWLOCK|DEFECTIVELOCK|DEADBOLT/, name: "LOCKSET", skipIf: /MORTISE|ADAMRITE|PASSAGE(?:LOCK|SET|LATCH)/ },
  { test: /CYLINDER/, name: "LOCK CYLINDER" },
  { test: /STRIKE/, name: "STRIKE PLATE" },
  { test: /KICKPLATE/, name: "KICK PLATE" },
  { test: /PEEPHOLE|DOORVIEWER/, name: "DOOR VIEWER" },
  { test: /SADDLE|THRESHOLD/, name: "DOOR SADDLE" },
  { test: /DOORSWEEP/, name: "DOOR SWEEP" },
  { test: /WEATHERSTRIP/, name: "WEATHER STRIPPING" },
  { test: /SPRINGBALANCE/, name: "SPRING BALANCE" },
  { test: /SASH/, name: "SASH HARDWARE" },
  { test: /WINDOWGUARD/, name: "WINDOW GUARD" },
  { test: /GLASS|GLAZ/, name: "GLASS / GLAZING COMPOUND" },
  { test: /SMOKE(?:DETECTOR|ALARM)|CARBONMONOXIDE|CODETECTOR/, name: "SMOKE / CO DETECTOR" },
  { test: /PLASTER|SPACKLE|JOINTCOMPOUND/, name: "PLASTER / JOINT COMPOUND" },
  { test: /SHEETROCK|DRYWALL|GYPSUM/, name: "SHEETROCK" },
  { test: /PAINT/, name: "PAINT" },
  { test: /WOODFLOOR|FLOORING|FLOORBOARD/, name: "WOOD FLOORING" },
  { test: /TILE/, name: "TILES / ADHESIVE" },
  { test: /LEAK|PIPE|VALVE|FAUCET|DRAIN/, name: "PLUMBING FITTINGS / TEFLON TAPE" },
  { test: /CAULK/, name: "CAULKING" },
];

const tight = (s: string) => String(s || "").toUpperCase().replace(/\s+/g, "");

// The material names one piece of HPD's text calls for, in print order.
export function materialNames(scope: string): string[] {
  const spaced = String(scope || "").toUpperCase().replace(/\s+/g, " ");
  const compact = tight(scope);
  const hit = (re: RegExp) => re.test(spaced) || re.test(compact);
  const out: string[] = [];
  for (const rule of RULES) {
    if (!hit(rule.test) || (rule.skipIf && hit(rule.skipIf))) continue;
    const name = typeof rule.name === "function" ? rule.name(compact) : rule.name;
    if (!out.includes(name)) out.push(name);
  }
  return out;
}

// Kept for older callers: the job's own materials as rows, no quantity.
export function materialsFromScope(scope: string): InvoiceMaterial[] {
  return materialNames(scope).map((name) => ({ name, qty: "" }));
}

// "DOOR CLOSER - 2 DOORS: #2 STAIR A BULKHEAD DOOR, #3 STAIR B BULKHEAD DOOR" (short form "(#2, #3)" when that is too long).
function withPlaces(name: string, items: { label: string; text: string }[]) {
  const labels = items.map((it) => it.label);
  const up = labels.map((l) => l.toUpperCase());
  if (up.length === 1) return `${name} - ${up[0]}`;
  const says = (re: RegExp) => items.every((it) => re.test(it.label.toUpperCase()) || re.test(tight(it.text)));
  const kind = says(/DOOR/) && !says(/WINDOW/) ? "DOORS" : says(/WINDOW/) && !says(/DOOR/) ? "WINDOWS" : "PLACES";
  const long = `${name} - ${up.length} ${kind}: ${up.join(", ")}`;
  return long.length <= 80 ? long : `${name} - ${up.length} ${kind} (${up.map((l) => l.split(" ")[0]).join(", ")})`;
}

// Full invoice list for a work package: the job's own materials (item by item when HPD numbers the work), then basics.
// measured: the square feet the owner measured on the bid (📏 kept with the job): sheetrock, paint, tile and
// flooring get the amounts from What to buy; nothing else gets a quantity.
export function invoiceMaterials(scope: string, measured: Record<string, number> = {}): InvoiceMaterial[] {
  const items = workNumberedItems(scope);
  const rows: InvoiceMaterial[] = [];
  if (items.length > 1) {
    const where = new Map<string, { label: string; text: string }[]>();
    for (const it of items) for (const name of materialNames(it.text)) where.set(name, [...(where.get(name) || []), it]);
    // Materials named outside the numbered items (a note at the end) still count, without a place.
    for (const name of materialNames(scope)) if (!where.has(name)) where.set(name, []);
    for (const [name, at] of where) rows.push({ name: at.length ? withPlaces(name, at) : name, qty: "" });
  } else {
    rows.push(...materialsFromScope(scope));
  }
  if (Object.keys(measured).length) {
    const buy = materialList(scope, measured);
    const amount = (test: (item: string, unit: string) => boolean) => buy.find((b) => b.qty != null && test(b.item, b.unit))?.qty || 0;
    const set: Record<string, string> = {};
    const sheets = amount((i, u) => u === "sheets" && /sheetrock/.test(i)); if (sheets) set.SHEETROCK = `${sheets} SHEETS`;
    const paint = amount((i, u) => u === "gal" && /^paint/.test(i)); if (paint) set.PAINT = `${paint} GAL`;
    const tile = amount((i, u) => u === "boxes" && /tile/.test(i)); if (tile) set["TILES / ADHESIVE"] = `${tile} BOX`;
    const wood = amount((i, u) => u === "boxes" && /flooring/.test(i)); if (wood) set["WOOD FLOORING"] = `${wood} BOX`;
    for (const r of rows) { const key = r.name.split(" - ")[0]; if (set[key]) r.qty = set[key]; }
  }
  for (const name of BASIC_MATERIALS) if (rows.length < INVOICE_MATERIAL_ROWS) rows.push({ name, qty: "" });
  return rows.slice(0, INVOICE_MATERIAL_ROWS);
}

// Editable text form: one material per line ("QTY ITEM" when there is a quantity, else just the name).
export function materialsToText(rows: InvoiceMaterial[]) {
  return rows.map((row) => `${row.qty} ${row.name}`.trim()).join("\n");
}

export function materialsFromText(text: string): InvoiceMaterial[] {
  return String(text || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      // Quantity first, optionally with a unit: "1 DOOR CLOSER", "1 SET SELF CLOSING HINGES"; a plain name has none.
      const match = line.match(/^(\d+(?:\.\d+)?(?:\s*(?:SETS?|SHEETS?|PCS?|BOX(?:ES)?|ROLLS?|GAL)\b)?)\s*[xX]?\s+(.+)$/i);
      return match ? { qty: match[1].toUpperCase(), name: match[2].trim().toUpperCase() } : { qty: "", name: line.toUpperCase() };
    })
    .slice(0, INVOICE_MATERIAL_ROWS);
}
