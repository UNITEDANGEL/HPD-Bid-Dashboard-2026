// 📖 20 Dec: HPD's full text, same words, easier to read (lib/hpd-text.ts).
import assert from "node:assert/strict";
import { loadLib } from "./daily-report.mjs";
const { hpdTextParts, plainCase } = await loadLib("hpd-text");

const er = hpdTextParts(`NYC HPD EMERGENCY OPERATIONS DIVISION - " ESSENTIAL SERVICE WORK "
AT APT # M7 KITCHEN
REPLACE GLASS PANE AT WALL CABINET
MAKE ALL NECEESARY REPAIRS TO REPLACE BROKEN GLASS PANE AT KITCHEN WALL
CABINET DOOR AND RETURN TO PROPER WORKING ORDER.
REMOVE ALL WORK RELATED DEBRIS.`);
assert.equal(er.tag, "Essential service work");
assert.equal(er.where, "APT # M7 kitchen");
assert.deepEqual(er.lines, [
  "Replace glass pane at wall cabinet",
  "Make all neceesary repairs to replace broken glass pane at kitchen wall",
  "Cabinet door and return to proper working order.",
  "Remove all work related debris.",
]);
assert.equal(plainCase("TEST JOB (SAMPLE ONLY - NOT A REAL WORK ORDER)"), "TEST job (sample only - not a real work order)");
assert.equal(plainCase("REPAIR LEAK AT 2ND FLOOR HPD NYC"), "Repair leak at 2ND floor HPD NYC");
const none = hpdTextParts("FIX DOOR");
assert.equal(none.tag, ""); assert.equal(none.where, ""); assert.deepEqual(none.lines, ["Fix door"]);
assert.deepEqual(hpdTextParts(""), { tag: "", where: "", lines: [] });
console.log("PASS HPD text: division header → tag, AT APT line → where, each line in normal capitals, words unchanged");
