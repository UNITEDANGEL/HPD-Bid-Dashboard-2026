// 🚪 One door = one item (owner, 22 Dec: "total doors one, that means there's only one item ... two items to fix, like
// vestibule door and entrance door"): real HPD wording, the count, the door names, the work on each, and the voice.
import assert from "node:assert/strict";
import { loadLib } from "./daily-report.mjs";

const { doorItems, doorItemLines } = await loadLib("door-items");
const { bidDetail, detailSpeech } = await loadLib("bid-detail");
const say = (t) => { const d = doorItems(t); return d && [d.total, ...doorItemLines(d)]; };
const ESS = "NYC HPD EMERGENCY OPERATIONS DIVISION – “ESSENTIAL SERVICE WORK “ ";
const END = " ALL WORK MUST BE DONE AS PER HPD SPECIFICATIONS. REMOVE ALL WORK-RELATED DEBRIS.";

// ER12102: hinges, adjusting, latching are all the one door.
const one = `${ESS}AT APARTMENT B2, 2ND STORY REPAIR ENTRANCE DOOR TO ADHERE TO LOCAL LAW 111 OF 2018. AT APARTMENT B2, MAKE APARTMENT ENTRANCE DOOR SELF CLOSING AND LATCHING. SUPPLY AND INSTALL NEW SELF CLOSING DOOR HINGES. MAKE ALL THE NECESSARY ADJUSTMENTS/ALIGNMENT TO THE DOOR TO ENSURE THE DOOR IS SELF CLOSING PROPERLY AND LATCHING AS PER NYC GUIDELINES. RESTORE TO PROPER WORKING ORDER. TOTAL DOOR = (1)${END}`;
assert.deepEqual(say(one), [1, "Apartment B2 entrance door: new self-closing hinges; make it close and latch by itself."]);
assert.deepEqual(detailSpeech(bidDetail(one), { workStart: "2026-12-04", workCompletion: "2026-12-18" }, { omo: "ER12102", pos: 1, of: 2 }),
  ["Bid 1 of 2.", "job ER12102.", "There is 1 item to fix.", "Item 1: Apartment B2 entrance door: new self-closing hinges; make it close and latch by itself.", "You have 14 days to finish this job."]);
const secs = bidDetail(one).sections;
assert.equal(secs[0].title, "🚪 1 item to fix");
assert.equal(secs.find((s) => s.key === "steps").plain, true, "the steps of a door job carry no numbers");

// ER12129: entrance door + vestibule door = 2 items, each with its own work.
const two = `REPLACE BUILDING ENTRANCE AND REPAIR VESTIBULE DOOR TO ADHERE TO LOCAL LAW 111 OF 2018. ${ESS}AT BUILDING ENTRANCE AND VESTIBULE DOOR, PUBLIC HALL, 1ST STORY. INSTALL NEW BUILDING ENTRANCE DOOR: REMOVE DEFECTIVE ENTRANCE DOOR. SUPPLY AND PROPERLY INSTALL A NEW FIRE RATED DOOR UNIT AND DOOR JAMB WITH HEAVY – DUTY DOOR CLOSER. PRIME AND ADD TWO COATS OF PAINT DOOR. MAKE VESTIBULE DOOR SELF CLOSING: MAKE ALL NECESSARY REPAIRS TO INSTALL A NEW PASSAGE LOCKSET AND STRIKE PLATE. TOTAL DOORS = (2)${END}`;
assert.deepEqual(say(two), [2, "Building entrance door: new fire-rated door and frame with door closer; paint it.", "Vestibule door: new passage lock and strike plate; make it close and latch by itself."]);
assert.ok(detailSpeech(bidDetail(two)).includes("There are 2 items to fix."));

// ER09322: HPD writes the place after the work.
assert.deepEqual(say(`DEFECTIVE DOORS AT: BUILDING ENTRANCE. FIRE EXIT DOOR TO THE REAR YARD. ${ESS}INSTALL A NEW SECURITECH LOCK WITH THE EXISTING CYLINDER. AT THE BUILDING ENTRANCE DOOR. INSTALL A NEW HEAVY DUTY DOOR CLOSER. AT THE FIRE EXIT DOOR TO THE REAR YARD. TOTAL DOORS= (2)${END}`),
  [2, "Building entrance door: new Secure Tech lock; keep the same cylinder.", "Yard door: new door closer."]);
// The same work on 3 doors of one kind.
assert.deepEqual(say("AEP AT PUBLIC HALL FIRE DOORS 3RD, 4TH & 6TH STORY. SUPPLY AND INSTALL HEAVY-DUTY HINGES AS REQUIRED TO MAKE THE DOORS SELF-CLOSING. TOTAL DOORS:03 *CONTRACTORS ARE REQUIRED TO DOCUMENT THEIR WORK"),
  [3, "3 fire doors, the same work on each: new hinges; make it close and latch by itself."]);
// ER10953: which work goes on which door isn't clear: the doors are named, the work said once.
const loose = doorItems("AT THE COMPACTOR CLOSET AT 7TH STORY. REPLACE LATCH AT HOPPER DOOR. INSTALL HYDRAULIC DOOR CLOSER AT HOPPER DOOR AT PH 7TH STORY. TOTAL NOS OF DOORS = (2)");
assert.equal(loose.total, 2);
assert.match(doorItemLines(loose).at(-1), /^The work on them: new door closer and latch/);
// The law's paragraph and the tenants' key list name doors that aren't in the job.
assert.deepEqual(say("AT VESTIBULE DOOR : INSTALL NEW HEAVY DUTY DOOR CLOSER. Self-closing door hinges to be Installed as Per Local law 111 of 2018. Replace door hinges, located in vestibule, hallway, stairway or apartment entrance door"),
  [1, "Vestibule door: new self-closing hinges and door closer; make it close and latch by itself."]);
// Not only doors, or a count HPD doesn't give for several doors: HPD's own steps stay.
assert.equal(doorItems("AT APT # 1C. REPAIR WATER DAMAGED BATHROOM CEILING, ENTRANCE DOOR SELF-CLOSING, REPLACE KITCHEN SINK WASTE LINE AND CERAMIC TILES."), null);
assert.equal(doorItems("AT STAIR A AND STAIR B BULKHEAD DOORS: REPLACE PASSAGE LOCK AND DOOR CLOSER."), null);
assert.equal(doorItems(""), null);
console.log("PASS door items: TOTAL DOORS 1 = 1 item with its hinges / latching inside it; entrance + vestibule = 2 items, each with its own work; same work on 3 doors; unclear or mixed jobs never guessed");
