// The smart bid pins: urgent first, never on top of each other, none left out.
import assert from "node:assert/strict";
import { loadLib } from "./daily-report.mjs";
const { pinLayout } = await loadLib("pin-layout");
const at = (id, x, y, rank = 1, full = true) => ({ id, x, y, rank, full, w: 130 });
let r = pinLayout([at("A", 100, 200), at("B", 400, 200)]);
assert.deepEqual([[...r.full.keys()].sort(), [...r.full.values()], r.groups.length], [["A", "B"], [0, 0], 0], "far apart: both in full, straight up");
r = pinLayout([at("LATER", 100, 200, 5), at("URGENT", 160, 200, 0)]);
assert.deepEqual([...r.full], [["URGENT", 32], ["LATER", -43]], "side by side: each leans away from the other");
r = pinLayout([at("LATER", 90, 200, 5), at("MID", 140, 200, 3), at("URGENT", 190, 200, 0)]);
assert.deepEqual([r.full.has("URGENT"), r.full.has("MID")], [true, false], "no room for all: the urgent one is a full one");
r = pinLayout([at("A", 100, 200), at("B", 110, 205), at("C", 104, 210, 0), at("D", 500, 500)]);
assert.equal(r.groups.length, 1);
assert.deepEqual([r.groups[0].ids[0], r.groups[0].ids.length, [...r.full.keys()]], ["C", 3, ["D"]], "close together: one box, the urgent one first");
assert.deepEqual([...pinLayout([at("SENT", 10, 10, 9, false)]).full], [], "a pin that never opens up stays small");
r = pinLayout([{ ...at("SENT", 70, 200, 9), slimW: 82 }, at("URGENT", 145, 200, 0)], 390);
assert.deepEqual([[...r.full.keys()], [...r.slim.keys()]], [["URGENT"], ["SENT"]], "no room for a full one: a slim tag with the price");
// The real map of 31 Dec, one zoom in: the sent $385 lost its price to the $1,013 beside it. Every pin with room for a tag has
// its price now; only the leak in the corner, under a box, has none.
const real = [["ER12429", 259, 91, 1, 624], ["ER13142", 124, 448, 0, 1013], ["ER13169", 322, 503, 0, 2043], ["ER13398", 222, 140, 0, 3417], ["ER05764", 187, 424, 1, 385], ["ER13425", 28, 609, 0, 2895], ["ER13461", 321, 451, 1, 472],
  ["ER09972", 380, 332, 1, 412], ["ER12899", 230, 354, 1, 383], ["ER13126", 366, 333, 0, 1102], ["ER10659", 118, 574, 0, 385], ["ER12728", 96, 538, 1, 475], ["ER13099", 196, 553, 1, 411], ["ER13355", 227, 533, 0, 2253], ["ER13409", 207, 213, 0, 1295], ["ER13448", 213, 186, 1, 787], ["ER13580", 187, 213, 0, 3772], ["ER12889", 207, 215, 0, 1682]]
  .map(([id, x, y, sent, n]) => { const p = `$${n.toLocaleString("en-US")}`; return { id, x, y, rank: sent * 100, full: true, w: 74 + Math.max(p.length * 10.5, 10 * 7.4), slimW: 52 + p.length * 10 }; });
r = pinLayout(real, 390);
const boxed = new Set(r.groups.flatMap((g) => g.ids));
assert.deepEqual(real.map((p) => p.id).filter((id) => !boxed.has(id) && !r.full.has(id) && !r.slim.has(id)), ["ER13425"], "a pin with room always has its price");
assert.equal(pinLayout([at("A", 10, 200), at("B", 12, 205)], 390).groups[0].x, 74, "a box is never cut by the side of the phone");
// 60 bids at random: every one is a pin or in exactly one box, and no two full pins touch.
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const many = Array.from({ length: 60 }, (_, i) => at(`P${i}`, rnd() * 390, rnd() * 700, i % 7));
r = pinLayout(many);
const inBox = r.groups.flatMap((g) => g.ids);
assert.equal(new Set(inBox).size, inBox.length);
const boxes = many.filter((p) => r.full.has(p.id)).map((p) => [p.x + r.full.get(p.id) - 65, p.y - 70, p.x + r.full.get(p.id) + 65, p.y]);
for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.ok(!(boxes[i][0] < boxes[j][2] && boxes[j][0] < boxes[i][2] && boxes[i][1] < boxes[j][3] && boxes[j][1] < boxes[i][3]), "full pins never overlap");
for (let i = 0; i < r.groups.length; i++) for (let j = i + 1; j < r.groups.length; j++) assert.ok(Math.abs(r.groups[i].x - r.groups[j].x) >= 140 || Math.abs(r.groups[i].y - r.groups[j].y) >= 52, "boxes never sit on each other");
assert.deepEqual([...pinLayout([at("EDGE", 30, 300)], 390).full], [["EDGE", 43]], "at the side of the phone it leans in");
assert.ok(inBox.every((id) => !r.full.has(id)));
console.log(`PASS pin layout: urgent first, no overlap, sent ones small, close ones share a box (${boxes.length} full, ${r.groups.length} boxes of 60)`);
