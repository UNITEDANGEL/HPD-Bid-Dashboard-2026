// 🫧 22 Dec: zoomed out, close jobs join into one bubble: nobody is lost, nothing overlaps, the ring adds up, 2 jobs stay pins.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";
const lib = path.join(path.dirname(fileURLToPath(import.meta.url)), "../lib");
const node = createRequire(import.meta.url);
const load = (file) => { const m = { exports: {} }; new Function("module", "exports", "require", ts.transpileModule(fs.readFileSync(path.join(lib, `${file}.ts`), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText)(m, m.exports, (n) => (n.startsWith("./") ? (n.endsWith(".json") ? JSON.parse(fs.readFileSync(path.join(lib, n), "utf8")) : load(n.replace("./", ""))) : node(n))); return m.exports; };
const { clearOfPins, mapBubbles, bubbleHtml, bubbleTitle, pinTone, pinNumber, tradeIcon } = load("map-pins");

assert.deepEqual([31, 30, 1, 0, -7, -8].map(pinTone), ["late", "overdue", "overdue", "soon", "soon", "ok"]);
assert.deepEqual([pinNumber(169), pinNumber(0), pinNumber(-4)], [["169", "LATE"], ["DUE", "TODAY"], ["4", "LEFT"]]);
assert.equal(mapBubbles([{ id: "A", x: 0, y: 0, days: 1 }, { id: "B", x: 5, y: 5, days: 1 }]).length, 0, "two jobs stay as pins");

let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let round = 0; round < 40; round++) {
  const spots = Array.from({ length: 120 }, (_, i) => ({ id: `J${i}`, x: rnd() * 390, y: rnd() * 700, days: i % 9 === 0 ? null : Math.round(rnd() * 200 - 60) }));
  const out = mapBubbles(spots);
  const ids = out.flatMap((b) => b.ids);
  assert.equal(new Set(ids).size, ids.length, "a job is in one bubble only");
  for (const b of out) {
    assert.ok(b.ids.length >= 3);
    assert.equal(Object.values(b.tones).reduce((a, n) => a + n, 0), b.ids.length, "the ring adds up to the count");
    for (const o of out) if (o !== b) assert.ok(Math.hypot(o.x - b.x, o.y - b.y) >= (o.size + b.size) / 2, "no two bubbles touch");
    for (const s of spots) if (!ids.includes(s.id)) assert.ok(Math.hypot(s.x - b.x, s.y - b.y) > b.size / 2, "no lone job under a bubble");
  }
}
const [b] = mapBubbles([1, 2, 3, 4].map((n) => ({ id: `K${n}`, x: n, y: n, days: n === 4 ? -20 : 90 })));
assert.match(bubbleHtml(b), /data-count="4"[^]*#dc2626 0\.0deg 270\.0deg,#2563eb 270\.0deg 360\.0deg[^]*<b>4</);
assert.equal(bubbleTitle(b), "4 jobs here, 3 late. Tap to zoom in");
const [moved] = clearOfPins([{ ...b, x: 100, y: 100 }], [{ x: 95, y: 105 }]);
assert.ok(moved.y - moved.size / 2 >= 105 || Math.abs(moved.x - 95) >= moved.size / 2 + 25, "a bubble steps out from under the Next pin");
assert.equal(clearOfPins([{ ...b, x: 100, y: 100 }], [{ x: 300, y: 105 }])[0].x, 100, "nothing near: it stays");
assert.match(tradeIcon(""), /^<path/, "no words from HPD: a wrench");
assert.equal(tradeIcon("Provide and install new lock set at apartment entrance door"), tradeIcon("Repair door closer"));
assert.notEqual(tradeIcon("Provide and install new lock set at apartment entrance door"), tradeIcon(""));
console.log("PASS map bubbles: groups of 3+, nobody lost or counted twice, nothing overlaps, ring shares, late counts, kind-of-work picture");
