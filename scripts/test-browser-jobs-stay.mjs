// 📅 Jobs on the map (owner, 8 Nov: "every time I click Jobs and close, the jobs disappear"; "when I click Jobs it
// should show me the jobs, not the list first; I can choose to see the list"; "by default 60 days, then I can pick any
// day"): the map starts on this year; Jobs opens on the map (the list folded to its bar) with the last 60 days; Close
// keeps those jobs on the map with "🔨 Your Jobs list · N jobs", ✕ All gives the whole year back; the days picked in
// Jobs and on the map are kept.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(context, { jobsDays: true });
  await context.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  const ready = async () => {
    await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
    while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').click();
    await page.waitForTimeout(5000); // the HPD files load after the jobs
  };
  const days = () => page.locator('[data-hpd-smoke="fc-days-menu-btn"]').innerText().then((t) => t.replace(/\s+/g, " ").trim());
  const count = async () => Number(await page.locator('[data-hpd-smoke="fc-days-btn-count"]').innerText());
  const jobsTitle = async () => Number(/(\d+) (?:jobs|on the map)/.exec(await page.locator('[data-hpd-smoke="fc-jobs-title"]').innerText())[1]);
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await ready();
  // Pending opens on every pending job, any date (owner, 10 Nov: "pending = all pending"); the year applies once picked.
  assert.match(await days(), /Any date ▾/, "Pending starts on every pending job, any date");
  const year = await count();
  // Jobs: on the map first (one slim line), all jobs; pick days in it.
  await page.locator('[data-hpd-smoke="fc-jobs-open"]').click();
  const sheet = page.locator('[data-hpd-smoke="fc-jobs"]');
  await sheet.waitFor();
  assert.ok(await sheet.evaluate((e) => e.classList.contains("is-mini")), "the map first, not the list");
  assert.equal(await page.locator('[data-hpd-smoke="fc-jobs-days-pick"]').inputValue(), "all", "all jobs");
  assert.ok((await sheet.boundingBox()).height < 90, "one slim line, not the list");
  const all = await jobsTitle();
  await page.locator('[data-hpd-smoke="fc-jobs-days-pick"]').selectOption("15");
  const fifteen = await jobsTitle();
  await page.locator('[data-hpd-smoke="fc-jobs-days-pick"]').selectOption("60");
  const sixty = await jobsTitle();
  assert.ok(fifteen <= sixty && sixty <= all, `15 (${fifteen}) <= 60 (${sixty}) <= all (${all})`);
  // 🔨 18 Dec (owner: "more options ... you cannot take that much space"): the job groups as chips in the same thin row;
  // Today / 7 days / Custom (From – To) in the days.
  const sheetH = (await sheet.boundingBox()).height;
  assert.ok(sheetH < 64, `thin row (${sheetH}px)`);
  for (const k of ["todo", "closeout", "secondtry", "waiting", "all"]) assert.equal(await page.locator(`[data-hpd-smoke="fc-jobs-mini-${k}"]`).count(), 1, `chip ${k}`);
  const opts = await page.locator('[data-hpd-smoke="fc-jobs-days-pick"] option').evaluateAll((o) => o.map((x) => x.value));
  for (const v of ["today", "7", "custom"]) assert.ok(opts.includes(v), `days option ${v}`);
  const startTab = await page.evaluate(() => ["todo", "closeout", "secondtry", "waiting", "all"].find((k) => document.querySelector(`[data-hpd-smoke="fc-jobs-mini-${k}"]`)?.getAttribute("aria-selected") === "true") || "all");
  await page.locator('[data-hpd-smoke="fc-jobs-mini-all"]').click();
  assert.equal(await page.locator('[data-hpd-smoke="fc-jobs-mini-all"]').getAttribute("aria-selected"), "true");
  assert.ok(await sheet.evaluate((e) => e.classList.contains("is-mini")), "a chip keeps the map");
  await page.locator('[data-hpd-smoke="fc-jobs-days-pick"]').selectOption("custom");
  await page.locator('[data-hpd-smoke="fc-jobs-range-from"]').fill("2026-12-01");
  await page.locator('[data-hpd-smoke="fc-jobs-range-to"]').fill("2026-12-31");
  const dec = await jobsTitle();
  assert.ok(dec <= all, `custom December (${dec}) <= all`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/jobs-bar.png` });
  await page.locator(`[data-hpd-smoke="fc-jobs-mini-${startTab}"]`).click();
  await page.locator('[data-hpd-smoke="fc-jobs-days-pick"]').selectOption("60");
  // ☰ List when you want it; 🗺 Map folds it again.
  await page.locator('[data-hpd-smoke="fc-jobs-fold"]').click();
  assert.ok(!(await sheet.evaluate((e) => e.classList.contains("is-mini"))));
  assert.equal(await page.locator('[data-hpd-smoke="fc-jobs-row"]').count(), sixty);
  await page.locator('[data-hpd-smoke="fc-jobs-fold"]').click();
  // Close: the same jobs stay on the map.
  await page.locator('[data-hpd-smoke="fc-jobs-close"]').click();
  await page.waitForTimeout(1000);
  const kept = page.locator('[data-hpd-smoke="fc-jobs-kept"]');
  await kept.waitFor({ timeout: 5000 });
  assert.match(await kept.innerText(), new RegExp(`Your Jobs list · ${sixty} job`));
  assert.equal(await count(), sixty, "the jobs you saw stay on the map");
  // ✕ All: the starting view again (every pending job).
  await page.locator('[data-hpd-smoke="fc-jobs-kept-x"]').click();
  await page.waitForTimeout(800);
  assert.equal(await kept.count(), 0);
  assert.equal(await count(), year);
  // Days picked on the map are kept after the app opens again; picking days also ends the Jobs view.
  await page.locator('[data-hpd-smoke="fc-jobs-open"]').click();
  await page.locator('[data-hpd-smoke="fc-jobs-close"]').click();
  await kept.waitFor({ timeout: 5000 });
  await page.locator('[data-hpd-smoke="fc-days-menu-btn"]').click();
  await page.locator('[data-hpd-smoke="fc-days-last30"]').click();
  await page.waitForTimeout(800);
  assert.equal(await kept.count(), 0, "picking days shows the map's days");
  assert.match(await days(), /Last 30 ▾/);
  const thirty = await count();
  await page.reload({ waitUntil: "load" });
  await ready();
  assert.match(await days(), /Last 30 ▾/, "30 days remembered");
  assert.equal(await count(), thirty);
  await page.locator('[data-hpd-smoke="fc-days-menu-btn"]').click();
  await page.locator('[data-hpd-smoke="fc-days-year"]').click();
  assert.deepEqual(errors, []);
  console.log(`PASS jobs on the map: Pending starts on any date (${year}); Jobs opens on the map with all jobs (${all}; 60: ${sixty}; 15: ${fifteen}), ☰ List when wanted; Close keeps the ${sixty} on the map, ✕ All gives ${year} back; 30 days remembered`);
} finally {
  await browser.close();
}
