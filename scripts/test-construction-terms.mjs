// 🔤 Construction words (owner, 30 Nov: "SQFT means square feet ... know all the terms"): the voice says HPD's
// shorthand in full, the job card explains it, and short spellings (SHTRK, GYP BD, CER.) are read as the work.
import assert from "node:assert/strict";
import { loadLib } from "./daily-report.mjs";

const { sayTerms, termsIn, normalizeTerms } = await loadLib("construction-terms");
const { jobSummary, lineText } = await loadLib("job-summary");
const { speechText } = await loadLib("speak");

// Said in full.
assert.equal(sayTerms("REMOVE APPROX 120 SQFT OF GWB"), "REMOVE approximately 120 square feet OF sheetrock");
assert.equal(sayTerms("PAINT 500 SQ.FT. AT 3RD FL"), "PAINT 500 square feet AT 3RD floor");
assert.match(sayTerms("INSTALL 20 LF OF RAILING W/ BRACKETS"), /20 linear feet OF RAILING with BRACKETS/);
assert.match(sayTerms("REMOVE 5 CU YDS OF RUBBISH"), /5 cubic yards OF RUBBISH/);
assert.match(sayTerms('12" X 12" CER. TILES'), /12 inches by 12 inches ceramic TILES/);
assert.match(sayTerms("BLDG ENT DOOR APT 4B"), /building entrance DOOR apartment 4B/);
assert.match(sayTerms("TREADS AND RISERS (07 NOS)"), /\(07 pieces\)/);
assert.match(sayTerms("INSTALL CO DETECTOR"), /carbon monoxide DETECTOR/);
// Normal words are left alone.
assert.equal(sayTerms("Close the door in the kitchen. Call the super."), "Close the door in the kitchen. Call the super.");
assert.equal(sayTerms("Flooring at the front entrance"), "Flooring at the front entrance");
// The voice (every spoken line) uses it.
assert.match(speechText("Vinyl floor · 120 SQ FT"), /120 square feet/);

// Explained on the job card, once each, in order.
assert.deepEqual(termsIn("REMOVE APPROX 120 SQ FT OF GWB. INSTALL 120 SQFT GWB. VCT FLOOR AT APT 3").map(([s]) => s), ["APPROX", "SQ FT", "GWB", "VCT", "APT"]);
assert.deepEqual(termsIn("Replace the lock on the door"), []);

// Short spellings read as the work.
assert.equal(normalizeTerms("REPAIR SHTRK W/ GYP BD"), "REPAIR sheetrock with gypsum board");
assert.ok(jobSummary("PATCH AND REPAIR DEFECTIVE SHTRK AT BTHRM CEILING APPROX 30 SQFT").lines.map(lineText).some((l) => /Sheetrock/.test(l) && /30 sq ft/.test(l)));
assert.ok(jobSummary("REPLACE CER. FLOOR TILES IN BATH APPROX 12 S/F").lines.map(lineText).includes("Ceramic floor · 12 sq ft"));
console.log("PASS construction terms: SQ FT / LF / CY / inches said in full, GWB = sheetrock, BLDG / APT / FL, (07 NOS) = pieces, CO detector, plain words untouched, card explains shorthand, SHTRK / GYP BD / CER. read as the work");
