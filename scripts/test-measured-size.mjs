// 📏 Say the real size, the price updates (plan 66): read what the owner measured, and use it in the store list.
import assert from "node:assert/strict";
import { loadLib } from "./daily-report.mjs";

const { parseMeasured, withMeasured } = await loadLib("measured-size");
const { materialList, buyText } = await loadLib("material-list");
const { jobSummary } = await loadLib("job-summary");

assert.equal(parseMeasured("150"), 150);
assert.equal(parseMeasured("it's 150 square feet"), 150);
assert.equal(parseMeasured("about 1,200 sq ft"), 1200);
assert.equal(parseMeasured("12 by 10"), 120);
assert.equal(parseMeasured("12x10"), 120);
assert.equal(parseMeasured("12'6 x 10"), 125);
assert.equal(parseMeasured("one hundred fifty"), 150);
assert.equal(parseMeasured("twelve by ten"), 120);
assert.equal(parseMeasured(""), null);
assert.equal(parseMeasured("big"), null);
assert.equal(parseMeasured("0"), null);

const d = "RESTORE DEFECTIVE FLOORING AT APT C3: REMOVE THE DEFECTIVE VINYL FLOORING, APPROXIMATELY 120 SQ FT. REPLACE WITH VINYL FLOORING APPROXIMATELY 120 SQ.FT.";
const s = jobSummary(d);
const floor = s.lines.find((l) => l.key === "floor");
assert.equal(floor.qty, 120);
const m = withMeasured(s, { floor: 150 });
assert.equal(m.lines.find((l) => l.key === "floor").qty, 150);
assert.equal(s.lines.find((l) => l.key === "floor").qty, 120, "HPD's summary is not changed");
// The store list follows the measured size: 150 × 1.1 = 165 sq ft of vinyl (HPD's 120 gave 132).
const l = materialList(d, { floor: 150 }).map(buyText);
console.log(l);
assert.ok(l.some((x) => /^165 sq ft vinyl/i.test(x)), "vinyl 165 sq ft");
assert.ok(materialList(d).map(buyText).some((x) => /^132 sq ft vinyl/i.test(x)), "no measure = HPD's size");
console.log("test-measured-size: OK");
