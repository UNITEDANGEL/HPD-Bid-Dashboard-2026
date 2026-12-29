// 🗣 The bid told like a person (owner, 29 Dec): address, borough, apartment or hallway, what to do, what to buy, the days.
// Real invitation texts, shortened. No job number, no item counts, no HPD boilerplate, no tenant names; parts are never guessed.
import assert from "node:assert/strict";
import { loadLib } from "./daily-report.mjs";
const { bidSay } = await loadLib("bid-say");
const dates = { workStart: "2026-12-04", workCompletion: "2026-12-18" };
const tell = (t, b = "BK", address = "291 NEPTUNE AVENUE") => bidSay(t, dates, { address, borough: b });

let r = tell(`VESTIBULE DOOR NYC HPD EMERGENCY OPERATIONS DIVISION – ESSENTIAL SERVICE WORK. AT VESTIBULE DOOR: INSTALL NEW FIRE RATED DOOR AND FRAME WITH PASSAGE LOCK. ENSURE DOOR IS SELF CLOSING AND LATCHING. TOTAL DOORS= (1) REMOVE ALL WORK-RELATED DEBRIS.`);
assert.equal(r.lines[0], "291 Neptune Avenue in Brooklyn.");
assert.match(r.lines[1], /^You need to fix the vestibule door\. Put in a new fire-rated door and frame with a new passage lock/);
assert.equal(r.lines.at(-1), "You have 14 days to finish the job.");
assert.equal(r.strip[0], "Brooklyn");
assert.ok(r.strip.includes("1 passage lock") && r.strip.includes("14 days to finish"), r.strip.join(" | "));

// Two doors, each its own work: first, second, then what to buy.
r = tell("1- AT STAIR B EXIT DOOR LEADING TO EMERGENCY EXIT AT PUBLIC HALL, 1st STORY INSTALL NEW SPRING HINGES, RESTORE DOOR TO PROPER WORKING ORDER. 2- AT EMERGENCY EXIT LEADING TO WEST YARD AT PUBLIC HALL, 1st STORY. REPLACE EXISTING LOCK WITH PUSH BAR LOCK, RESTORE DOOR TO PROPER WORKING ORDER. TOTAL NUMBERS: 2 DOORS", "MN");
assert.match(r.lines[0], /in Manhattan, in the hallway on the 1st floor\.$/);
assert.equal(r.lines[1], "There's two things you need to do. First, the stair B exit door, and second, the exit door to the yard.");
assert.ok(r.lines.includes("So we're gonna need one set of self-closing hinges and one push bar."), r.lines.join(" | "));

// Two doors written together; "DOORS= (2)".
r = tell("REPAIR ROOF BULKHGEAD DOORS AT DOOR LEADING TO ROOF BULKHEAD SECTION WEST AND AT NORTH SECTION 7TH STORY INSTALL NEW SELF CLOSING HINGES. DOORS= (2) REMOVE ALL WORK-RELATED DEBRIS.", "BX");
assert.ok(r.lines.includes("So we're gonna need two sets of self-closing hinges."), r.lines.join(" | "));

// Not a door: the room, the work, the size. The boiler room isn't heating work.
r = tell("AT APT# 1 LOCATION: BATHROOM RESTORE BROKEN PLASTER MAKE ALL NECESSARY REPAIRS TO THE DEFECTIVE PLASTERED SURFACE AT CEILING & WALLS (APPROX.15.SQFT) AND RETURN TO UNDAMAGED CONDITION. USE FIRE RETARDANT MATERIALS, PLASTER, TAPE, PRIME AND PAINT (2 COATS). REMOVE ALL WORK-RELATED DEBRIS. CALL TENANT FOR MAKING APPOINTMENT.", "QN");
assert.match(r.lines[0], /in Queens, apartment 1\.$/);
assert.match(r.lines.join(" "), /bathroom, fix the bad plaster on the ceiling and walls, about 15 square feet\./);
r = tell("AT CELLAR AT BOILER ROOM DOOR. INSTALL SELF CLOSING HINGES. TOTAL DOORS=1 REMOVE ALL WORK-RELATED DEBRIS.");
assert.match(r.lines.join(" "), /fix the boiler room door\. Put in new self-closing hinges/);
assert.ok(!/radiator|heat/i.test(r.strip.join(" ")));

// A name and a phone in HPD's old form are never said; an empty text makes nothing up.
r = tell("AT KITCHEN REPLACE VINYL FLOOR 40 SQ FT. CONTACT IS JANE SAMPLE PHONE 212-555-0100. REMOVE OLD FLOOR.", "MN");
assert.ok(!/sample|555|phone/i.test(r.lines.concat(r.strip).join(" ")), r.lines.join(" | "));
assert.ok(!bidSay("", {}, {}).lines.length);
for (const t of [r]) assert.ok(!/debris|essential|specification|\bitem\b/i.test(t.lines.join(" ")));
console.log("PASS bid say: address, borough, place, the work in plain words, the parts to buy, the days; nothing private, nothing guessed");
