// 🧾 Invoice materials from HPD's description (owner, 11 Dec: "calculate everything from the description ... just put the
// name of the material ... we don't need any quantity ... be very specific ... how many doors").
import assert from "node:assert/strict";
import { loadLib } from "./daily-report.mjs";

const { invoiceMaterials, materialsToText, materialsFromText, INVOICE_MATERIAL_ROWS } = await loadLib("invoice-materials");

// ER07755 as HPD's PDF gives it (broken words like "HOPP ER" and "DO OR" included).
const er07755 = `REPLACE 2ND STY HOPPER CHUTE
 NYC HPD EMERGENCY OPERATIONS DIVISION - (ESSENTIAL SERVICE WORK)
 1) AT HOPPER DOOR LOCATED AT :PUBLIC HALL, ( 2ND STY )
 DEMO COMPLETELY REMOVE THE DEFECTIVE EXISTING HOPP ER DOOR AND FRAME.
SUPPLY AND INSTALL NEW HOPPER DOOR AND FRAME WITH S IMILAR SIZE TO EXISTING.
ENSURE HOOPER DOOR IS FIRE RATED,NYC SELF CLOSING A ND LATCHING AS PER NYC
GUIDE LINES. RESTORE AFFECTED AREAS AND RETURN TO P ROPER WORKING ORDER.
2) AT STAIR A BULKHEAD DOOR..MAKE ALL NECESSARY REP AIRS TO DOOR AND JAMB.
AT BULKHEAD DOOR INSTALL NEW DOOR CLOSER..ENSURE DO OR SELF CLOSE AND LATCH
3) AT STAIR B BULKHEAD DOOR..MAKE ALL NECESSARY RE PAIRS TO DOOR AND FRAME.
AT BULKHEAD DOOR INSTALL NEW DOOR CLOSER..ENSURE D OOR SELF CLOSE AND
LATCH
4) AT 5TH STY PUBLIC HALL STAIR B, MAKE ALL NECESSA RY REPAIRS TO DOOR AND
STRIKER PLATE..ENSURE DOOR SELF CLOSE AND LATCH
5) AT 5TH STY HOPPER CHUTE..REPLACE DEFECTIVE LATCH SET WITH NEW LATCH SET
SAME AS EXISTING..ENSURE DOOR SELF CLOSE AND LATCH
6) AT 1ST STY PUBLIC HALL STAIR B..REPLACE DEFECTIV E LATCH SET WITH NEW
PASSAGE LATCH SET..ENSURE DOOR SELF CLOSE AND LATCH
7) AT 1ST STY LAUNDRY ROOM..REPLACE DEFECTIVE HINGE S WITH NEW SELF CLOSING
HINGES..REPLACE DEFCETIVELATCH SET WITH NEW MORTISE LATCH SET..ENSURE
EDOOR SELF CLOSE AND LATCH
8) AT 1ST STY REAR YARD DOOR..REPLACE DEFECTIVE PUS HBAR WITH NEW PUSHBAR`;

const rows = invoiceMaterials(er07755);
console.log(rows.map((r) => `${r.qty || "-"} | ${r.name}`).join("\n"));
assert.ok(rows.length <= INVOICE_MATERIAL_ROWS);
assert.ok(rows.every((r) => r.qty === ""), "no quantities");
const find = (re) => rows.find((r) => re.test(r.name))?.name || "";
assert.match(find(/HOPPER DOOR AND FRAME/), /^FIRE RATED HOPPER DOOR AND FRAME - #1 HOPPER DOOR$/);
assert.match(find(/^DOOR CLOSER/), /2 DOORS: #2 STAIR A BULKHEAD DOOR, #3 STAIR B BULKHEAD DOOR/);
assert.match(find(/^STRIKE PLATE/), /#4 /);
assert.match(find(/^LATCH SET/), /#5 /);
assert.doesNotMatch(find(/^LATCH SET/), /#6|#7/, "#6 is a passage set, #7 a mortise set");
assert.match(find(/^PASSAGE LATCH SET/), /#6 /);
assert.match(find(/^MORTISE LATCH SET/), /#7 /);
assert.match(find(/^SELF CLOSING HINGES/), /#7 /);
assert.match(find(/^PUSH BAR/), /#8 1ST STORY REAR YARD DOOR/, "PUS HBAR read as a push bar (STY reads as STORY, 15 Dec)");
assert.equal(rows.findIndex((r) => r.name === "SCREWS") > rows.findIndex((r) => /PUSH BAR/.test(r.name)), true, "job's own materials first");

// Items 9 and 10 of ER07755: the passage latch sets are counted as doors.
const full = invoiceMaterials(er07755 + `
WITH KEYED RE-ENTRY ACCESS..ENSURE DOOR SELF CLOSE AND LATCH
9) AT 1ST STY PUBLIC HALL VESTIBULE DOOR..MAKE ALL NECESSARY REPAIRS TO DOOR
AND SADDLE..REPLACE DEFECTIVE LATCH SET WITH NEW PASSAGE LATCH SET..ENSURE
DOOR SELF CLOSE AND LATCH
10) AT BUILDING ENTRANCE DOOR..REPLACE DEFECTIVE LATCH SET WITH NEW PASSAGE
LATCH SET..ENSURE DOOR SELF CLOSE AND LATCH
TOTAL WINDOWS = 10`);
assert.match(full.find((r) => /^PASSAGE LATCH SET/.test(r.name)).name, /3 DOORS \(#6, #9, #10\)/);
assert.ok(full.some((r) => /^DOOR SADDLE - #9/.test(r.name)));

// No numbered list: names only, the basics after.
const one = invoiceMaterials("AT APT 3B BEDROOM DOOR REPLACE DEFECTIVE HINGES AND INSTALL NEW DOOR CLOSER.");
assert.deepEqual(one.map((r) => r.name).slice(0, 2), ["SELF CLOSING HINGES", "DOOR CLOSER"]);
assert.ok(one.every((r) => r.qty === ""));

// The editable box: name-only lines come back as names, an owner's own "2 SET HINGES" keeps his quantity.
assert.equal(materialsToText([{ name: "DOOR CLOSER", qty: "" }]), "DOOR CLOSER");
assert.deepEqual(materialsFromText("DOOR CLOSER - #2 STAIR A\n2 SET HINGES"), [{ qty: "", name: "DOOR CLOSER - #2 STAIR A" }, { qty: "2 SET", name: "HINGES" }]);

// A size the owner measured himself still fills sheetrock / paint.
const rock = invoiceMaterials("AT APT 2A KITCHEN CEILING REPAIR SHEETROCK APPROX 40 SQ FT AND PAINT", { sheetrock: 200, ceiling: 200 });
assert.match(rock.find((r) => r.name === "SHEETROCK").qty, /SHEETS$/);
console.log("test-invoice-materials: OK");
