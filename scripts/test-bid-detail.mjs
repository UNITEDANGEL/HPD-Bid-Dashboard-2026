// 📝 The bid in detail (owner, 1 Dec: "Make the summary of the bids better ... go into more details"): HPD's text in
// plain sections. Real invitation texts (shortened), no tenant names or phone numbers in the result.
import assert from "node:assert/strict";
import { loadLib } from "./daily-report.mjs";

const { bidDetail, detailSpeech, timeLines } = await loadLib("bid-detail");
const sec = (d, key) => (d.sections.find((s) => s.key === key) || { lines: [] }).lines;

// ER11561: two rooms, numbered with "****1.", a light fixture, a leak from above, a mortise lock.
let d = bidDetail(`AEP AT APT # C7 REPAIR WATER LEAK & WATER DAMAGED CEILING & WALL AT BATHROOM. REPLACE ENTRANCE DOOR MORTISE LOCK. ****1. BATHROOM CEILING & WEST WALL: TRACE, LOCATE, AND REPAIR THE SOURCE OF WATER LEAKS FROM THE APARTMENT ABOVE. REMOVE THE ENTIRE WATER-DAMAGED BATHROOM CEILING, APPROXIMATELY 40 SQ.FT., AND WEST WALL, APPROXIMATELY 15 SQ.FT. SUPPLY AND INSTALL NEW 5/8" GWB SHEETROCK AT THE CEILING AND WALL, INCLUDING TAPING, JOINT COMPOUND, ONE (1) COAT OF PRIMER, AND TWO (2) COATS OF FINISH PAINT. CAREFULLY REMOVE THE EXISTING ELECTRICAL LIGHT FIXTURE PRIOR TO THE WORK AND PROPERLY REINSTALL IT UPON COMPLETION. ****2. ENTRANCE DOOR LOCK: REMOVE AND REPLACE THE DEFECTIVE MORTISE LOCK AT THE APARTMENT ENTRANCE DOOR. TEST THE LOCK FOR PROPER OPERATION UPON COMPLETION OF THE WORK. *CONTRACTORS ARE REQUIRED TO DOCUMENT THEIR WORK BY TAKING PICTURES BEFORE, DURING AND AFTER THE JOB IS COMPLETED. THESE PHOTOS SHOULD BE SENT VIA EMAIL TO SMITHJ@HPD.NYC.GOV ALONG WITH THE AFFIDAVIT AND INVOICE. VENDOR MUST CONTACT CPM JOHN SMITH 212-555-0100 TO INFORM THE STARTING DATE.`,
  { bidDue: "2026-12-02", bidDueTime: "11:00 AM", workStart: "2026-12-04", workCompletion: "2026-12-18" });
