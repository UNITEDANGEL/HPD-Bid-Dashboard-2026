// 🛒 What to buy (plan 65): the store list worked out from the job's sizes, rounded up with 10% extra.
import assert from "node:assert/strict";
import { loadLib } from "./daily-report.mjs";

const { materialList, buyText } = await loadLib("material-list");
const list = (d) => materialList(d).map(buyText);

// Vinyl floor 120 sq ft: 132 sq ft of vinyl (10% extra).
let l = list("RESTORE DEFECTIVE FLOORING AT APT C3 PRIVATE HALLWAY: PROPERLY REMOVE THE DEFECTIVE VINYL FLOORING, APPROXIMATELY 120 SQ FT.. REPLACE WITH VINYL FLOORINGG APPROXIMATELY 120 SQ.FT. SEAL ALL EDGES AND CORNERS.");
console.log(l);
assert.ok(l.some((x) => /^132 sq ft vinyl/i.test(x)), "vinyl 132 sq ft");
assert.ok(l.includes("1 box contractor trash bags"));

// Ceramic tile 100 sq ft: 11 boxes, 2 bags thinset, 1 grout.
l = list("AT APT 4B BATHROOM REMOVE DEFECTIVE CERAMIC FLOOR TILES APPROX 100 SQ FT AND REPLACE WITH NEW CERAMIC TILES.");
console.log(l);
assert.ok(l.some((x) => /^11 boxes .*tile/.test(x)), "11 boxes of tile");
assert.ok(l.includes("2 bags thinset 50 lb"));
assert.ok(l.includes("1 bag grout"));

// Sheetrock 64 sq ft + paint with no paint size: 3 sheets (64*1.1/32 = 2.2 -> 3), paint the same 64 sq ft.
l = list("AT APT 3A KITCHEN CEILING REMOVE DEFECTIVE SHEETROCK APPROX 64 SQ FT AND INSTALL NEW SHEETROCK, TAPE, SPACKLE AND PAINT.");
console.log(l);
assert.ok(l.includes("3 sheets 1/2\" sheetrock 4×8"));
assert.ok(l.includes("1 bucket joint compound"));
assert.ok(l.some((x) => /^1 gal paint \(2 coats\)$/.test(x)));
assert.ok(l.includes("1 gal primer"));

// Paint 500 sq ft: 500*2/350 = 2.86 -> 3 gal, primer 500/300 -> 2.
l = list("AT PUBLIC HALL APPLY 2 COATS PAINT TO ALL WALLS APPROX. 500 SQ.FT.");
console.log(l);
assert.ok(l.includes("3 gal paint (2 coats)"));
assert.ok(l.includes("2 gal primer"));

// Two door closers.
l = list("SUPPLY AND INSTALL TWO NEW DOOR CLOSERS AT PUBLIC HALL 1ST STORY STAIR DOORS. ADJUST DOORS TO SELF CLOSE AND LATCH.");
console.log(l);
assert.ok(l.some((x) => /^2 × door closer$/.test(x)), "2 closers");

// Size not given: say so, no number made up.
l = list("AT APT 5C BEDROOM CEILING REPAIR DEFECTIVE SHEETROCK.");
console.log(l);
assert.ok(l.some((x) => /size not given, measure at the building/.test(x)));

// Nothing to buy (just an inspection): empty list.
assert.deepEqual(materialList(""), []);
console.log("material list OK");
// 5/8" type X asked for: the sheets say 5/8".
assert.ok(list("AT PUBLIC HALL CEILING INSTALL APPROX. 44 SQ.FT. 5/8\" TYPE-X FIRE-RATED SHEETROCK.").some((x) => /5\/8" sheetrock/.test(x)));
console.log("5/8 OK");

// 🛒 One store list for the whole day: two jobs' sheetrock adds up; a size HPD didn't give stays per job.
{
  const { dayBuyList } = await loadLib("material-list");
  const day = dayBuyList([
    { id: "E1", scope: "AT APT 3A KITCHEN CEILING REMOVE DEFECTIVE SHEETROCK APPROX 64 SQ FT AND INSTALL NEW SHEETROCK, TAPE, SPACKLE AND PAINT." },
    { id: "E2", scope: "AT APT 5C BEDROOM WALL REMOVE DEFECTIVE SHEETROCK APPROX 64 SQ FT AND INSTALL NEW SHEETROCK, TAPE, SPACKLE AND PAINT." },
    { id: "E3", scope: "AT APT 2B ENTRANCE DOOR REPLACE DEFECTIVE DOOR CLOSER." },
    { id: "E4", scope: "" },
  ]);
  const t = day.items.map(buyText);
  console.log(day.count, t);
  assert.equal(day.count, 3, "3 jobs have something to buy");
  assert.ok(t.includes("6 sheets 1/2\" sheetrock 4×8"), "3 + 3 sheets");
  assert.ok(t.includes("2 rolls joint tape") || t.includes("2 roll joint tape"), "tape added up");
  assert.ok(t.some((x) => /door closer/.test(x)), "the closer is on it");
  assert.equal(t.filter((x) => /trash bags/.test(x)).length, 1, "one box of trash bags for the day");
  assert.equal(day.items.find((b) => /sheetrock 4×8/.test(b.item)).jobs.length, 2);
  assert.equal(dayBuyList([{ id: "E4" }]).count, 0, "nothing to buy: no card");
}
