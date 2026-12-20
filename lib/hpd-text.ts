// 📖 20 Dec (owner: "hpd full text make better"): HPD's own words, easier to read. Nothing is reworded: the
// division header becomes a small tag, the "AT APT # .." line becomes the 📍 where line, and the rest are one line
// each in normal capitals (apartment numbers, HPD, NYC and the like stay upper case).

const KEEP_UPPER = new Set(["HPD", "NYC", "OMO", "ITB", "TEST", "PVC", "GFI", "GFCI", "HVAC", "LED", "AC", "DHW", "BR", "LR", "APT", "N/A", "ER", "EQ"]);

export function plainCase(line: string): string {
  const low = line.toLowerCase();
  const words = low.split(/(\s+)/).map((w) => {
    const bare = w.replace(/[^\w/#-]/g, "");
    if (!bare) return w;
    if (/\d/.test(bare) && /[a-z]/i.test(bare)) return w.toUpperCase(); // M7, 4B, 2ND stays as typed by HPD
    if (KEEP_UPPER.has(bare.toUpperCase())) return w.replace(bare, bare.toUpperCase());
    return w;
  });
  const s = words.join("");
  return s.replace(/^(\W*)(\w)/, (_, a: string, b: string) => a + b.toUpperCase());
}

export type HpdText = { tag: string; where: string; lines: string[] };

export function hpdTextParts(scope: string): HpdText {
  const raw = String(scope || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let tag = "";
  let where = "";
  const lines: string[] = [];
  for (const l of raw) {
    if (/EMERGENCY OPERATIONS DIVISION|ESSENTIAL SERVICE WORK/i.test(l) && l.length < 120) {
      if (/ESSENTIAL SERVICE/i.test(l)) tag = "Essential service work";
      else if (!tag) tag = "Emergency operations";
      continue;
    }
    if (!where && /^AT\s+(APT|APARTMENT|PUBLIC|BLDG|BUILDING|THE|BASEMENT|ROOF|CELLAR|HALL|ENTIRE)\b/i.test(l)) { where = plainCase(l.replace(/^AT\s+/i, "")); continue; }
    lines.push(plainCase(l));
  }
  return { tag, where, lines };
}
