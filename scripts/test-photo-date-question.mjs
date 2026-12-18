// 🚪 18 Dec (owner, ER00862): the worker's door photo came in as a BEFORE photo stamped today (12/18) on a No access package
// whose 2nd try is 07/28. It now counts as the No access photo, and the app asks to put 07/28 on it.
import assert from "node:assert/strict";
import { loadLib } from "./daily-report.mjs";
const { outcomeEvidence, photoDateQuestion } = await loadLib("photo-date-match");
const rows = [{ id: "a", kind: "before", mediaType: "image", capturedAt: "2026-12-18T15:00:00Z" }];
const days = { outcome: "no_access", firstAttempt: new Date(2026, 6, 20, 12), secondAttempt: new Date(2026, 6, 28, 12) };
assert.equal(outcomeEvidence(rows, "no_access")[0].kind, "no_access", "his before photo = the no access photo");
assert.equal(outcomeEvidence(rows, "work_completed")[0].kind, "before", "a real job keeps its before photos");
assert.equal(outcomeEvidence([...rows, { id: "b", kind: "no_access", mediaType: "image", capturedAt: "2026-07-28T15:00:00Z" }], "no_access")[0].kind, "before", "a real door photo exists: the before photos stay before");
const q = photoDateQuestion(rows, days);
assert.ok(q, "asks");
assert.equal(q.to.getMonth(), 6); assert.equal(q.to.getDate(), 28, "the 2nd try day");
assert.equal(q.from.toISOString().slice(0, 10), "2026-12-18");
assert.equal(photoDateQuestion([{ ...rows[0], capturedAt: new Date(2026, 6, 28, 15).toISOString() }], days), null, "same day: no question");
const r = photoDateQuestion([{ id: "c", kind: "before", mediaType: "image", capturedAt: "2026-12-18T15:00:00Z" }], { outcome: "refused_access", secondAttempt: new Date(2026, 6, 28, 12) });
assert.equal(r.to.getDate(), 28, "refused: the affidavit day");
console.log("PASS photo date question: his before photo counts as the No access / Refused photo; the app asks to put the try's date on it");
