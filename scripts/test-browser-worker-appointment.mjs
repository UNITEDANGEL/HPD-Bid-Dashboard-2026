// 📅 22 Dec (owner: "on the worker job card we might want to save the appointment also ... the calendar ... good for the
// notes"): he taps a day, an hour, what the tenant said and a note; it's on his card (also after reopening), and the owner's
// job card has the appointment without opening the chat.
import assert from "node:assert/strict";
import { chromium } from "playwright";
const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const S = (k) => `[data-hpd-smoke="${k}"]`;
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", locale: "en-US", timezoneId: "America/New_York" });
  let chat = [], overrides = {};
  await c.route(/\/api\//, (r) => r.fulfill({ json: {} }));
  await c.route(/\/api\/drive\/worker-chat$/, (r) => { const b = r.request().postDataJSON?.() || {}; if (b.text) chat.push({ at: new Date().toISOString(), from: "worker", text: b.text }); return r.fulfill({ json: { messages: chat, files: [] } }); });
  await c.route(/hpd-status-worker/, (r) => r.fulfill({ json: { ok: true, overrides, accepted: [] } }));
  const page = await c.newPage(); const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  const url = `${baseUrl}/worker/#o=TEST-0001&k=t1.AAAAAAAAAAAAAAAAAAAAAA&t=Sample&p=2125550100`;
  await page.goto(url, { waitUntil: "load" });
  await page.locator(S("worker-appt-open")).click({ timeout: 30000 });
  await page.locator(S("worker-appt-save")).click();
  assert.match(await page.locator(S("worker-appt-msg")).innerText(), /Tap a day/);
  // A day next month: always in the future.
  await page.locator(S("worker-appt-next-month")).click();
  const day = page.locator(`${S("worker-appt-day")}`).nth(14);
  const date = await day.getAttribute("data-date"); await day.click();
  await page.locator(`${S("worker-appt-hour")}[data-hour="14:00"]`).click();
  await page.locator(S("worker-appt-chip")).first().click();
  const box = await day.boundingBox(); assert.ok(box.height >= 44, "days are big enough to tap");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "no sideways scroll");
  assert.match(await page.locator(S("worker-appt-save")).innerText(), /2–3 PM/);
  await page.locator(S("worker-appt-save")).click();
  await page.locator(S("worker-appt-saved")).waitFor();
  assert.match(await page.locator(S("worker-appt-saved")).innerText(), /the tenant said yes[\s\S]*15 · 2–3 PM[\s\S]*Call before coming/);
  assert.equal(chat.length, 1); assert.match(chat[0].text, /^📅 HPD job TEST-0001 · Appointment confirmed: .* 2:00 PM to 3:00 PM\. Note: Call before coming$/);
  const cal = await page.locator(S("worker-appt-calendar")).getAttribute("href");
  assert.match(cal, /\/api\/appointment-calendar\?/); assert.doesNotMatch(cal, /5550100|Sample|before\+coming/, "no tenant details or note in the calendar link");
  assert.match(decodeURIComponent(await page.locator(S("worker-appt-text")).getAttribute("href")), /^sms:2125550100.*your appointment is/);
  // Reopened: still there. Then a note alone.
  await page.goto("about:blank"); await page.goto(url, { waitUntil: "load" });
  await page.locator(S("worker-appt-saved")).waitFor({ timeout: 30000 });
  await page.locator(S("worker-appt-open")).click();
  await page.locator(S("worker-appt-note")).fill("Leak is from the apartment above");
  await page.locator(S("worker-note-save")).click();
  await page.locator(S("worker-notes")).waitFor();
  assert.match(await page.locator(S("worker-notes")).innerText(), /Leak is from the apartment above/);
  assert.equal(chat[1].text, "📝 HPD job TEST-0001 · Note: Leak is from the apartment above");
  // The owner's card.
  overrides = { "TEST-0001": { OMO: "TEST-0001", WorkerAppt: `${date} 14:00-15:00 confirmed`, WorkerApptAt: new Date().toISOString() } };
  const boss = await c.newPage(); boss.on("pageerror", (e) => errors.push(e.message));
  await boss.goto(`${baseUrl}/map/?view=all&map=1&job=TEST-0001`, { waitUntil: "load" });
  await boss.waitForFunction((d) => JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}")["TEST-0001"]?.Appointment?.date === d, date, { timeout: 60000 });
  assert.match(await boss.locator("#fc-job-card").innerText(), /2–3 PM/, "the appointment shows on the owner's card");
  // He cancels it.
  await page.locator(S("worker-appt-open")).click(); await page.locator(S("worker-appt-cancel")).click();
  await page.locator(S("worker-appt-saved")).waitFor({ state: "detached" });
  assert.match(chat.at(-1).text, /Appointment cancelled/);
  assert.deepEqual(errors, []);
  console.log("PASS worker appointment: day + hour + note saved from the calendar, still there when reopened, note alone, on the owner's card, cancelled");
} finally { await browser.close(); }
