// 🌓 No text you can't read (owner, 17 Dec: "dark color with dark color. You don't see the work order number ... make sure
// nothing like that happens in the app ever again"): opens the main screens at iPhone size and checks every visible word
// against what's behind it (scripts/contrast-scan.mjs, at least 3:1). Fails with the words, colors and where.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";
import { contrastScan } from "./contrast-scan.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const report = {};
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => (r.request().method() === "POST" ? r.fulfill({ json: { ok: true } }) : r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } })));
  const page = await c.newPage();
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').click();
  const scan = async (name, root = "body") => {
    await page.waitForTimeout(1500);
    // Open every fold so its words are checked too.
    await page.evaluate((r) => document.querySelectorAll(`${r} details`).forEach((d) => { d.open = true; }), root);
    await page.waitForTimeout(300);
    const bad = await page.evaluate(contrastScan, root);
    const seen = new Map();
    for (const b of bad) { const k = `${b.where} ${b.color} on ${b.bg}`; if (!seen.has(k)) seen.set(k, `"${b.text}" ${b.ratio}:1 · ${k}`); }
    report[name] = [...seen.values()];
  };
  const open = async (smokes, name, root) => {
    for (const smoke of [].concat(smokes)) {
      const b = page.locator(`[data-hpd-smoke="${smoke}"]`).first();
      if (!(await b.count())) { report[name] = [`(button ${smoke} not found)`]; return; }
      await b.click({ timeout: 15000 });
      await page.waitForTimeout(800);
    }
    await scan(name, root);
    await page.keyboard.press("Escape").catch(() => {});
    await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
    await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
    while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').click();
  };
  await scan("map");
  await open(["fc-notices-open", "fc-nside-list"], "notices by borough", "body"); // 29 Dec
  await open(["fc-notices-open", "fc-nside-list", "fc-notice-change", "fc-notice-board-open"], "vendor tracking board", "body");
  await open(["fc-notices-open", "fc-nside-list", "fc-notice-change", "fc-notice-boxes"], "notices, the four boxes", "body");
  await open(["fc-notices-open"], "notices on the map", "body");
  await open(["fc-notices-open", "fc-nside-list", "fc-notice-change", "fc-notice-boxes", "fc-nhome-answer"], "one notice at a time", "body");
  await open("fc-jobs-open", "jobs list", "body");
  await open("fc-bids-open", "bids", "body");
  await open("fc-more-open", "menu (All)", "body");
  await open(["fc-more-open", "fc-follow-open"], "late list", "body");
  await page.goto(`${baseUrl}/map/?omo=TEST-0001&view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.locator("#fc-job-card").waitFor({ timeout: 90000 });
  await scan("job card", "#fc-job-card");
  const bad = Object.entries(report).filter(([, v]) => v.length);
  if (process.env.REPORT) console.log(JSON.stringify(report, null, 1));
  assert.deepEqual(bad, [], `Text you can't read:\n${bad.map(([k, v]) => `${k}:\n  ${v.join("\n  ")}`).join("\n")}`);
  console.log(`PASS contrast: no text under 3:1 on ${Object.keys(report).join(", ")}`);
} finally {
  await browser.close();
}
