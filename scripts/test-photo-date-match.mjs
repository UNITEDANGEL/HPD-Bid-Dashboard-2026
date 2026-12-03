import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
// 3 Dec (owner, EQ30674): package photos print the affidavit's date.
const src = readFileSync("lib/photo-date-match.ts", "utf8");
const file = join(mkdtempSync(join(tmpdir(), "pdm-")), "m.mjs");
writeFileSync(file, ts.transpileModule(src, { compilerOptions: { module: "ES2020", target: "ES2020" } }).outputText);
const { affidavitPhotoDays } = await import(pathToFileURL(file).href);
const d = (y, m, day, h = 12) => new Date(y, m - 1, day, h);
const p = (id, kind, at, mediaType = "image") => ({ id, kind, mediaType, capturedAt: at.toISOString() });
const day = (x) => x && `${x.getMonth() + 1}/${x.getDate()}`;

// Refused: photo taken today, affidavit says 11/28 -> printed 11/28; video left alone; before photo ignored.
let r = affidavitPhotoDays([p("a", "refused_access", d(2026, 12, 3, 15)), p("v", "refused_access", d(2026, 12, 3), "video"), p("b", "before", d(2026, 12, 3))], { outcome: "refused_access", secondAttempt: d(2026, 11, 28, 0) });
assert.equal(day(r.get("a")), "11/28");
assert.equal(r.get("a").getHours(), 12);
assert.equal(r.has("v"), false);
assert.equal(r.has("b"), false);
// Same day already: nothing to change.
r = affidavitPhotoDays([p("a", "refused_access", d(2026, 11, 28, 9))], { outcome: "refused_access", secondAttempt: d(2026, 11, 28, 0) });
assert.equal(r.size, 0);
// No access, two days of door photos: oldest = 1st try, newer = 2nd try.
r = affidavitPhotoDays([p("n1", "no_access", d(2026, 11, 30)), p("n2", "no_access", d(2026, 12, 3)), p("n3", "no_access", d(2026, 12, 3, 13))], { outcome: "no_access", firstAttempt: d(2026, 11, 27, 0), secondAttempt: d(2026, 12, 1, 0) });
assert.equal(day(r.get("n1")), "11/27");
assert.equal(day(r.get("n2")), "12/1");
assert.equal(day(r.get("n3")), "12/1");
// No access, one day of photos: the closest try.
r = affidavitPhotoDays([p("n1", "no_access", d(2026, 11, 28))], { outcome: "no_access", firstAttempt: d(2026, 11, 27, 0), secondAttempt: d(2026, 12, 1, 0) });
assert.equal(day(r.get("n1")), "11/27");
// Work done: before = start, after = completion.
r = affidavitPhotoDays([p("b", "before", d(2026, 12, 3)), p("f", "after", d(2026, 12, 3))], { outcome: "work_completed", workStart: d(2026, 12, 1, 0), workComplete: d(2026, 12, 2, 0) });
assert.equal(day(r.get("b")), "12/1");
assert.equal(day(r.get("f")), "12/2");
// No dates: nothing.
assert.equal(affidavitPhotoDays([p("a", "refused_access", d(2026, 12, 3))], { outcome: "refused_access" }).size, 0);
console.log("photo-date-match ok");
