// 📤 Idea (auto upgrade 22 Dec), at iPhone size: a 📅 return visit stop in Plan my day has one button that sends the worker
// the address and the places to shoot in his chat. Nothing goes before the tap; a failed send says why and can be tried
// again; once sent it says so. Other stops have no such button. Status server and chat faked.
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
  const sentAt = new Date(Date.now() - 2 * 86400000 - 3600000).toISOString();
  await c.route("**/data/sent_paperwork.json*", (r) => r.fulfill({ json: { jobs: {} } }));
  await c.route("**/data/hpd_job_status.json*", (r) => r.fulfill({ json: { jobs: {} } }));
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  await c.addInitScript(([job, at]) => { try { localStorage.setItem("hpd-job-workflow-overrides-v2", JSON.stringify({ [job]: { ReturnVisitAt: at, ReturnVisitPlaces: "Kitchen · Bathroom" } })); } catch { /* */ } }, [JOB, sentAt]);
  const sent = [];
  let signedIn = false;
  await c.route(/\/api\/drive\/worker-chat-boss$/, (r) => {
    const body = JSON.parse(r.request().postData() || "{}");
    if (!body.text) return r.fulfill({ json: { messages: [] } });
    if (!signedIn) return r.fulfill({ status: 401, json: { error: "not signed in" } });
    sent.push(body);
    return r.fulfill({ json: { messages: [{ at: new Date().toISOString(), from: "boss", text: body.text }] } });
  });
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
  const btn = stops.nth(at).locator('[data-hpd-smoke="plan-send-places"]');
  assert.equal((await btn.innerText()).trim(), "📤 Send him the address and places");
  assert.equal(await page.locator('[data-hpd-smoke="plan-send-places"]').count(), 1, "only the return visit stop has the button");
  const look = await btn.evaluate((el) => { const s = getComputedStyle(el); const b = el.getBoundingClientRect(); return { bg: s.backgroundColor, color: s.color, font: parseFloat(s.fontSize), h: b.height, right: b.right }; });
  assert.deepEqual([look.bg, look.color], ["rgb(31, 41, 55)", "rgb(255, 255, 255)"], "white on the dark panel");
  assert.ok(look.font >= 16 && look.h >= 44 && look.right <= 390, JSON.stringify(look));
  assert.equal(sent.length, 0, "nothing goes before the tap");
  await btn.click();
  const note = stops.nth(at).locator('[data-hpd-smoke="plan-send-places-note"]');
  await note.waitFor({ timeout: 10000 });
  assert.match(await note.innerText(), /Sign in to Google/);
  assert.equal(sent.length, 0);
  signedIn = true;
  if (process.env.SHOT) await stops.nth(at).screenshot({ path: process.env.SHOT });
  await btn.click();
  const done = stops.nth(at).locator('[data-hpd-smoke="plan-places-sent"]');
  await done.waitFor({ timeout: 10000 });
  assert.equal((await done.innerText()).trim(), "📤 Sent to your worker: the address and 2 places.");
  assert.equal(sent.length, 1, "sent once");
  assert.equal(sent[0].jobId, JOB);
  const street = String(placed[0].BuildingAddress).split(",")[0].trim();
  assert.ok(sent[0].text.startsWith("📅 Return visit: ") && sent[0].text.includes(street), sent[0].text);
  assert.ok(sent[0].text.endsWith(`Shoot the after photo of: Kitchen · Bathroom (job ${JOB})`), sent[0].text);
  assert.equal(await btn.count(), 0, "no second send");
  assert.equal(await note.count(), 0, "the note goes away");
  if (process.env.SHOT) await stops.nth(at).screenshot({ path: process.env.SHOT.replace(/\.png$/, "-sent.png") });
  assert.deepEqual(errors, []);
  console.log(`PASS plan send places: ${JOB} stop ${at + 1}: one tap sends the address and Kitchen · Bathroom, once`);
} finally {
  await browser.close();
}
