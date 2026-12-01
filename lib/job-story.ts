// 📖 Every bid in 3 plain sentences (plan item 64, 1 Dec): above HPD's capitals, the job told in 3 short sentences:
// 1) what to fix and how big, 2) where in the building, 3) the hard part (lead, asbestos, mold, Secure Tech lock,
// electric strike) or that there's none. Built from the job text by rules (lib/job-summary.ts), no paid AI.
import { jobSummary, type SummaryLine } from "./job-summary";
import { normalizeTerms } from "./construction-terms";

// "120 sq ft of vinyl floor", "door closer on 2 doors", "2 × electric strike"; one door / window says no number.
function part(l: SummaryLine) {
  const n = name(l);
  if (l.unit === "sqft") return l.qty ? `${l.qty} sq ft of ${n}` : n;
  if (l.unit === "door" && l.qty > 1) return `${n} on ${l.qty} doors`;
  if (l.unit === "window" && l.qty > 1) return `${n} on ${l.qty} windows`;
  if (l.unit === "each" && l.qty > 1) return `${l.qty} × ${n}`;
  return n;
}

function name(l: SummaryLine) {
  const n = l.key === "floor" && l.detail ? l.detail : l.label;
  return n.replace(/^[A-Z][a-z]/, (s) => s.toLowerCase()).replace(/^secure tech/i, "Secure Tech");
}

const andList = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

// The hard parts that change the price or need a special crew.
const HARD: [RegExp, string][] = [
  [/\blbp\b|lead[- ]based|lead[- ]safe|lead paint|lead (?:hazard|abatement|dust|wipe|clearance)|\bxrf\b/, "lead paint (lead-safe work rules)"],
  [/asbestos|\bacm\b/, "asbestos (needs a licensed abatement company)"],
  [/\bmou?ld\b/, "mold"],
  [/secur\w*\s*tech|securitech/, "a Secure Tech lock"],
  [/(?:electric|electronic) strike/, "an electric strike"],
  [/fire[- ]?rated|type[- ]?x/, "fire-rated material"],
  [/scaffold|sidewalk shed|swing stage/, "scaffold"],
];

export function jobStory(description: string): string[] {
  const raw = String(description || "");
  if (!raw.trim()) return [];
  const s = jobSummary(raw);
  const text = normalizeTerms(raw).replace(/\s+/g, " ").toLowerCase().replace(/contractor must (contact|sign)[\s\S]*$/i, " ");

  // 1) What to fix, how big.
  const parts = s.lines.filter((l) => l.key !== "aep").map(part);
  const sqft = s.lines.filter((l) => l.unit === "sqft").reduce((t, l) => t + l.qty, 0);
  const what = parts.length
    ? `Fix: ${andList(parts.length > 4 ? [...parts.slice(0, 3), `${parts.length - 3} more things`] : parts)}${sqft && s.lines.filter((l) => l.unit === "sqft" && l.qty).length > 1 ? ` (about ${sqft} sq ft in all)` : ""}.`
    : "Fix: a general repair (HPD's text below says what).";

  // 2) Where.
  const places = [...s.where, ...s.rooms];
  const here = places.length ? `Where: ${andList(places)}.` : "Where: HPD doesn't say the spot; check the address and ask the super.";

  // 3) The hard part.
  const hard = [...new Set(HARD.filter(([re]) => re.test(text)).map(([, w]) => w))];
  if (s.lines.some((l) => l.key === "aep")) hard.push("an AEP building (HPD's Alternative Enforcement Program)");
  const guess = /approx/.test(text) && sqft ? " Sizes are HPD's guess: measure on site." : "";
  const watch = hard.length ? `Watch out: ${andList(hard)}.${guess}` : `Nothing special: no lead, asbestos or special lock.${guess}`;

  return [what, here, watch];
}
