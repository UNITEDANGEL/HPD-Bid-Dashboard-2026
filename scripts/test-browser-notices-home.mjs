// 📩 Notices (owner's picks C + A, 25 Dec): Notices opens four big boxes; Answer HPD now goes through the notices one at a time
// with one big button; the counts on the boxes match what opens; each list comes back to the boxes. Nothing is sent.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  const ago = (h) => new Date(Date.now() - h * 3600000).toISOString();
  const msg = (at, text, mine = false, files = []) => ({ at, from: mine ? "me" : "Test Tracker <test.tracker@hpd.nyc.gov>", hpd: !mine, mine, subject: "", text, files });
  const NOTHING = "EQ15239", SENT = "EQ15240", BLANK = "EQ15241";
  const seed = [
    { id: "t-walk-1", subject: `24 HR POOR PERFORMANCE NOTICE - OMO#${NOTHING}`, omos: [NOTHING], messages: [msg(ago(30), `Kindly see attached 24 HR POOR PERFORMANCE NOTICE for OMO#${NOTHING}. test.tracker@hpd.nyc.gov`)] },
    { id: "t-walk-2", subject: `72 HR POOR PERFORMANCE NOTICE - OMO#${SENT}`, omos: [SENT], messages: [msg(ago(50), `Kindly see attached 72 HR POOR PERFORMANCE NOTICE for OMO#${SENT}. test.tracker@hpd.nyc.gov`)] },
    { id: "t-walk-2b", subject: `Re: OMO No: ${SENT}`, omos: [SENT], messages: [msg(ago(40), "Please find attached.", true, [`${SENT} AFF INVOICE.pdf`])] },
    { id: "t-walk-3", subject: `24 HR POOR PERFORMANCE NOTICE - OMO#${BLANK}`, omos: [BLANK], messages: [msg(ago(48), `Kindly see attached 24 HR POOR PERFORMANCE NOTICE for OMO#${BLANK}. test.tracker@hpd.nyc.gov`), msg(ago(40), "Attached.", true, [`${BLANK} AFF INVOICE.pdf`]), msg(ago(39), "Hi Jot,\n\nPlease note the copy you just resubmitted is blank.\n\nRegards,")] },
  ].map((t) => ({ ...t, kind: "past due", people: ["Test Tracker"], count: t.messages.length, lastAt: t.messages.at(-1).at, waiting: true }));
  await routePrivate(c, { conversations: (d) => ({ ...d, threads: [...seed, ...(d.threads || [])] }) });
  const posted = [];
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => { if (r.request().method() === "POST") { posted.push(JSON.parse(r.request().postData() || "{}")); return r.fulfill({ json: { ok: true } }); } return r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }); });
  await c.route("**/api/drive/hpd-reply", (r) => r.fulfill({ status: 500, json: { error: "test: no sending" } }));
  await c.route("**/api/drive/hpd-draft", (r) => r.fulfill({ json: { ai: true, text: "Hello,\n\nAI reply.\n\nThank you" } }));
  await c.addInitScript(() => { if (window.speechSynthesis) window.speechSynthesis.speak = (u) => { setTimeout(() => u.onend?.(), 20); }; });
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').first().click();

  const smoke = (id) => page.locator(`[data-hpd-smoke="${id}"]`);
  const snooze = async () => { while (await smoke("fc-critical-snooze").count()) await smoke("fc-critical-snooze").first().click(); };
  const num = async (id) => Number((await smoke(id).locator("em").innerText()).replace("✓", "0"));
  const shot = async (n) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/nhome-${n}.png` }); };
  // First tap: the notices on the map (owner, 28 Dec), no boxes over them; the boxes are under Change.
  await smoke("fc-notices-open").click();
  await smoke("fc-notice-chooser").waitFor({ timeout: 10000 });
  assert.equal(await smoke("fc-nhome").count(), 0, "first tap is the map");
  const pinsInView = () => page.evaluate(() => [...document.querySelectorAll(".leaflet-marker-icon.is-glow")].filter((e) => { const r = e.getBoundingClientRect(); return r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight; }).length);
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon.is-glow").length > 0, null, { timeout: 20000 });
  await page.waitForTimeout(1200); await snooze();
  const inView = await pinsInView();
  assert.ok(inView > 0, "notice pins on the screen");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/nhome-0-map.png` });
  // Every notice to answer is on the map: the same number as on the button (owner, 28 Dec: "show all 35 on the map").
  assert.equal(Number((await smoke("fc-notice-chooser-title").innerText()).match(/(\d+) to answer/)?.[1]), Number(await smoke("fc-notices-badge").innerText()) - 1, "the map has as many as the button (less the made-up job, which has no address)");
  // The map, not a box (owner, 28 Dec: "I should see the map right away"): one thin row, and every notice pin between the
  // borough buttons and that row, also on the second tap.
  const seesAll = async (when) => {
    await page.waitForTimeout(900);
    // A slow machine is still moving the map: wait for the numbers to step aside (they must within 8 s; the check below decides).
    await page.waitForFunction(() => { const r = [...document.querySelectorAll(".fc-pin.is-num")].map((e) => e.getBoundingClientRect()); return !r.some((a, i) => r.slice(i + 1).some((b) => Math.hypot(a.left - b.left, a.top - b.top) < 30)); }, null, { timeout: 8000 }).catch(() => {});
    const m = await page.evaluate(() => { const row = document.querySelector('[data-hpd-smoke="fc-notice-chooser"]').getBoundingClientRect(), bar = document.querySelector(".fc-borough-bar").getBoundingClientRect(), top = bar.height ? bar.bottom : 60; const pins = [...document.querySelectorAll(".fc-pin.is-num")].map((e) => e.getBoundingClientRect()); let over = 0; pins.forEach((a, i) => pins.slice(i + 1).forEach((b) => { if (Math.hypot(a.left - b.left, a.top - b.top) < 30) over++; })); return { row: row.height, top, sheet: row.top, over, all: pins.length, out: pins.filter((r) => !(r.top >= top - 4 && r.bottom <= row.top + 4 && r.left >= -2 && r.right <= innerWidth + 2)).map((r) => [Math.round(r.left), Math.round(r.top)]) }; });
    assert.ok(m.all > 0 && !m.out.length, `${when}: every notice pin is in view above the list: ${JSON.stringify(m)}`);
    assert.equal(m.over, 0, `${when}: no number covers another`);
    return m;
  };
  assert.equal(await page.locator(".fc-orb-say:visible, .fc-chat-nudge:visible").count(), 0, "no speech bubble over the pins");
  // They look like notices, not like the job pins (owner, 28 Dec: "the map remains on jobs"): an envelope on every one, no job pins.
  const looks = await page.evaluate(() => ({ notice: document.querySelectorAll('[data-hpd-smoke="fc-notice-pin"]').length, all: document.querySelectorAll(".leaflet-marker-icon.is-glow").length, jobs: document.querySelectorAll(".leaflet-marker-icon .fc-pin:not(.is-notice)").length }));
  assert.ok(looks.notice > 0 && looks.notice === looks.all && looks.jobs === 0, `every pin is a notice pin: ${JSON.stringify(looks)}`);
  await seesAll("first tap");
  // Only what's left to answer comes first (owner, 29 Dec: "show only the 7 late ones first"); sent / done jobs HPD asked about
  // again after that are one tap away, never lost.
  const words = () => page.locator('[data-hpd-smoke="fc-notice-pin"]').evaluateAll((els) => els.map((e) => e.dataset.word || e.textContent));
  assert.ok((await words()).every((w) => !/SENT|DONE|AGAIN/.test(w)), `first tap: nothing sent or done: ${await words()}`);
  // Design 2 (29 Dec): the list slides up, the map moves up with it, a number in the list is the same number on the map.
  const shots = async (n) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/ns-${n}.png` }); };
  await shots("1-down");
  const down = await seesAll("list down"); assert.ok(down.row <= 70, `list down: one thin bar: ${down.row}px`);
  const bar = await smoke("fc-nside-list").boundingBox(), hx = bar.x + bar.width / 2, hy = bar.y + 20;
  await page.mouse.move(hx, hy); await page.mouse.down(); await page.mouse.move(hx, hy - 60, { steps: 4 }); await page.mouse.up();
  await smoke("fc-nlist").waitFor({ timeout: 5000 });
  const up = await seesAll("list up"); assert.ok(up.row > 200 && up.row <= 844 * 0.49 && up.sheet - up.top > 250, `about half list, half map: ${JSON.stringify(up)}`);
  await shots("2-up");
  const pins = () => page.locator(".fc-pin.is-num").evaluateAll((els) => els.map((e) => Number(e.innerText)).sort((a, b) => a - b));
  const nums = () => page.locator(".fc-nsheet-num").evaluateAll((els) => els.map((e) => Number(e.innerText)));
  const n0 = await nums();
  assert.deepEqual(n0, n0.map((_, i) => i + 1), "numbered 1, 2, 3…"); assert.deepEqual(await pins(), n0, "the same numbers on the map");
  assert.equal(await page.locator('[data-hpd-smoke="fc-nlist"] [data-hpd-smoke="fc-ns-answer"]').count(), n0.length, "each has its Answer");
  // Borough buttons: only those in the list, the counts add up, the map goes there.
  const boro = await smoke("fc-nsheet-boro").evaluateAll((els) => els.map((e) => ({ b: e.dataset.boro, n: Number(/(\d+)$/.exec(e.textContent)[1]) })));
  if (boro.length) {
    assert.equal(boro.slice(1).reduce((a, x) => a + x.n, 0), boro[0].n, `the boroughs add up: ${JSON.stringify(boro)}`);
    for (const x of boro.slice(1)) {
      await page.locator(`[data-hpd-smoke="fc-nsheet-boro"][data-boro="${x.b}"]`).click(); await page.waitForTimeout(900);
      const now = await nums(); assert.equal(now.length, x.n, `${x.b}: ${x.n} in the list`);
      const lit = await page.evaluate(() => { const top = document.querySelector('[data-hpd-smoke="fc-notice-chooser"]').getBoundingClientRect().top; return [...document.querySelectorAll(".fc-pin.is-num:not(.is-dim)")].filter((e) => { const r = e.getBoundingClientRect(); return r.top > 50 && r.bottom <= top + 4 && r.left >= 0 && r.right <= innerWidth; }).map((e) => Number(e.innerText)).sort((a, b) => a - b); });
      assert.deepEqual(lit, now, `${x.b}: its jobs are on the map above the list`);
      if (x === boro[1]) await shots("3-borough");
    }
    await page.locator('[data-hpd-smoke="fc-nsheet-boro"][data-boro="All"]').click(); await seesAll("back to All");
  }
  // Tap a job in the list: its pin gets bigger, Open job shows; tap a number on the map: the list goes to it.
  const last = smoke("fc-nlist-row").last(), lo = await last.getAttribute("data-omo"), ln = await last.locator(".fc-nsheet-num").innerText();
  await last.locator('[data-hpd-smoke="fc-nlist-pick"]').click(); await page.waitForTimeout(900);
  assert.equal(await page.locator(".fc-pin.is-num.is-on").innerText(), ln, "its number is the big one"); await shots("4-picked");
  const at = await page.locator(".fc-pin.is-num.is-on").boundingBox(), sh = await smoke("fc-notice-chooser").boundingBox();
  assert.ok(at.y > 50 && at.y + at.height <= sh.y + 4, "the picked job is above the list");
  await last.locator('[data-hpd-smoke="fc-nlist-open"]').click();
  await page.locator("#fc-job-card").waitFor({ timeout: 8000 }); assert.ok((await page.locator("#fc-job-card").innerText()).includes(lo), "Open job opens that job");
  await page.locator("#fc-job-card button[aria-label='Close']").first().click(); await smoke("fc-nside-list").waitFor({ timeout: 8000 }); // back where you were
  await smoke("fc-notices-open").click(); await smoke("fc-nside-list").waitFor({ timeout: 8000 }); await page.waitForTimeout(900);
  const pb = await page.evaluate(() => { const e = document.querySelector(".fc-pin.is-num"), r = e.getBoundingClientRect(); return { n: e.innerText, x: r.x, y: r.y, width: r.width, height: r.height }; }), p1 = pb.n; // read at once: the map redraws its pins
  await page.mouse.click(pb.x + pb.width / 2, pb.y + pb.height / 2);
  await page.locator(".fc-nsheet-row.is-on").waitFor({ timeout: 5000 }); await page.waitForTimeout(700);
  assert.equal(await page.locator(".fc-nsheet-row.is-on .fc-nsheet-num").innerText(), p1, "a number on the map opens the list at that job");
  // Down again: the whole map.
  await smoke("fc-nside-list").click(); await smoke("fc-nlist").waitFor({ state: "detached" }); await seesAll("slid down");
  await smoke("fc-nside-list").click();
  const plain = page.locator('[data-hpd-smoke="fc-nlist-row"]:has(button[data-hpd-smoke="fc-ns-answer"])').first(), po = await plain.getAttribute("data-omo");
  await plain.locator('[data-hpd-smoke="fc-ns-answer"]').click();
  await smoke("fc-board").waitFor({ timeout: 8000 });
  assert.ok((await smoke("fc-board").innerText()).includes(po), "Answer opens that job's notice");
  await smoke("fc-notices-open").click(); await smoke("fc-nside-list").waitFor({ timeout: 8000 }); await smoke("fc-nside-list").click();
  const again = (await smoke("fc-nside-again").count()) ? Number(/(\d+)/.exec(await smoke("fc-nside-again").innerText())[1]) : 0;
  if (again) {
    await smoke("fc-nside-again").click();
    await page.waitForFunction(() => document.querySelectorAll('[data-hpd-smoke="fc-notice-pin"]').length && [...document.querySelectorAll('[data-hpd-smoke="fc-notice-pin"]')].every((e) => /AGAIN/.test(e.dataset.word)), null, { timeout: 8000 });
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/notices-again.png` });
  }
  await smoke("fc-notices-open").click();
  await page.waitForFunction(() => ![...document.querySelectorAll('[data-hpd-smoke="fc-notice-pin"] .fc-pin-num')].some((e) => /AGAIN/.test(e.textContent)), null, { timeout: 8000 });
  console.log(`  first tap ${(await words()).length}, asked again ${again}`);
  await smoke("fc-notices-open").click(); await page.waitForTimeout(1200);
  await seesAll("second tap");
  // Tapped again: still the notices on the map.
  await smoke("fc-notices-open").click();
  await page.waitForTimeout(800);
  assert.ok((await pinsInView()) > 0 && (await smoke("fc-nhome").count()) === 0 && (await smoke("fc-notice-chooser").count()) === 1, "second tap stays on the map");
  await smoke("fc-nside-list").click(); await smoke("fc-notice-change").click();
  await smoke("fc-notice-boxes").click();
  await smoke("fc-nhome").waitFor({ timeout: 10000 });
  await page.waitForFunction(() => /^\d+$/.test(document.querySelector('[data-hpd-smoke="fc-nhome-answer"] em')?.textContent || ""), null, { timeout: 20000 });
  await page.waitForTimeout(1200);
  await snooze();
  await shot("1-boxes");
  // Every box and button is on the phone's width, big enough for a finger, and none covers another.
  const boxes = await page.locator('[data-hpd-smoke="fc-nhome"] button').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { t: e.textContent.slice(0, 20), l: r.left, r: r.right, top: r.top, b: r.bottom }; }));
  for (const [i, a] of boxes.entries()) {
    assert.ok(a.l >= 0 && a.r <= 390 && a.b - a.top >= 44, `${a.t} fits: ${JSON.stringify(a)}`);
    for (const b of boxes.slice(i + 1)) assert.ok(a.r <= b.l + 1 || b.r <= a.l + 1 || a.b <= b.top + 1 || b.b <= a.top + 1, `${a.t} and ${b.t} overlap`);
  }
  assert.equal(await page.locator('[data-hpd-smoke="fc-hpd-ping"][data-kind="urgent"]:visible').count(), 0, "the deadline alert does not cover the boxes");
  assert.equal(Number(await smoke("fc-notices-badge").innerText()), await num("fc-nhome-answer"), "the number on the button is the box's number");
  // No red on the button or the boxes (owner, 25 Dec: "the red label is still there").
  const red = await page.evaluate(() => { const isRed = (c) => { const [r, g, b, a = 1] = (c.match(/[\d.]+/g) || []).map(Number); return a > 0.3 && r > 150 && g < 90 && b < 90; }; return [...document.querySelectorAll('[data-hpd-smoke="fc-notices-open"], [data-hpd-smoke="fc-notices-open"] *, [data-hpd-smoke="fc-nhome"], [data-hpd-smoke="fc-nhome"] *')].filter((e) => { const c = getComputedStyle(e); return isRed(c.backgroundColor) || isRed(c.color) || (parseFloat(c.borderTopWidth) > 0 && isRed(c.borderTopColor)); }).map((e) => e.className); });
  assert.deepEqual(red, [], "no red");
  // The most urgent one is the one HPD found a problem with; Do it opens it first.
  assert.equal(await smoke("fc-nhome-top").getAttribute("data-omo"), BLANK);
  const toAnswer = await num("fc-nhome-answer");
  assert.ok(toAnswer >= 2, `to answer: ${toAnswer}`);
  await smoke("fc-nhome-do").click();
  const walk = smoke("fc-walk");
  await walk.waitFor();
  await page.waitForTimeout(400);
  await shot("2-one");
  assert.equal(await walk.getAttribute("data-omo"), BLANK);
  assert.equal(await smoke("fc-walk-count").innerText(), `1 of ${toAnswer}`, "the box's number is how many come up");
  assert.equal(await walk.locator(".fc-walk-go .is-main").count(), 1, "one big button");
  assert.match(await walk.locator(".fc-walk-go .is-main").innerText(), /Fix it/);
  // The big button and Later / Handled are on screen without scrolling, above the bottom buttons.
  const seen = await page.evaluate(() => [".fc-walk-go .is-main", ".fc-walk footer .is-done", '[data-hpd-smoke="fc-walk-next-btn"]', '[data-hpd-smoke="fc-notices-open"]'].map((q) => { const e = document.querySelector(q); const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }));
  assert.deepEqual(seen, [true, true, true, true], "main button, Handled, Later and the bottom Notices button can be tapped");
  // Handled takes two taps, is saved, and moves on; ✕ comes back to the boxes with one less.
  await smoke("fc-walk-handled").click();
  assert.ok(!posted.some((p) => p.key === `HANDLED-${BLANK}`), "one tap saves nothing");
  await smoke("fc-walk-handled").click();
  await page.waitForFunction((o) => document.querySelector('[data-hpd-smoke="fc-walk"]')?.getAttribute("data-omo") !== o, BLANK, { timeout: 5000 });
  assert.ok(posted.some((p) => p.key === `HANDLED-${BLANK}`));
  await shot("3-next");
  await smoke("fc-walk-stop").click();
  await smoke("fc-nhome").waitFor();
  assert.equal(await num("fc-nhome-answer"), toAnswer - 1, "one less to answer");
  // Reply opens the board on that job; closing it comes back to the same notice.
  await smoke("fc-nhome-answer").click();
  const omo = await walk.getAttribute("data-omo");
  await smoke("fc-walk-reply").click();
  await smoke("fc-board").waitFor({ timeout: 8000 });
  await page.waitForTimeout(600);
  await smoke("fc-board-close").click();
  await walk.waitFor({ timeout: 5000 });
  assert.equal(await walk.getAttribute("data-omo"), omo, "back on the same notice");
  // The bottom Notices button goes back to the boxes.
  await smoke("fc-notices-open").click();
  await smoke("fc-nhome").waitFor();
  // Waiting on HPD: the one whose paperwork went out.
  await smoke("fc-nhome-waiting").click();
  assert.match(await smoke("fc-nhome-waiting-list").innerText(), new RegExp(SENT));
  assert.equal(await smoke("fc-nhome-waiting-list").locator("li").count(), await num("fc-nhome-waiting"));
  await shot("4-waiting");
  await smoke("fc-nhome-waiting").click();
  // Fix and get paid: only Procurement's tabs. Read messages: no tabs. All lists: both. Each comes back.
  const depts = () => page.locator('.fc-notice-dept:visible').count();
  const back = async () => { await smoke("fc-notices-sheet").locator('header button[aria-label="Close"]').click(); await smoke("fc-nhome").waitFor(); };
  await smoke("fc-nhome-fix").click(); await smoke("fc-notices-sheet").waitFor(); assert.equal(await depts(), 1); await shot("5-fix"); await back();
  await smoke("fc-nhome-messages").click(); await smoke("fc-notices-sheet").waitFor(); assert.equal(await depts(), 0); await shot("6-messages"); await back();
  await smoke("fc-nhome-lists").click(); await smoke("fc-notices-sheet").waitFor(); assert.equal(await depts(), 2); await back();
  // On the map, and ✕ goes back to every job.
  await smoke("fc-nhome-map").click();
  await smoke("fc-notice-chooser").waitFor();
  await smoke("fc-nside-list").click(); await smoke("fc-notice-change").click(); await smoke("fc-notice-boxes").click(); // from the notice map: the boxes again
  await smoke("fc-nhome").waitFor();
  await smoke("fc-nhome-close").click();
  await smoke("fc-nhome").waitFor({ state: "detached" });
  assert.equal(await smoke("fc-notice-chooser").count(), 0, "✕: just the map");
  assert.deepEqual(errors, []);
  console.log(`PASS notices: four boxes, ${toAnswer} to answer one at a time with one big button, Handled in two taps, every list comes back to the boxes`);
} finally {
  await browser.close();
}
