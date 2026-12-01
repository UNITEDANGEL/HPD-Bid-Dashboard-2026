// 📖 Every bid in 3 plain sentences (plan item 64): what to fix and how big, where, the hard part.
import assert from "node:assert/strict";
import { loadLib } from "./daily-report.mjs";

const { jobStory } = await loadLib("job-story");

// ER07263: vinyl floor in a private hallway, nothing special, size is HPD's guess.
let s = jobStory("RESTORE DEFECTIVE FLOORING AT APT C3 AT APT C3 PRIVATE HALLWAY: PROPERLY REMOVE THE DEFECTIVE VINYL FLOORING, APPROXIMATELY 120 SQ FT.. REPLACE WITH VINYL FLOORINGG APPROXIMATELY 120 SQ.FT. SEAL ALL EDGES AND CORNERS.");
assert.equal(s.length, 3);
assert.equal(s[0], "Fix: 120 sq ft of vinyl floor.");
assert.equal(s[1], "Where: Apt C3 and private hallway.");
assert.match(s[2], /^Nothing special/);
assert.match(s[2], /measure on site/);
// ER05098: Secure Tech lock + electric strike at the building entrance: the hard part says so.
s = jobStory("PUBLIC PARTS SUPPLY AND INSTALL SECURE TECH LOCK TO REPLACE DEFECTIVE LOCK AT BUILDING ENTRANCE DOOR PUBLIC HALL 1ST STORY, KEEP CYLINDER THE SAME . CONNECT ELECTRONIC STRIKE PLATE AND LOCKSET TO INTERCOM SYSTEM IF NECESSARY.");
assert.match(s[0], /^Fix: Secure Tech/);
assert.match(s[1], /building entrance/);
assert.match(s[1], /1st floor/);
assert.match(s[2], /^Watch out: a Secure Tech lock and an electric strike\./);
// Sheetrock + paint, fire-rated: the total size is given.
s = jobStory("REMOVE ALL LOOSE MATERIALS AT CEILING APPROX. 24 SQ.FT. INSTALL APPROX. 44 SQ.FT. 5/8\" TYPE-X FIRE-RATED GWB. TAPE, SPACKLE AND SAND SMOOTH. APPLY 2 COATS PAINT TO ENTIRE PUBLIC HALL 1ST STORY CEILING APPROX. 120 SQ.FT. AND ALL WALLS APPROX. 500 SQ.FT.");
assert.match(s[0], /in all\)\.$/);
assert.match(s[2], /fire-rated/);
// Lead paint and asbestos; "stairs leading to" is not lead.
assert.match(jobStory("AT APT 2F KITCHEN SCRAPE AND REPAINT WALLS 80 SQ FT. LBP PRESENT, USE LEAD SAFE WORK PRACTICES")[2], /lead paint/);
assert.match(jobStory("REMOVE ACM PIPE INSULATION IN BASEMENT")[2], /asbestos/);
assert.doesNotMatch(jobStory("DEMOLISH THE DEFECTIVE METAL TREADS AND RISERS (07 NOS) THROUGH OUT THE STAIRS LEADING TO 1ST STORY PUBLIC HALL").join(" "), /lead paint/);
// No text: nothing shown.
assert.deepEqual(jobStory(""), []);
console.log("job story OK");
