// 💵 Today's money (idea list) at iPhone size, Wednesday Nov 11 3 PM New York: one job finished today ($ its award) and
// one on Monday -> the chip "💵 $X today · $Y week" next to the weather; tap -> the helper lists today's job. No real data
// leaves the test (status server faked).
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(context);
  await context.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  await context.addInitScript(() => { if (window.speechSynthesis) window.speechSynthesis.speak = (u) => { setTimeout(() => u.onend?.(), 20); }; });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.clock.install({ time: new Date("2026-11-11T20:00:00Z") });
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
  // Two jobs with an award amount (read on their cards).
  await page.locator('[data-hpd-smoke="fc-jobs-open"]').click();
  const ids = await page.locator('[data-hpd-smoke="fc-jobs-row"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-omo")));
  const amounts = {};
  for (const id of ids.slice(0, 30)) {
    if (!(await page.locator('[data-hpd-smoke="fc-jobs"]').count())) await page.locator('[data-hpd-smoke="fc-jobs-open"]').click();
    await page.locator(`[data-hpd-smoke="fc-jobs-row"][data-omo="${id}"] button`).first().click();
    await page.locator("#fc-job-card").waitFor({ timeout: 20000 });
    await page.clock.runFor(400);
    const m = /\$\s?([\d,]+)(?:\.\d+)?/.exec(await page.locator("#fc-job-card").textContent());
    if (m) amounts[id] = Number(m[1].replace(/,/g, ""));
    await page.locator(".fc-job-sheet-close").click();
    if (Object.keys(amounts).length >= 3) break;
  }
  const [a, b, c] = Object.keys(amounts);
  assert.ok(a && b && c, "three jobs with an award");
  await page.evaluate(({ a, b, c }) => {
    localStorage.setItem("hpd-job-workflow-overrides-v2", JSON.stringify({
      [a]: { FieldOutcome: "WORK_COMPLETED", ActualWorkCompletionDate: "2026-11-11T17:00:00.000Z" },
      [b]: { FieldOutcome: "WORK_COMPLETED", ActualWorkCompletionDate: "2026-11-09T15:00:00.000Z" },
      // 20 Nov (owner: "today's payment count is not showing all closed jobs"): refused access closed today counts too,
      // dated by when it was closed in the app.
      [c]: { FieldOutcome: "REFUSED_ACCESS", FieldVisitHistory: [{ recordedAt: "2026-11-11T18:30:00.000Z", outcome: "REFUSED_ACCESS", note: "" }] },
    }));
  }, { a, b, c });
  await page.reload({ waitUntil: "load" });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').click();
  const chip = page.locator('[data-hpd-smoke="fc-money-chip"]');
  await chip.waitFor({ timeout: 20000 });
  await page.clock.runFor(3000);
  const money = (n) => `$${n.toLocaleString("en-US")}`;
  const today = amounts[a] + 100; // refused access counts its $100 invoice, not the full award (owner, 20 Nov)
  const label = await chip.getAttribute("aria-label");
  assert.equal(label, `Earned ${money(today)} today, ${money(today + amounts[b])} this week. Tap for the numbers`);
  assert.match(await chip.textContent(), new RegExp(`^💵\\${money(today)}today \\(2 closed\\) · \\${money(today + amounts[b])} week$`));
  // 🗺 13 Dec (app request 20261212145316): on a phone the chips are ONE slim line, never stacked boxes over the map.
  const strip = await page.locator('.fc-wx-row').evaluate((row) => ({ h: row.getBoundingClientRect().height, tops: [...row.children].map((c) => Math.round(c.getBoundingClientRect().top)), tall: [...row.children].map((c) => c.getBoundingClientRect().height).filter((h) => h > 40) }));
  assert.ok(strip.h <= 42, `chip strip is one line (${strip.h}px)`);
  assert.equal(new Set(strip.tops).size, 1, `all chips on the same line: ${strip.tops}`);
  assert.deepEqual(strip.tall, [], "no chip wraps its words onto a second line");
  await chip.click();
  // 3 Dec (owner: "I wanna see the stats. I don't want that thing to talk to me"): the numbers open on screen, no chat.
  const sheet = page.locator('[data-hpd-smoke="fc-money-sheet"]');
  await sheet.waitFor({ timeout: 10000 });
  assert.equal(await page.locator('[data-hpd-smoke="fc-agent-reply"]').count(), 0, "no talking");
  assert.match(await page.locator('[data-hpd-smoke="fc-money-today"]').innerText(), new RegExp(`Today\\s*\\${money(today)}\\s*2 closed`));
  assert.match(await page.locator('[data-hpd-smoke="fc-money-week"]').innerText(), new RegExp(`This week\\s*\\${money(today + amounts[b])}\\s*3 closed`));
  const list = await page.locator('[data-hpd-smoke="fc-money-jobs"]').innerText();
  assert.ok(list.includes(a) && list.includes(b) && list.includes(c) && list.includes("$100"), list);
  await page.locator('[data-hpd-smoke="fc-money-close"]').click();
  assert.equal(await sheet.count(), 0);
  // 🏆 3 Dec (app request 20261203185522): the Today chip opens today's awards, jobs closed today, bids and the week's money.
  await page.locator('[data-hpd-smoke="fc-won-chip"]').click();
  await page.locator('[data-hpd-smoke="fc-won-sheet"]').waitFor({ timeout: 10000 });
  assert.match(await page.locator('[data-hpd-smoke="fc-won-hero"]').innerText(), /No award yet today|You won \d+ job/);
  assert.match(await page.locator('[data-hpd-smoke="fc-won-closed"]').innerText(), new RegExp(`Closed today\\s*2\\s*\\${money(today)}`));
  assert.match(await page.locator('[data-hpd-smoke="fc-won-week"]').innerText(), new RegExp(`This week\\s*\\${money(today + amounts[b])}\\s*3 closed`));
  await page.locator('[data-hpd-smoke="fc-won-close"]').click();
  assert.equal(await page.locator('[data-hpd-smoke="fc-won-sheet"]').count(), 0);
  assert.deepEqual(errors, []);
  console.log("PASS day money: refused access closed today counts (2 closed on the chip); the chip shows today's and this week's money from finished jobs; tap opens the numbers (today, week, each job) with no talking");
} finally {
  await browser.close();
}
