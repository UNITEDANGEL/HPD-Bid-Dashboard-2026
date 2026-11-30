// 🔤 Construction words (owner, 30 Nov: "you need to understand that SQFT means square feet. This is a construction
// business so you need to know all the terms ... give me a better summary"). HPD writes job descriptions in capitals
// full of trade shorthand (SQFT, LF, CY, GWB, VCT, W/, BLDG, APT, 3RD FL, (07 NOS)...). This one list is used three
// ways: the voice says the words in full ("120 square feet", not "S Q F T"), the job card explains the shorthand
// ("GWB = sheetrock"), and the job reader sees the real word behind a short spelling (SHTRK = sheetrock), so the
// summary and "My price" pick up the work.

// [shorthand as HPD writes it, what it means in plain words, the pattern that finds it]
// Patterns are tried on the original text; capitals-only ones (no "i" flag) are words that are also normal English
// in lower case (FL, PH, BR, RM, ENT, KIT).
export const TERMS: [short: string, meaning: string, re: RegExp][] = [
  ["SQ FT", "square feet", /\b(?:sq\.?\s*f(?:ee)?t\.?|sqft|sq\.?\s*f\.?|s\/f)(?=\W|$)|(?<=\d\s?)s\.?f\.?(?=[\s,.;)]|$)/gi],
  ["LF", "linear feet (length along a wall, pipe or railing)", /\b(?:lin(?:ear)?\.?\s*f(?:ee)?t\.?|l\.f\.?)(?=\W|$)|(?<=\d\s?)lf\b/gi],
  ["CY", "cubic yards (rubbish / debris volume)", /\b(?:cu\.?\s*y(?:ar)?ds?\.?|c\.y\.?)(?=\W|$)|(?<=\d\s?)cy\b/gi],
  ["CU FT", "cubic feet", /\bcu\.?\s*f(?:ee)?t\.?(?=\W|$)/gi],
  ["FT", "feet", /(?<=\d\s?)(?:ft\.?|')(?=[\s,.;)x]|$)/gi],
  ["IN", "inches", /(?<=\d\s?)(?:in\.|")(?=[\s,.;)x]|$)/gi],
  ["APPROX", "approximately (HPD's guess: measure it on site)", /\bapprox\.?(?=\W|$)/gi],
  ["W/", "with", /\bw\/(?!o)\s?/gi],
  ["W/O", "without", /\bw\/o\b/gi],
  ["GWB", "sheetrock (gypsum wall board)", /\bgwb\b/gi],
  ["GYP BD", "sheetrock (gypsum board)", /\bgyp\.?\s*(?:bd|board)\b\.?/gi],
  ["SHTRK", "sheetrock", /\b(?:shtrk|sheetrk|sht\.?\s*rk|sheet\s*rock)\b/gi],
  ["VCT", "vinyl composition tile", /\bvct\b/gi],
  ["CER", "ceramic", /\b[cC][eE][rR]\.(?=\s)|\bCER\b/g],
  ["ACM", "asbestos-containing material (needs a licensed abatement company)", /\bacm\b/gi],
  ["LBP", "lead-based paint (lead-safe work rules apply)", /\blbp\b/gi],
  ["GFCI", "GFCI outlet (shock-safe outlet for kitchens and bathrooms)", /\bgfc?i\b/gi],
  ["CO", "carbon monoxide", /\bC\/?O\b(?=\s*(?:detector|alarm|det\.|DETECTOR|ALARM|DET\.|Detector|Alarm))/g],
  ["DET", "detector", /\bdet\.(?=\s|$)/gi],
  ["BLDG", "building", /\bbldg\.?(?=\W|$)/gi],
  ["APT", "apartment", /\bapt\.?(?=\W|$)/gi],
  ["FL", "floor", /(?<=\d(?:ST|ND|RD|TH|st|nd|rd|th)?\s?)FL\b\.?|\bFLR\b\.?/g],
  ["STY", "story (floor)", /\bsty\b\.?/gi],
  ["ENT", "entrance", /\bENT\b\.?/g],
  ["PH", "penthouse", /\bPH\b/g],
  ["BR", "bedroom", /\bBR\b|\bBDRM\b/g],
  ["LR", "living room", /\bLR\b/g],
  ["KIT", "kitchen", /\bKIT\b\.?|\bKITCH\b/g],
  ["BTHRM", "bathroom", /\bb(?:a)?th\.?\s?rm\b/gi],
  ["RM", "room", /\bRM\b/g],
  ["NOS", "pieces (how many)", /(?<=\(\s*\d{1,3}\s*)nos?\b\.?/gi],
  ["PCS", "pieces", /\bpcs\b\.?/gi],
  ["EA", "each", /(?<=\d\s?)EA\b\.?|\bEA\.(?=\s)/g],
  ["QTY", "quantity", /\bqty\b\.?/gi],
  ["MAX", "maximum", /\bmax\.(?=\s)|\bMAX\b/g],
  ["MIN", "minimum", /\bMIN\.(?=\s)/g],
  ["DIA", "diameter", /\bdia\.?(?=\s)/gi],
  ["THK", "thick", /\bthk\b\.?/gi],
  ["GA", "gauge (metal thickness)", /(?<=\d\s?)ga\b\.?/gi],
  ["S/S", "stainless steel", /\bs\/s\b/gi],
  ["ELEC", "electrical", /\belec\.?(?=\s)/gi],
  ["EXIST'G", "existing", /\bexist(?:'g|g|\.)(?=\W|$)/gi],
  ["REPL", "replace", /\brepl\.?(?=\s)/gi],
  ["INSTL", "install", /\binstl\b\.?/gi],
  ["NEC", "necessary", /\bnecc?\.(?=\s)/gi],
  ["TBD", "to be decided", /\btbd\b/gi],
  ["N/A", "not needed / does not apply", /\bn\/a\b/gi],
  ["OMO", "HPD work order number", /\bomo\b/gi],
  ["AEP", "Alternative Enforcement Program (HPD's list of the worst buildings)", /\baep\b/gi],
  ["DOB", "Department of Buildings", /\bdob\b/gi],
];

// What the voice says for each shorthand (shorter than the explanation on the card).
const SAY: Record<string, string> = {
  "SQ FT": "square feet", LF: "linear feet", CY: "cubic yards", "CU FT": "cubic feet", FT: "feet", IN: "inches",
  APPROX: "approximately", "W/": "with ", "W/O": "without", GWB: "sheetrock", "GYP BD": "sheetrock", SHTRK: "sheetrock",
  VCT: "vinyl tile", CER: "ceramic", ACM: "asbestos material", LBP: "lead paint", GFCI: "G F C I", CO: "carbon monoxide",
  DET: "detector", BLDG: "building", APT: "apartment", FL: "floor", STY: "story", ENT: "entrance", PH: "penthouse",
  BR: "bedroom", LR: "living room", KIT: "kitchen", BTHRM: "bathroom", RM: "room", NOS: "pieces", PCS: "pieces", EA: "each",
  QTY: "quantity", MAX: "maximum", MIN: "minimum", DIA: "diameter", THK: "thick", GA: "gauge", "S/S": "stainless steel",
  ELEC: "electrical", "EXIST'G": "existing", REPL: "replace", INSTL: "install", NEC: "necessary", TBD: "to be decided",
  "N/A": "not needed", OMO: "O M O", AEP: "A E P", DOB: "D O B",
};

// The words said out loud: "APPROX 120 SQ.FT. OF GWB AT 3RD FL" -> "approximately 120 square feet of sheetrock at 3RD
// floor". "12" X 12"" -> "12 inches by 12 inches".
export function sayTerms(text: string) {
  let out = String(text || "").replace(/(\d\s*["']?)\s*[xX×]\s*(?=\d)/g, "$1 by ");
  for (const [short, , re] of TERMS) out = out.replace(re, () => ` ${SAY[short] || short} `.replace(/ {2,}/g, " "));
  return out.replace(/ {2,}/g, " ").replace(/ ([,.;:)])/g, "$1").trim();
}

// The shorthand in a job, explained (each once, in the order it first shows up): [["SQ FT", "square feet"], ...].
// Only real shorthand: a plain word ("with") is not listed.
export function termsIn(text: string, max = 10): [string, string][] {
  const t = String(text || "");
  const found: [number, string, string][] = [];
  for (const [short, meaning, re] of TERMS) {
    if (["OMO"].includes(short)) continue; // the owner knows their own work order numbers
    re.lastIndex = 0;
    const m = re.exec(t); re.lastIndex = 0;
    if (m) found.push([m.index, short, meaning]);
  }
  return found.sort((a, b) => a[0] - b[0]).slice(0, max).map(([, s, m]) => [s, m]);
}

// For the job reader (lower case, like lib/bid-price workText): short spellings become the words the work list
// knows ("shtrk" -> "sheetrock", "gyp bd" -> "gypsum board", "cer." -> "ceramic", "w/" -> "with").
export function normalizeTerms(text: string) {
  return String(text || "")
    .replace(/\b(?:shtrk|sheetrk|sht\.?\s*rk)\b/gi, "sheetrock")
    .replace(/\bgyp\.?\s*(?:bd|board)\b\.?/gi, "gypsum board")
    .replace(/\b[cC][eE][rR]\.(?=\s)|\bCER\b/g, "ceramic")
    .replace(/\bw\/o\b/gi, "without").replace(/\bw\/(?!o)\s?/gi, "with ")
    .replace(/\bs\/f\b/gi, "sq ft")
    .replace(/\bb(?:a)?th\.?\s?rm\b/gi, "bathroom").replace(/\bBDRM\b/g, "bedroom")
    .replace(/\bKITCH\b/g, "kitchen")
    .replace(/\bdet\.(?=\s|$)/gi, "detector")
    .replace(/\belec\.(?=\s)/gi, "electrical")
    .replace(/\binstl\b\.?/gi, "install")
    .replace(/\brepl\.(?=\s)/gi, "replace");
}
