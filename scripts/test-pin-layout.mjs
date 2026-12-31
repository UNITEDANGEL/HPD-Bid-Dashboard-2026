// The bid pins: every bid by itself (no boxes, owner 31 Dec), never on top of each other, urgent first, none left out.
import assert from "node:assert/strict";
import { loadLib } from "./daily-report.mjs";
const { pinLayout } = await loadLib("pin-layout");
const at = (id, x, y, rank = 1, full = true) => ({ id, x, y, rank, full, w: 130 });
let r = pinLayout([at("A", 100, 200), at("B", 400, 200)]);
assert.deepEqual([[...r.full.keys()].sort(), [...r.full.values()], [...r.move.values()], r.r], [["A", "B"], [0, 0], [[0, 0], [0, 0]], 21], "far apart: both in full, straight up, on their buildings");
r = pinLayout([at("LATER", 100, 200, 5), at("URGENT", 160, 200, 0)]);
assert.deepEqual([...r.full], [["URGENT", 32], ["LATER", -43]], "side by side: each leans away from the other");
r = pinLayout([at("LATER", 90, 200, 5), at("MID", 140, 200, 3), at("URGENT", 190, 200, 0)]);
assert.deepEqual([r.full.has("URGENT"), r.full.has("MID")], [true, false], "no room for all: the urgent one is a full one");
assert.deepEqual([...pinLayout([at("SENT", 10, 10, 9, false)]).full], [], "a pin that never opens up stays small");
r = pinLayout([{ ...at("SENT", 70, 200, 9), slimW: 82 }, at("URGENT", 145, 200, 0)], 390);
assert.deepEqual([[...r.full.keys()], [...r.slim.keys()]], [["URGENT"], ["SENT"]], "no room for a full one: a slim tag with the price");
assert.deepEqual([...pinLayout([at("EDGE", 30, 300)], 390).full], [["EDGE", 43]], "at the side of the phone it leans in");

// Pins as drawn: apart from each other, and those of buildings in sight stay in sight and off the buttons.
const check = (name, spots, room, most) => {
  const got = pinLayout(spots, 390, room);
  assert.equal(got.move.size, spots.length, `${name}: every bid is there`);
  const dots = spots.map((s) => ({ s, x: s.x + got.move.get(s.id)[0], y: s.y + got.move.get(s.id)[1] }));
  for (let i = 0; i < dots.length; i++) for (let j = i + 1; j < dots.length; j++) assert.ok(Math.hypot(dots[i].x - dots[j].x, dots[i].y - dots[j].y) >= 2 * got.r + 2, `${name}: ${dots[i].s.id} and ${dots[j].s.id} touch`);
  const far = Math.max(...dots.map((d) => Math.hypot(d.x - d.s.x, d.y - d.s.y)));
  assert.ok(far <= most, `${name}: moved ${Math.round(far)} px, ${most} at most`);
  if (room?.free) for (const d of dots) {
    const [a, b, c, e] = room.free;
    if (d.s.x < a || d.s.x > c || d.s.y < b || d.s.y > e) continue;
    assert.ok(d.x - got.r >= a - 1 && d.x + got.r <= c + 1 && d.y - got.r >= b - 1 && d.y + got.r <= e + 1, `${name}: ${d.s.id} stays in sight`);
    for (const k of room.keep || []) assert.ok(!(d.x - got.r < k[2] - 1 && d.x + got.r > k[0] + 1 && d.y - got.r < k[3] - 1 && d.y + got.r > k[1] + 1), `${name}: ${d.s.id} is off the buttons`);
  }
  const grown = spots.flatMap((s) => { const m = got.move.get(s.id), f = got.full.get(s.id), l = got.slim.get(s.id); if (f === undefined && l === undefined) return []; const w = f !== undefined ? s.w : s.slimW, h = f !== undefined ? 70 : 48, x = s.x + m[0] + (f ?? l), y = s.y + m[1]; return [[x - w / 2, y - h, x + w / 2, y]]; });
  for (let i = 0; i < grown.length; i++) for (let j = i + 1; j < grown.length; j++) { const [a, b] = [grown[i], grown[j]]; assert.ok(!(a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]), `${name}: two prices never overlap`); }
  return { got, far, grown };
};
// The real map of 31 Dec, one zoom in, prices on the pins (the panel folded away).
const real = [["ER12429", 259, 91, 1, 624], ["ER13142", 124, 448, 0, 1013], ["ER13169", 322, 503, 0, 2043], ["ER13398", 222, 140, 0, 3417], ["ER05764", 187, 424, 1, 385], ["ER13425", 28, 609, 0, 2895], ["ER13461", 321, 451, 1, 472],
  ["ER09972", 380, 332, 1, 412], ["ER12899", 230, 354, 1, 383], ["ER13126", 366, 333, 0, 1102], ["ER10659", 118, 574, 0, 385], ["ER12728", 96, 538, 1, 475], ["ER13099", 196, 553, 1, 411], ["ER13355", 227, 533, 0, 2253], ["ER13409", 207, 213, 0, 1295], ["ER13448", 213, 186, 1, 787], ["ER13580", 187, 213, 0, 3772], ["ER12889", 207, 215, 0, 1682]]
  .map(([id, x, y, sent, n]) => { const p = `$${n.toLocaleString("en-US")}`; return { id, x, y, rank: sent * 100, full: true, w: 74 + Math.max(p.length * 10.5, 10 * 7.4), slimW: 52 + p.length * 10 }; });
const zoomed = check("real, zoomed in", real, undefined, 45);
assert.ok(zoomed.grown.length >= 8, `the pins with room have their price (${zoomed.grown.length} of ${real.length})`);
// The same map zoomed out, above the panel on a phone and on the owner's short right pane: small pictures only.
const squeeze = (k, x0, y0) => real.map((s) => ({ ...s, x: x0 + s.x * k, y: y0 + s.y * k }));
const phone = check("phone, panel open", squeeze(0.48, 60, 90), { free: [2, 66, 388, 383], keep: [[318, 70, 372, 140], [318, 150, 372, 225]], tags: false }, 45);
assert.deepEqual([phone.grown.length, phone.got.r >= 14], [0, true], "pictures only, big enough to tap");
check("short pane, panel open", squeeze(0.16, 110, 75), { free: [2, 66, 404, 170], keep: [[330, 70, 390, 130]], tags: false }, 75);
// The one you picked stays exactly on its building and gets its full pin.
const picked = check("picked", squeeze(0.48, 60, 90).map((s) => (s.id === "ER13448" ? { ...s, rank: -1 } : s)), { tags: false }, 60);
assert.deepEqual(picked.got.move.get("ER13448"), [0, 0]);
// Five bids in one building, and 40 at random.
check("one building", Array.from({ length: 5 }, (_, i) => at(`S${i}`, 200, 300, i)), { free: [2, 60, 388, 600] }, 60);
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const many = check("40 at random", Array.from({ length: 40 }, (_, i) => ({ ...at(`P${i}`, rnd() * 380 + 5, rnd() * 640 + 30, i % 7), slimW: 90 })), { free: [2, 20, 388, 700] }, 60);
console.log(`PASS pin layout: every bid by itself, none touching, urgent first (31 Dec map: ${zoomed.grown.length} of ${real.length} with a price zoomed in; ${2 * phone.got.r} px pictures above the panel, moved ${Math.round(phone.far)} px at most; ${many.grown.length} of 40)`);
