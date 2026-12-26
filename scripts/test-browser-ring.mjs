// A ring for every notification (owner, 20 Oct: "ring for all notifications, including when they reply back"): with the
// app open on the map, a reply from HPD (Gafur on EP27382), a new invitation to bid and a 24-hour notice under 6 hours each
// show the banner and play their own tone (seen here as the phone's vibration pattern); the first look at the app only
// remembers what's there; each rings once. Real data plus one fake reply / invitation / notice; a fast clock.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const shots = process.env.SHOTS || "";
const fetched = await (await fetch(`${baseUrl}/data/upcoming_bids.json`)).json();
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  let stage = 0; // 0: as it is; 1: Gafur replied; 2: + a new invitation; 3: + a 24-hour notice with 4 hours left
  const t0 = Date.parse("2026-10-20T15:00:00Z");
  await routePrivate(context, {
    conversations: (d) => {
      const threads = [...d.threads];
      if (stage >= 1) threads.push({ id: "test-gafur", subject: "RE: [EXTERNAL] Re: OMO No: EP27382 Boro: Brooklyn", omos: ["EP27382"], kind: "missing docs", people: ["Deoranie Gafur"], count: 1, lastAt: new Date(t0 + 4 * 60000).toISOString(), waiting: true, messages: [{ at: new Date(t0 + 4 * 60000).toISOString(), from: "Deoranie Gafur", hpd: true, mine: false, subject: "RE: OMO EP27382", text: "Kindly confirm the date as to when job was completed.", files: [] }] });
      if (stage >= 3) threads.push({ id: "test-24", subject: "24 HR POOR PERFORMANCE NOTICE - OMO#EQ99997", omos: ["EQ99997"], kind: "past due", people: ["Test Tracker"], count: 1, lastAt: "2026-10-19T17:00:00Z", waiting: true, messages: [{ at: "2026-10-19T17:00:00Z", from: "test@hpd.nyc.gov", hpd: true, mine: false, subject: "24 HR", text: "Notice test@hpd.nyc.gov", files: [] }] });
      return { ...d, generatedAt: `2026-10-20T15:0${stage}:00Z`, threads };
    },
  });
  await context.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  const tomorrow = "2026-10-21";
  await context.route(/\/data\/upcoming_bids\.json/, (r) => r.fulfill({ json: { ...fetched, bids: [...fetched.bids, ...(stage >= 2 ? [{ ...fetched.bids[0], omo: "EX99999", address: "1 TEST PLACE", bidDue: tomorrow, bidDueTime: "11:00 AM" }] : [])] } }));
  await context.addInitScript(() => { localStorage.setItem("hpd-test-critical", "1"); window.__vib = []; navigator.vibrate = (p) => { window.__vib.push(JSON.stringify(p)); return true; }; });
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.clock.install({ time: new Date(t0) });
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.locator('[data-hpd-smoke="fc-notices-open"]').waitFor();
  await page.clock.runFor(4000);
  const ping = page.locator('[data-hpd-smoke="fc-hpd-ping"]');
  assert.equal(await ping.count(), 0, "the first look only remembers what's there");
  const vib = () => page.evaluate(() => window.__vib.slice());
  // Banners step aside after 5 s (1 Dec; was 20 s), so the clock moves in small steps while waiting for one.
  const wait = async (re) => { for (let i = 0; i < 225; i++) { if (await ping.count() && re.test(await ping.innerText())) return; await page.clock.runFor(2000); } throw new Error(`no banner ${re}: ${await ping.innerText().catch(() => "none")}`); };
  // 1. Gafur replies.
  stage = 1;

  await wait(/📋 Deoranie Gafur sent a request · EP27382/);
  assert.equal(await ping.getAttribute("data-kind"), "request", "Gafur's email is a 📋 request (its own alert)");
  // 1 Dec (owner: "I want them to look better and be much faster ... it takes up too much screen"): one slim bar.
  const bar = await ping.evaluate((el) => ({ h: el.getBoundingClientRect().height, slim: el.classList.contains("is-slim"), x: el.querySelector('[data-hpd-smoke="fc-hpd-ping-ok"]')?.textContent, life: el.style.getPropertyValue("--life"), when: el.querySelector(".fc-hpd-ping-when")?.textContent || "" }));
  assert.ok(bar.slim && bar.h <= 72, `slim bar: ${JSON.stringify(bar)}`);
  assert.equal(bar.x, "✕");
  assert.equal(bar.life, "5000ms", "leaves by itself in 5 s");
  assert.match(bar.when, /\d{1,2}:\d{2}\s?[AP]M/);
  assert.ok((await vib()).includes("[80,60,80]"), "the request tone rang");
  if (shots) await page.screenshot({ path: `${shots}/ring-1-reply.png` });
  await ping.locator('button[aria-label="Close"]').click();
  // 2. A new invitation to bid.
  stage = 2;
  const before = (await vib()).length;

  await wait(/New invitation to bid · EX99999/);
  assert.equal(await ping.getAttribute("data-kind"), "bid");
  assert.ok((await vib()).length > before, "rang");
  if (shots) await page.screenshot({ path: `${shots}/ring-2-invite.png` });
  await ping.locator(".fc-hpd-ping-main").click();
  // The alert opens that bid itself (21 Oct); back to the list.
  const bidSheet = page.locator('[data-hpd-smoke="fc-bid-sheet"]');
  await bidSheet.waitFor({ timeout: 20000 });
  assert.equal((await bidSheet.locator("header strong").innerText()).trim(), "EX99999");
  await bidSheet.locator("header button").first().click();
  // 3. A 24-hour notice with under 6 hours left (Monday 1 PM notice, due Tuesday 1 PM; now Tuesday ~11 AM).
  stage = 3;

  await wait(/EQ99997: \d+ h left on the notice|24-hour notice · EQ99997/);
  // The new 24-hour notice alerts as a ⏱ notice, then (under 6 h) as a ⏰ deadline.
  // Under 6 hours: the critical box in the middle (21 Oct); it rings once and stays on screen quietly (22 Oct).
  const crit = page.locator('[data-hpd-smoke="fc-hpd-ping"][data-kind="urgent"]');
  // It rings only while you're working the notices (owner, 5 Nov: "it keeps saying urgent ... only when we engage to
  // solve the notices"): open Notices.
  await page.locator('[data-hpd-smoke="fc-notices-open"]').click().then(() => page.locator('[data-hpd-smoke="fc-nhome-map"]').click());
  for (let i = 0; i < 90 && !(await crit.count()); i++) await page.clock.runFor(5000);
  await crit.waitFor({ timeout: 5000 });
  assert.match(await crit.innerText(), /EQ99997: \d+ h left on the notice/);
  assert.equal(await page.locator('[data-hpd-smoke="fc-critical"]').count(), 0, "no red box over the screen (25 Dec)");
  assert.ok((await vib()).includes("[120,60,120,60,120]"), "urgent ring");
  const v0 = (await vib()).length;
  await page.clock.runFor(31000);
  assert.equal((await vib()).length, v0, "rings once: no ring again after 30 s");
  assert.equal(await crit.count(), 0, "it leaves by itself");
  if (shots) await page.screenshot({ path: `${shots}/ring-3-urgent.png` });
  // Back to the bids screen (Notices was opened for the deadline alarm).
  await page.locator('[data-hpd-smoke="fc-notice-chooser-close"]').click({ timeout: 2000 }).catch(() => {});
  await page.locator('[data-hpd-smoke="fc-bids-open"]').click();
  // Each rings once: nothing new -> no banner again.
  const n = (await vib()).length;
  await page.clock.runFor(6 * 60 * 1000);
  assert.equal(await ping.count(), 0, "no repeat");
  assert.equal((await vib()).length, n, "no repeat ring");
  // Every alert is kept in 🔔 Notifications (20 Oct: "keep track of all"): 3 new, by kind; tap -> there + read; ✓ handled.
  // On the bids screen (opened from the invitation alert) the bell is in its header; back on the map, next to Filters.
  const bell = page.locator('[data-hpd-smoke="fc-bids-notif"]');
  await bell.waitFor();
  const n0 = Number(await bell.locator("b").innerText());
  assert.ok(n0 >= 4, `unread ${n0}`);
  await bell.click();
  const panel = page.locator('[data-hpd-smoke="fc-notif"]');
  const rows = panel.locator('[data-hpd-smoke="fc-notif-row"]');
  const kinds = await rows.evaluateAll((els) => els.map((e) => e.getAttribute("data-kind")));
  for (const k of ["urgent", "notice", "bid", "request"]) assert.ok(kinds.includes(k), `${k} kept: ${kinds}`);
  // 14 Nov: every alert has a 🤖 button that hands it to the helper.
  assert.equal(await panel.locator('[data-hpd-smoke="fc-notif-ask"]').count(), await rows.count(), "a helper button on every alert");
  // Better alerts (23 Oct): grouped by day, and the new ones read out loud on one tap.
  assert.match(await panel.locator('[data-hpd-smoke="fc-notif-day"]').first().textContent(), /^Today$/, "a day heading");
  await page.evaluate(() => { window.__spoken = []; if (window.speechSynthesis) window.speechSynthesis.speak = (u) => { window.__spoken.push(u.text); }; });
  await panel.locator('[data-hpd-smoke="fc-notif-read-aloud"]').click();
  await page.waitForFunction(() => (window.__spoken || []).some((t) => /new alerts?\./.test(t)), null, { timeout: 5000 });
  assert.ok(kinds.indexOf("urgent") < kinds.indexOf("bid") && kinds.indexOf("bid") < kinds.indexOf("request"), "newest first");
  assert.match(await rows.filter({ hasText: "EP27382" }).first().innerText(), /Documents request[\s\S]*Deoranie Gafur sent a request · EP27382/);
  assert.match(await panel.locator('[data-hpd-smoke="fc-notif-tab-request"]').innerText(), /Requests \d/);
  const rowsBefore = await rows.count();
  if (shots) await page.screenshot({ path: `${shots}/ring-4-list.png` });
  await rows.filter({ hasText: "EX99999" }).locator('[data-hpd-smoke="fc-notif-done"]').click(); // the invitation: handled
  assert.equal(await rows.count(), rowsBefore - 1);
  await panel.locator('[data-hpd-smoke="fc-notif-tab-done"]').click();
  assert.equal(await rows.count(), 1);
  await panel.locator('[data-hpd-smoke="fc-notif-tab-all"]').click();
  // EP27382 has two rows since 2 Dec (the 📋 request and the 📨 "Gafur asks" ring): open the request one.
  await rows.filter({ hasText: "EP27382" }).filter({ hasText: /Documents request/ }).first().locator(".fc-notif-main").click(); // -> the vendor tracking board
  await page.locator('[data-hpd-smoke="fc-board"]').waitFor();
  const n1 = Number(await page.locator('[data-hpd-smoke="fc-notif-count"]').innerText());
  assert.equal(n1, n0 - 2, "the invitation (handled) and the request (opened) are no longer new");
  await page.reload({ waitUntil: "load" });
  await page.locator('[data-hpd-smoke="fc-notif-open"]').waitFor();
  assert.equal(Number(await page.locator('[data-hpd-smoke="fc-notif-count"]').innerText()), n1, "kept after reopening");
  assert.deepEqual(errors, []);
  console.log("PASS ring: Gafur's email on EP27382 (📋 request tone, her name), a new 24-hour notice (⏱ notice), a new invitation EX99999 (🧾 new tone, tap opens the bids), a 24-hour notice under 6 h (⏰ urgent tone); the first look only remembers; each rings once; all 3 kept in 🔔 Notifications (newest first, by kind), tap -> the board + read, ✓ handled, kept after reopening");
  await context.close();
} finally {
  await browser.close();
}
