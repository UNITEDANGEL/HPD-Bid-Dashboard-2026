// 📅 Job card dates (owner, 24 Nov: "I need to see all dates on job card award start complete"; plan 2026-12-04-a: one
// dates line instead of 3 boxes): the dates on one line at the top, big and fitting an iPhone; tap it for every date.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const JOB = "EQ15239";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(context);
  await context.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').click();
  await page.locator('[data-hpd-smoke="fc-jobs-open"]').click();
  await page.locator('[data-hpd-smoke="fc-jobs-search"]').fill(JOB);
  await page.locator(`[data-hpd-smoke="fc-jobs-row"][data-omo="${JOB}"] button`).first().click();
  await page.locator("#fc-job-card").waitFor({ timeout: 20000 });
  // 📅 One dates line (plan 2026-12-04-a): award, start, finish (and the 2nd try / days left) on one line, big
  // enough to read and fitting an iPhone; the 3 date boxes are gone; tapping the line opens "All job dates".
  assert.equal(await page.locator('[data-hpd-smoke="jc-date-strip"]').count(), 0, "the 3 date boxes are gone");
  const line = page.locator('[data-hpd-smoke="jc-dates-line"]');
  await line.waitFor({ timeout: 20000 });
  const info = await line.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { text: el.innerText, right: r.right, height: r.height, vw: window.innerWidth, over: el.scrollWidth > el.clientWidth + 1, dateSize: parseFloat(getComputedStyle(el.querySelector("b")).fontSize), parts: [...el.querySelectorAll("[data-date]")].map((x) => x.getAttribute("data-date")) };
  });
  assert.deepEqual(info.parts.slice(0, 3), ["award", "start", "finish"], "award, start, finish on the line");
  assert.match(info.text, /Award/);
  assert.match(info.text, /Start/);
  assert.match(info.text, /Done/);
  assert.ok(info.right <= info.vw && !info.over, `the line fits the phone: ${JSON.stringify(info)}`);
  assert.ok(info.height < 140, `one short line, not boxes: ${info.height}px`);
  assert.ok(info.dateSize >= 16, "dates are big");
  if (/Done \d/.test(info.text)) assert.doesNotMatch(info.text, /overdue/, `work done: no "days overdue" next to it: ${info.text}`);
  assert.ok(!/[0-9]{4}-[0-9]{2}-[0-9]{2}/.test(info.text), `one date style (mm/dd/yy): ${info.text}`);
  // The same dates aren't repeated lower down: no Awarded / Start / Complete by boxes in the status box or Job info.
  assert.doesNotMatch(await page.locator('[data-hpd-smoke="jc-key-dates"]').innerText().catch(() => ""), /Complete by/, "no repeated date boxes");
  assert.equal(await page.locator('#fc-job-card .jc-facts [data-hpd-smoke="jc-awarded"]').count(), 0, "no Awarded box in Job info");
  const all = page.locator("#fc-job-card details.jc-dates");
  assert.equal(await all.evaluate((d) => d.open), false, "the full list waits until the line is tapped");
  await line.click();
  await page.waitForFunction(() => document.querySelector("#fc-job-card details.jc-dates")?.open === true, null, { timeout: 5000 });
  assert.match(await all.innerText(), /Maturity date[\s\S]*Contract start[\s\S]*Contract finish/, "tap shows every date");
  assert.deepEqual(errors, []);
  console.log(`PASS job card dates line: ${info.text.replace(/\s+/g, " ")}`);
} finally {
  await browser.close();
}
