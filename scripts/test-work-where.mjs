// 🚪 Where the work is, for the worker (owner, 20 Nov: "Public hallway? Or is this location apartment"): read from HPD's description.
import assert from "node:assert/strict";
import { loadLib } from "./daily-report.mjs";

const { workWhere, workFull } = await loadLib("crew-share");
const NL = String.fromCharCode(10);
const banner = "NYC HPD EMERGENCY OPERATIONS DIVISION - ESSENTIAL SERVICE WORK";
assert.equal(workWhere([banner, "AT BUILDING ENTRANCE DOOR, 1ST STORY, AT PUBLIC HAL L", "REPAIR TO MAKE DOORS SELF CLOSING"].join(NL)), "Public part of the building (not inside an apartment): building entrance door, 1st story, at public hal l");
assert.equal(workWhere(["AT BULKHEAD DOOR 6TH STORY", "SCOPE OF WORK: REMOVE THE SLIDE BOLT"].join(NL)), "Public part of the building (not inside an apartment): bulkhead door 6th story");
assert.equal(workWhere(["LOCATION: BATHROOM", "REPAIR LEAK"].join(NL), "4B"), "Inside the apartment (apt 4B): bathroom");
assert.match(workWhere(["PROPERLY CABINET DOORS IN THE KITCHEN LOCATED AT APT", "1252."].join(NL)), /^Inside the apartment/);
assert.equal(workWhere("REPAIR THE WINDOW GUARDS", "3A"), "Inside the apartment (apt 3A)");
assert.equal(workWhere("REPAIR THE WINDOW GUARDS"), null);
assert.equal(workFull([banner, "REPLACE   THE FAUCET.", "EST. $450", "PATCH CEILING"].join(NL)), ["REPLACE THE FAUCET.", "PATCH CEILING"].join(NL));
// No phone numbers at the bottom for the worker (owner, 2 Dec); sizes stay.
assert.equal(workFull(["PATCH 10 X 12 SQFT CEILING", "CONTACT SUPER (718) 555-0100", "TENANT 212-555-0147", "MGMT 2125550199"].join(NL)), "PATCH 10 X 12 SQFT CEILING");
// 🚪 11 Dec (owner: "it has 10 doors and I can only see seven items", ER07755): every numbered item is its own place,
// and the whole list reaches the worker (it used to stop after 1500 letters).
const { workRooms } = await loadLib("crew-share");
const pad = " MAKE ALL NECESSARY REPAIRS TO DOOR AND FRAME..INSTALL NEW DOOR CLOSER..ENSURE DOOR SELF CLOSE AND LATCH AS PER NYC GUIDELINES.";
const doors = ["HOPPER DOOR LOCATED AT :PUBLIC HALL, ( 2ND STY )", "STAIR A BULKHEAD DOOR", "STAIR B BULKHEAD DOOR", "5TH STY PUBLIC HALL STAIR B,", "5TH STY HOPPER CHUTE", "1ST STY PUBLIC HALL STAIR B", "1ST STY LAUNDRY ROOM", "1ST STY REAR YARD DOOR", "1ST STY PUBLIC HALL VESTIBULE DOOR", "BUILDING ENTRANCE DOOR"];
const ten = ["REPLACE 2ND STY HOPPER CHUTE", ...doors.map((d, i) => `${i + 1}) AT ${d}${pad}`), "8) AT 1ST STY REAR YARD DOOR..REPLACE DEFECTIVE PUSHBAR", "TOTAL DOORS = 10", "REMOVE ALL WORK RELATED DEBRIS."].join(NL);
const places = workRooms(ten);
assert.equal(places.length, 10, "10 doors = 10 places");
assert.deepEqual([places[0], places[1], places[9]], ["#1 Hopper door", "#2 Stair a bulkhead door", "#10 Building entrance door"]);
assert.ok(places.every((p) => p.length <= 48 && /^#\d+ [A-Z0-9]/.test(p)), "short labels the worker page keeps");
assert.ok(ten.length > 1500 && workFull(ten).includes("10) AT BUILDING ENTRANCE DOOR"), "the last door is not cut off");
assert.ok(workRooms("REPAIR THE CEILING AT THE BATHROOM. PATCH THE 1ST STY HALLWAY WALL. TOTAL DOORS = (1) REMOVE DEBRIS").every((p) => !p.startsWith("#")), "no numbered list = rooms as before");
// 📷 15 Dec (owner: "label those pictures ... glass pane in the kitchen ... upper sash, lower sash ... very detailed"): real HPD jobs.
assert.deepEqual(workRooms("GLASS WINDOW REPAIR AT APT 3: GLASS WINDOWS 1.REPLACE THE BROKEN GLASS PANE AT BATHROOM WITH N EW PRIV ACY GLASS PANE, RESTORE WINDOW. 2.REPLACE THE BROKEN GLASS PANE AT LIVINGROOM WITH NEW GLASS PANE. TOTAL WINDOWS: 2"), ["#1 Bathroom glass pane", "#2 Living room glass pane"]);
assert.ok(workRooms("AT APT#3G 3RD STORY, AT 4TH ROOM FROM NORTH PROPERLY MAKE ALL NECESSARY REPAIRS TO WINDOW AND REPLACE WITH NEW THE BROKEN UPPER SASH COUNTER BALANCE AT WINDOW IN T HE 4TH ROOM FROM NORTH").includes("4th room from north window upper sash"));
assert.deepEqual(workRooms("MAKE APT 6B DOOR SELF CLOSE AND LATCH AT APT 6B: MAKE ALL NECESSARY ADJUSTMENTS"), ["Apt 6B entrance door"]);
assert.ok(workRooms("REPLACE DEFECTIVE DOOR CLOSER AT BLDG ENTRANCE DOOR. TOTAL DOORS= 1")[0] === "Building entrance door", "BLDG -> Building");
assert.ok(workRooms("LOCATION : AT BUILDING LAUNDRY ROOM DOOR LOCATION: AT BUILDING LAUNDRY ROOM DOOR")[0] === "Building laundry room door");
console.log("PASS work where: public hallway / bulkhead / apartment rooms / apt only / unknown; full description without the banner, prices or phone numbers; numbered items (10 doors) = 10 places");
