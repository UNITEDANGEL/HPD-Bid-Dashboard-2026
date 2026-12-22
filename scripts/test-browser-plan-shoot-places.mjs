// 📷 Idea (auto upgrade 22 Dec), at iPhone size: a 📅 return visit stop in Plan my day lists the 🚫 places still
// waiting for his after photo ("📷 Shoot the after photo of: Kitchen · Bathroom"), large and readable; other stops
// have no such line. Status server faked.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", permissions: ["geolocation"], geolocation: { latitude: 40.7282, longitude: -73.7949 } });
  await routePrivate(c);
  const all = await (await fetch(`${baseUrl}/data/COA_Fetcher_2026.json`)).json();
  const placed = all.filter((j) => Number(j.Latitude) > 40.8 && Number(j.Longitude) && /^E[A-Z]\d+$/.test(String(j.OMO || "")) && !String(j.WorkflowStatus || j.Status || "").trim());
  const JOB = placed[0].OMO;
  const sent = new Date(Date.now() - 2 * 86400000 - 3600000).toISOString();
  await c.route("**/data/sent_paperwork.json*", (r) => r.fulfill({ json: { jobs: {} } }));
  await c.route("**/data/hpd_job_status.json*", (r) => r.fulfill({ json: { jobs: {} } }));
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  await c.addInitScript(([job, at]) => { try { localStorage.setItem("hpd-job-workflow-overrides-v2", JSON.stringify({ [job]: { ReturnVisitAt: at, ReturnVisitPlaces: "Kitchen · Bathroom" } })); } catch { /* */ } }, [JOB, sent]);
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1&fieldFlowTest=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
  await page.waitForTimeout(3000);
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').click();
  await page.locator(".fc-reveal-controls").dispatchEvent("click");
  await page.getByRole("button", { name: "Plan my day" }).click();
  await page.getByRole("button", { name: "Plan 5 jobs near me" }).click();
  const stops = page.locator(".plan-my-day__results article");
  await stops.first().waitFor({ timeout: 20000 });
  const texts = await stops.allInnerTexts();
  const at = texts.findIndex((t) => t.includes(JOB));
  assert.ok(at >= 0, `return visit job ${JOB} is a stop`);
  const line = stops.nth(at).locator('[data-hpd-smoke="plan-shoot-places"]');
  assert.equal((await line.innerText()).trim(), "📷 Shoot the after photo of: Kitchen · Bathroom");
  assert.equal(await line.getAttribute("data-count"), "2");
  assert.equal(await page.locator('[data-hpd-smoke="plan-shoot-places"]').count(), 1, "only the return visit stop lists places");
  // Large and light on the dark card (no dark on dark).
  const look = await line.evaluate((el) => {
    const lum = (rgb) => { const [r, g, b] = rgb.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
    return { size: parseFloat(getComputedStyle(el).fontSize), text: lum(getComputedStyle(el).color) };
  });
  assert.ok(look.size >= 16, `size ${look.size}`);
  assert.ok(look.text > 0.7, `light text ${look.text}`);
  if (process.env.SHOT) await stops.nth(at).screenshot({ path: process.env.SHOT });
  assert.deepEqual(errors, []);
  console.log(`PASS plan shoot places: ${JOB} stop ${at + 1} lists Kitchen · Bathroom`);
} finally {
  await browser.close();
}