let steps = sec(d, "steps");
assert.ok(steps.includes("📍 Bathroom ceiling & west wall") && steps.includes("📍 Entrance door lock"), "a heading per room / part");
assert.ok(steps.some((s) => /^Find and fix the source of water leaks from the apartment above\.$/.test(s)), "plain words: trace, locate and repair = find and fix");
assert.ok(steps.some((s) => /^Put in new 5\/8" sheetrock at the ceiling and wall, including taping, joint compound, 1 coat of primer, and 2 coats of finish paint\.$/.test(s)), "one (1) / two (2) kept whole; GWB = sheetrock");
assert.ok(steps.some((s) => /^Replace the defective mortise lock/.test(s)));
assert.ok(!steps.some((s) => /photo|contractor|vendor/i.test(s)), "HPD's paperwork rules are not steps");
assert.deepEqual(sec(d, "sizes").slice(0, 2), ["Bathroom ceiling & west wall · ceiling: 40 sq ft", "Bathroom ceiling & west wall · west wall: 15 sq ft"]);
assert.match(sec(d, "sizes").at(-1), /^Your price works from: .*Sheetrock \/ plaster · 55 sq ft/);
assert.ok(sec(d, "materials").includes('5/8" sheetrock, tape and joint compound') && sec(d, "materials").includes("Mortise lock"));
const watch = sec(d, "watch").join(" ");
assert.match(watch, /apartment above/);
assert.match(watch, /light fixture/);
assert.match(watch, /measure on site/);
assert.match(sec(d, "hpd")[0], /^Photos before, during and after, sent with the affidavit and invoice \(to smithj@hpd\.nyc\.gov\)\.$/);
assert.deepEqual(sec(d, "time"), ["Bid due Wed 12/2 by 11:00 AM.", "Work from Fri 12/4 to Fri 12/18: 14 days to finish if you win."]);
assert.ok(!JSON.stringify(d).includes("555-0100"), "no phone numbers");
// Owner, 14 Dec: the voice reads only the work, then the days to finish: no watch-outs, leak / risk notes, materials or paperwork.
const spoken = detailSpeech(d, { workStart: "2026-12-04", workCompletion: "2026-12-18" });
assert.ok(spoken.includes("Bathroom ceiling & west wall:"), spoken.join(" | "));
assert.equal(spoken.at(-1), "You have 14 days to finish this job.");
assert.ok(!spoken.some((t) => /watch out|careful|materials|HPD wants|nothing special|stop the leak first|measure on site|sheetrock, tape/i.test(t)), spoken.join(" | "));
assert.deepEqual(detailSpeech(d, { workCompletion: "12/23/2026" }).at(-1), "Finish this job by Wed 12/23.");
// Owner, 16 Dec: "tell me which borough ... number one, the first, 2nd, third ... how many items": the place and the count first, then Item 1, Item 2 ...
const told = detailSpeech(d, { workStart: "2026-12-04", workCompletion: "2026-12-18" }, { omo: "ER11561", borough: "BK", address: "123 Main St", pos: 2, of: 7 });
assert.equal(told[0], "Bid 2 of 7.");
assert.equal(told[1], "Brooklyn, 123 Main St, job ER11561.");
assert.match(told[2], /^This job is about: /);
const items = told.filter((t) => /^Item \d+: /.test(t));
assert.ok(items.length >= 3, told.join(" | "));
assert.equal(told[3], `There are ${items.length} items.`);
assert.deepEqual(items.map((t) => Number(/^Item (\d+)/.exec(t)[1])), items.map((_, i) => i + 1), "numbered 1, 2, 3 in order");
assert.match(told[told.indexOf("Bathroom ceiling & west wall:") + 1], /^Item \d+: Find and fix/, "the room is said, then its items");
assert.equal(told.at(-2), "That's all the items.");
assert.equal(told.at(-1), "You have 14 days to finish this job.");
assert.equal(detailSpeech(d, {}, { pos: 7, of: 7, skipped: true })[0], "Bid 7 of 7, the one you skipped.");

// ER11221: a list of rooms under one step: each room's size, no extra steps.
d = bidDetail("DEFECTIVE CEILING AND WALLS IN THE FOYER, LIVINGROOM, BEDROOM, KITCHEN AT APT 4D. DEMO THE DEFECTIVE PLASTER. SCRAPE, TAPE, PLASTER AND APPLY ONE COAT OF MOLD KILLING PRIMER/PAINT AND TWO COATS OF SEMI-GLASS PAINT TO THE ENTIRE CEILING AND WALLS OF ABOVE SURFACES, AS BELLOW: 1. BEDROOM APPROX. 432 SQ.FT. 2. LIVINGROOM APPROX. 480 SQ.FT. 3. FOYER APPROX. 456 SQ.FT. 4. KITCHEN APPROX. 256 SQ.FT.");
assert.deepEqual(sec(d, "sizes").slice(0, 4), ["Bedroom: 432 sq ft", "Living room: 480 sq ft", "Foyer: 456 sq ft", "Kitchen: 256 sq ft"]);
assert.deepEqual(sec(d, "steps"), ["Tear out the defective plaster.", "Scrape, tape, plaster and apply 1 coat of mold killing primer/paint and 2 coats of semi-gloss paint to the entire ceiling and walls of above surfaces."]);
assert.ok(sec(d, "materials").includes("Primer + 2 coats of paint (semi-gloss)") && sec(d, "materials").includes("Mold-killing primer"));

// ER11774: one long sentence with many jobs, "sf", bullets: one step each.
d = bidDetail("AEP APT 3 REPAIR CEILING WATER LEAK AT KITCHEN DEMO WATER LEAK DAMAGED CEILING AND SOUTH WALL IN KITCHEN (APPROX. 16 SF); TRACE, LOCATE AND REPAIR SOURCE OF LEAK, INSTALL NEW 5/8” MOLD RESISTANT SHEETROCK, TAPE AND COMPOUND ALL JOINTS, PRIME AND TWO COAT PAINT MATCH EXISTING COLOR. • CONTRACTORS ARE REQUIRED TO DOCUMENT THEIR WORK BY TAKING PICTURES. •REMOVE ALL WORK-RELATED DEBRIS.");
steps = sec(d, "steps");
assert.equal(steps[0], "📍 Kitchen");
assert.deepEqual(steps.slice(2), ["Find and fix source of leak.", 'Install new 5/8" mold resistant sheetrock.', "Tape and compound all joints.", "Prime and two coat paint match existing color."]);
assert.deepEqual(sec(d, "sizes")[0], "Kitchen · ceiling and south wall: 16 sq ft");
assert.match(sec(d, "watch").join(" "), /match what's there now/);

// ER11138: the title runs into the work ("... AT APT 3I PRIVATE HALLWAY PERFORM ALL NECESSARY REPAIRS ...").
d = bidDetail("AEP-ALTERNATIVE ENFORCEMENT PROGRAM APT 3I DEFECTIVE HARDWOOD FLOOR AND WOOD SUB-FLOOR IN PRIVATE HALLWAY AT APT 3I PRIVATE HALLWAY PERFORM ALL NECESSARY REPAIRS TO THE HARDWOOD FLOOR AND THE WOOD SUB-FLOORING. REPLACE THE DEFECTIVE AREA WITH NEW POLYURETHANE HARDWOOD IN THE PRIVATE HALLWAY APPROX. 40 SQ.FT.");
assert.deepEqual(sec(d, "steps").slice(0, 2), ["📍 Private hallway", "Perform all necessary repairs to the hardwood floor and the wood sub-flooring."]);
assert.equal(sec(d, "sizes")[0], "Private hallway · hardwood: 40 sq ft");

// Empty text: nothing made up.
assert.deepEqual(bidDetail("").sections, []);
assert.deepEqual(timeLines({ workCompletion: "12/23/2026" }), ["Work done by Wed 12/23."]);
console.log("PASS bid detail: steps room by room in plain words, sizes per room, materials, watch out, HPD wants, time; no phone numbers");

// 💵 At your rates (2 Dec): each part with your own rate; a part with no rate says so, never a made-up number.
{
  const d = bidDetail("REPAIR DEFECTIVE CEILING AND WALLS APPROX 55 SQ FT WITH SHEETROCK. TAPE, COMPOUND, PRIME AND PAINT. INSTALL NEW DOOR CLOSER.", {}, { sheetrock: 9, closer: 180 });
  const money = (d.sections.find((s) => s.key === "money") || { lines: [] }).lines;
  assert.ok(money.some((l) => /^Sheetrock.*55 sq ft: \$495 \(\$9 per sq ft\)$/.test(l)), money.join(" | "));
  assert.ok(money.some((l) => /closer.*: \$180 \(\$180 per door\)$/i.test(l)), money.join(" | "));
  assert.ok(money.some((l) => /: no rate saved yet$/.test(l)), "painting has no rate yet");
  assert.match(money.at(-1), /^So far \$675; 1 part still to price\.$/);
  assert.equal(bidDetail("INSTALL NEW DOOR CLOSER.", {}, {}).sections.some((s) => s.key === "money"), false, "no rates saved: no money section");
  console.log("PASS bid detail at your rates: each part priced with your rate, the rest says what's missing");
}

// 📍 On site (2 Dec): what to measure (HPD's guessed sizes) and the before photos, each room once.
{
  const d = bidDetail("AT APT #4D LOCATION: FOYER, KITCHEN AND ROOM E1 (AKA: BEDROOM). REPAIR LEAK FROM THE APARTMENT ABOVE AND RESTORE BROKEN PLASTER. REPAIR DEFECTIVE CEILING AND WALLS APPROX 55 SQ FT WITH SHEETROCK. PAINT MATCHING TO EXISTING COLOR.");
  const site = (d.sections.find((s) => s.key === "site") || { lines: [] }).lines;
  assert.ok(site.some((l) => /^📏 Measure .*ceiling and walls \(HPD says 55 sq ft\)$/.test(l)), site.join(" | "));
  const photos = site.find((l) => l.startsWith("📸")) || "";
  assert.equal((photos.match(/kitchen/gi) || []).length, 1, `each room once: ${photos}`);
  assert.ok(site.includes("🚪 Ask for the apartment above too (the leak may start there)"));
  assert.ok(site.includes("🎨 Take a close photo of the tile / paint to match"));
  console.log("PASS bid detail on site: measure HPD's sizes, before photos each room once, the apartment above, the color to match");
}

// 💲 High-price work (owner, 4 Dec, ER11993): AEP jobs follow lead-safe steps like lead abatement: flagged, and the price
// starts at the middle of past wins (never the low end).
{
  const { highPriceKind, priceHelp } = await loadLib("bid-price");
  const aep = "AEP APT E4 REPAIR BATHROM CEILING LEAK AND KITCHEN CEILING PLASTER 1) DEMO WATER LEAK DAMAGED CEILING AND WALL IN BATHROOM (APPROX. 14 SF); TRACE, LOCATE AND REPAIR SOURCE OF LEAK, INSTALL NEW 5/8\" MOLD RESISTANT SHEETROCK, PRIME AND TWO COAT PAINT. ALTERNATIVE ENFORCEMENT PROGRAM";
  assert.equal(highPriceKind(aep), "aep");
  assert.equal(highPriceKind("DELEAD THE WINDOW SILL, LEAD ABATEMENT"), "lead");
  assert.equal(highPriceKind("REPLACE DOOR CLOSER AT APT 3B"), null);
  assert.match(sec(bidDetail(aep, {}), "watch")[0], /^💲 AEP job: follow the lead-safe steps like lead abatement/);
  const past = [1800, 2000, 2400, 2800, 3200].map((amount, i) => ({ id: `ER0${i}`, amount, date: "2026-11-01", description: "AEP APT 2G TRACE LOCATE AND REPAIR LEAK, INSTALL NEW SHEETROCK AT BATHROOM CEILING APPROX. 20 SF, PRIME AND PAINT. ALTERNATIVE ENFORCEMENT PROGRAM" }));
  const h = priceHelp(aep, past, 12, new Date("2026-12-04T12:00:00Z"));
  assert.ok(h && h.toWin === h.middle - 5 && h.toWin > h.low, `AEP starts at the middle: ${h && [h.low, h.middle, h.toWin]}`);
  assert.match(h.why, /^💲 high-price work \(AEP, lead-safe steps\)/);
  console.log("PASS high-price work: AEP / lead flagged, lead-safe watch-out line, price starts at the middle of past wins");
}
