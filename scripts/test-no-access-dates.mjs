// 🔒 16 Dec: the No access days: HPD's window, Monday to Saturday, the 2nd try 3+ days after the 1st.
import assert from "node:assert/strict";
import { loadLib } from "./daily-report.mjs";
const { noAccessDays, isSunday, workDay, dayLabel } = await loadLib("no-access-dates");
// Old job: start Thu 12/3, finish Mon 12/14, today Wed 12/16.
const a = noAccessDays({ start: "2026-12-03", finish: "2026-12-14", award: "2026-11-30", today: "2026-12-16" });
assert.equal(a.which, "first");
assert.equal(a.suggest, "2026-12-03", "the 1st try is HPD's start");
assert.deepEqual(a.choices, ["2026-12-03", "2026-12-04", "2026-12-05", "2026-12-07", "2026-12-08", "2026-12-09"], "Sunday 12/6 is skipped");
assert.ok(a.choices.every((d) => !isSunday(d)));
assert.match(a.note, /HPD start Thu, 12\/3 · finish Mon, 12\/14/);
// 2nd try: 1st Thu 12/3 → Sun 12/6 is skipped → Mon 12/7.
const b = noAccessDays({ start: "2026-12-03", finish: "2026-12-14", first: "2026-12-03T16:00:00.000Z", today: "2026-12-16" });
assert.equal(b.which, "second");
assert.equal(b.suggest, "2026-12-07");
assert.equal(b.late, false);
// 1st Sat 12/12 → Tue 12/15 is after the finish (12/14): still offered, flagged late.
const c = noAccessDays({ start: "2026-12-03", finish: "2026-12-14", first: "2026-12-12", today: "2026-12-16" });
assert.deepEqual(c.choices, ["2026-12-15", "2026-12-16"]);
assert.equal(c.late, true);
assert.match(c.note, /after HPD's finish/);
// 2nd try not due yet: only today (the card says when it opens).
const d = noAccessDays({ first: "2026-12-15", today: "2026-12-16" });
assert.deepEqual(d.choices, []);
// Start date in the future: today only. Award used when there's no start.
assert.equal(noAccessDays({ start: "2026-12-20", today: "2026-12-16" }).suggest, "2026-12-16");
assert.equal(noAccessDays({ award: "2026-12-01", today: "2026-12-16" }).suggest, "2026-12-01");
assert.equal(workDay("2026-12-13"), "2026-12-14");
assert.equal(dayLabel("2026-12-07"), "Mon, 12/7");
console.log("PASS no access days: HPD's start → 1st try, Sundays skipped, 2nd try 3+ days later (Monday when it lands on Sunday), late after HPD's finish flagged");
