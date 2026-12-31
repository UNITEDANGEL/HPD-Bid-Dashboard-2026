// Where the bid pins go (31 Dec, "one bid at a time"): each card on its building, moved just enough not to cover another one, a button
// or the bar. lib/pin-layout.ts, with the real map of 31 Dec.
import assert from "node:assert/strict";
import { loadLib } from "./daily-report.mjs";
const { cardLayout } = await loadLib("pin-layout");
const phone = [2, 60, 388, 640];
const check = (name, cards, room, most) => {
  const got = cardLayout(cards, room), [l, t, r, b] = room.free;
  assert.equal(got.move.size, cards.length, `${name}: every bid is there`);
  const at = cards.map((c) => { const [dx, dy] = got.move.get(c.id); return { c, box: [c.x + dx - c.w / 2, c.y + dy - c.h / 2, c.x + dx + c.w / 2, c.y + dy + c.h / 2], seen: !c.fixed && c.x >= l && c.x <= r && c.y >= t && c.y <= b }; });
  const hit = (a, z) => a[0] < z[2] && z[0] < a[2] && a[1] < z[3] && z[1] < a[3];
  for (const [i, a] of at.entries()) {
    for (const z of at.slice(i + 1)) assert.ok(!hit(a.box, z.box), `${name}: ${a.c.id} and ${z.c.id} touch`);
    if (!a.seen) continue;
    assert.ok(a.box[0] >= l && a.box[2] <= r && a.box[1] >= t && a.box[3] <= b, `${name}: ${a.c.id} stays in sight: ${a.box}`);
    for (const k of room.keep || []) assert.ok(!hit(a.box, k), `${name}: ${a.c.id} is off the buttons`);
  }
  assert.equal(got.touching, 0, name);
  assert.ok(got.far <= most, `${name}: moved ${Math.round(got.far)} px, ${most} at most`);
  return got;
};
const card = (id, x, y, w = 96, h = 38) => ({ id, x, y, w, h });
assert.deepEqual([...cardLayout([card("A", 100, 200), card("B", 300, 200)], { free: phone }).move.values()], [[0, 0], [0, 0]], "with room, each sits on its building");
check("edge", [card("A", 8, 200), card("B", 384, 630)], { free: phone }, 60);
check("one building, five bids", Array.from({ length: 5 }, (_, i) => card(`S${i}`, 200, 300)), { free: phone }, 110);
// Zoomed in: a building off the screen keeps its card on it, it is not pulled in.
assert.deepEqual(cardLayout([card("OUT", 900, 300), card("IN", 200, 300)], { free: phone }).move.get("OUT"), [0, 0]);
// The one you tapped stays exactly on its building; the one beside it moves.
const picked = check("picked", [{ ...card("P", 200, 300), fixed: true }, card("N", 210, 305)], { free: phone }, 110);
assert.deepEqual(picked.move.get("P"), [0, 0]);
// The real map of 31 Dec above the slim bar: 10 to send with name and price, 8 sent.
const real = [["ER12429", 259, 91, 1, 624], ["ER13142", 124, 448, 0, 1013], ["ER13169", 322, 503, 0, 2043], ["ER13398", 222, 140, 0, 3417], ["ER05764", 187, 424, 1, 385], ["ER13425", 28, 609, 0, 2895], ["ER13461", 321, 451, 1, 472],
  ["ER09972", 380, 332, 1, 412], ["ER12899", 230, 354, 1, 383], ["ER13126", 366, 333, 0, 1102], ["ER10659", 118, 574, 0, 385], ["ER12728", 96, 538, 1, 475], ["ER13099", 196, 553, 1, 411], ["ER13355", 227, 533, 0, 2253], ["ER13409", 207, 213, 0, 1295], ["ER13448", 213, 186, 1, 787], ["ER13580", 187, 213, 0, 3772], ["ER12889", 207, 215, 0, 1682]]
  .map(([id, x, y, sent, n]) => { const p = `$${n.toLocaleString("en-US")}`; return { id, x, y, w: sent ? 27 + p.length * 7 : 46 + p.length * 9, h: sent ? 24 : 38 }; });
const room = { free: [2, 60, 388, 640], keep: [[318, 70, 372, 140], [318, 150, 372, 225]] };
const now = check("real, phone", real, room, 75);
// The short right pane, small cards.
check("real, short pane", real.map((c) => ({ ...c, x: 110 + c.x * 0.4, y: 66 + c.y * 0.3, w: c.h === 24 ? 20 : c.w - 24, h: c.h === 24 ? 20 : 24 })), { free: [2, 62, 404, 268], keep: [[340, 66, 392, 130]] }, 75);
const t0 = performance.now(); for (let i = 0; i < 10; i++) cardLayout(real, { ...room, quick: true });
const quick = (performance.now() - t0) / 10;
assert.ok(quick < 16, `fast enough to follow the map: ${quick.toFixed(1)} ms`);
console.log(`PASS pin layout: every bid by itself, none touching or hidden (31 Dec map: moved ${Math.round(now.far)} px at most; ${quick.toFixed(1)} ms while the map moves)`);
