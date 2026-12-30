// 1️⃣ The timer board, one notice at a time (owner, 30 Dec: "everything has to be scrolling down, I don't like that ... one at
// a time ... every time it's done it should light up green and get archived ... when I click Notices it should automatically
// check my email"). At iPhone size: tapping Notices checks the email with no button; ⏱ shows one notice that fits the screen;
// Resolved, a sent reply and an answer found in the email light up green and go to 📦 Archive; Undo brings it back.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const NOW = Date.parse("2026-11-25T20:00:00Z"); // a fixed Wednesday 3 PM (deadlines skip weekends)
const ago = (h) => new Date(NOW - h * 3600000).toISOString();
const shot = async (page, n) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/one-${n}.png` }); };
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await c.clock.install({ time: NOW });
  const OMOS = ["ER02330", "EQ15239", "ER00436", "EQ31983"];
  const thread = (omo, h, hrs) => ({ id: `t-${omo}`, subject: `OMO#${omo} ${hrs} HR POOR PERFORMANCE NOTICE`, omos: [omo], kind: "past due", people: ["Test Tracker"], count: 1, lastAt: ago(h), waiting: true,
    messages: [{ at: ago(h), from: "Test Tracker <test.tracker@hpd.nyc.gov>", hpd: true, mine: false, subject: `OMO#${omo} ${hrs} HR POOR PERFORMANCE NOTICE`, text: `OMO#${omo}- ${hrs} HR POOR PERFORMANCE NOTICE\n\nTest Tracker\ntest.tracker@hpd.nyc.gov`, files: [] }] });
  await routePrivate(c, { conversations: (d) => ({ ...d, threads: [thread(OMOS[0], 200, 24), thread(OMOS[1], 150, 24), thread(OMOS[2], 120, 24), thread(OMOS[3], 3, 72)] }) });
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  let scans = 0, answered = "", signedOut = false; const sent = [];
  await c.route("**/api/drive/hpd-scan", (r) => { scans++; return signedOut ? r.fulfill({ status: 401, json: { error: "sign in" } }) : r.fulfill({ json: { checkedAt: new Date(NOW).toISOString(), days: 7, received: [], sent: answered ? [{ id: "m1", threadId: `t-${answered}`, at: ago(0.1), subject: `RE: OMO#${answered}`, omos: [answered], files: 1 }] : [] } }); });
  await c.route("**/api/drive/hpd-draft", (r) => r.fulfill({ json: { ai: true, text: "Hello,\n\nWe go back on Friday.\n\nThank you" } }));
  await c.route("**/api/drive/hpd-reply", (r) => { sent.push(r.request().postDataJSON()); return r.fulfill({ json: { sent: true, to: "test.tracker@hpd.nyc.gov" } }); });
  await c.addInitScript(() => localStorage.setItem("hpd-board-view", "one"));
  const page = await c.newPage(); page.setDefaultTimeout(30000);
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  const s = (k) => page.locator(`[data-hpd-smoke="${k}"]`);
  const n = async (k) => Number(await s(k).locator("b").innerText());
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
  const clear = async () => { for (const k of ["fc-newupdate-ok", "fc-critical-snooze", "fc-hpd-ping-ok"]) while (await s(k).first().isVisible().catch(() => false)) await s(k).first().click().catch(() => {}); };
  await clear();

  // 1) Notices checks the email by itself.
  await page.clock.fastForward(70000); // a minute after the check the app makes when it opens
  const before = scans;
  await s("fc-notices-open").click();
  await page.waitForFunction(() => true); await page.waitForTimeout(800);
  assert.ok(scans > before, `tapping Notices checks the email (${before} -> ${scans})`);

  // 2) ⏱ One notice that fits the screen.
  await clear(); await s("fc-notice-board-open").click();
  await s("fc-one-card").waitFor();
  assert.equal(await s("fc-board-row").count(), 0, "no long list");
  assert.equal(await n("fc-one-tab-todo"), 4, "four to answer");
  assert.equal(await s("fc-notices-badge").innerText(), "4", "the same number as on the Notices button");
  assert.match(await s("fc-one-clock").innerText(), /5d \d+h left/, "still on time comes first, with the time left on top");
  assert.match(await s("fc-one-mail").innerText(), /Email checked \d+:\d\d/, "says when the email was checked");
  await shot(page, "0-first");
  const fit = await page.evaluate(() => { const card = document.querySelector('[data-hpd-smoke="fc-one-card"]'), dock = document.querySelector('[data-hpd-smoke="fc-notices-open"]').getBoundingClientRect(), pager = document.querySelector(".fc-one-pager").getBoundingClientRect(); return { over: card.scrollHeight - card.clientHeight, pager: Math.round(pager.bottom), dock: Math.round(dock.top), wide: document.documentElement.scrollWidth - innerWidth, small: [...document.querySelectorAll(".fc-one button, .fc-one a")].filter((e) => { const r = e.getBoundingClientRect(); return r.height && r.height < 40; }).map((e) => e.innerText.slice(0, 20)) }; });
  assert.ok(fit.over <= 1, `the notice fits with no scrolling (${fit.over} px over)`);
  assert.ok(fit.pager <= fit.dock && fit.wide <= 0, `buttons above the dock: ${JSON.stringify(fit)}`);
  await shot(page, "1-card");
  const first = await s("fc-one-card").getAttribute("data-omo");
  await s("fc-one-next").click(); assert.equal(await s("fc-one-count").innerText(), "2 of 4");
  assert.notEqual(await s("fc-one-card").getAttribute("data-omo"), first, "Next shows another notice"); assert.match(await s("fc-one-clock").innerText(), /\d+d \d+h LATE/, "how late is on top");
  await s("fc-one-prev").click(); assert.equal(await s("fc-one-card").getAttribute("data-omo"), first, "back to the first");

  // 3) Resolved: two taps, green, archived; Undo brings it back.
  await s("fc-one-handled").click(); assert.equal(await s("fc-one-green").count(), 0, "one tap does nothing yet");
  await s("fc-one-handled").click(); await s("fc-one-green").waitFor();
  assert.ok((await s("fc-one-green").innerText()).includes(first), "green says which one"); await page.waitForTimeout(500); await shot(page, "2-green");
  assert.deepEqual([await n("fc-one-tab-todo"), await n("fc-one-tab-archive")], [3, 1], "off the list, in the archive");
  await s("fc-one-undo").click(); await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="fc-one-tab-todo"] b').textContent === "4");
  assert.equal(await n("fc-one-tab-archive"), 0, "undo: back on the list");

  // 4) A reply: two taps to send, green, archived, the next notice comes up.
  const omo = await s("fc-one-card").getAttribute("data-omo");
  await s((await s("fc-one-reply").count()) ? "fc-one-reply" : "fc-board-do-go").click(); await s("fc-board-reply-box").waitFor(); await page.waitForTimeout(500); await shot(page, "3-reply");
  assert.ok(await page.evaluate(() => { const b = document.querySelector('[data-hpd-smoke="fc-board-reply-send"]').getBoundingClientRect(), p = document.querySelector(".fc-one-pager").getBoundingClientRect(); return b.bottom <= p.top && b.top > 0; }), "Send is in view without scrolling");
  await s("fc-board-reply-send").click(); assert.equal(sent.length, 0, "the first tap sends nothing");
  await s("fc-board-reply-send").click(); await s("fc-one-green").waitFor(); assert.equal(sent.length, 1, "sent once");
  assert.ok((await s("fc-one-green").innerText()).includes(omo));
  await page.clock.runFor(3500); await s("fc-one-card").waitFor();
  assert.notEqual(await s("fc-one-card").getAttribute("data-omo"), omo, "the next one is up");
  assert.deepEqual([await n("fc-one-tab-todo"), await n("fc-one-tab-archive")], [3, 1]);
  assert.equal(await s("fc-board-reply-box").count(), 0, "no email opened by itself");

  // 5) You answered from your own email: found by the check, green, archived.
  await page.clock.runFor(5000);
  answered = await s("fc-one-card").getAttribute("data-omo");
  await s("fc-one-mail").click(); await s("fc-one-green").waitFor();
  assert.ok((await s("fc-one-green").innerText()).includes(answered), "found in your email");
  assert.equal(await n("fc-one-tab-todo"), 2);
  await page.clock.runFor(3500);

  // 6) The archive, all details, and ⚡ Do many.
  await s("fc-one-tab-archive").click(); assert.equal(await s("fc-one-arch-row").count(), 2); await shot(page, "4-archive");
  await s("fc-one-arch-row").first().click(); await s("fc-board-row").waitFor(); await s("fc-one-back").click();
  await s("fc-one-tab-todo").click(); await s("fc-one-details").click(); await s("fc-board-id").waitFor(); await s("fc-one-back").click();
  await s("fc-one-many").click(); await s("fc-batch-open").waitFor(); assert.equal(await s("fc-board-row").count(), 0, "no long list by itself"); await shot(page, "5-many");
  await s("fc-tools-list").click(); assert.equal(await s("fc-board-row").count(), 2, "the full list is still there");
  await s("fc-one-return").click(); await s("fc-one-card").waitFor();

  // 🗺 Map: the whole map, no half card.
  await s("fc-board-map").click(); assert.equal(await s("fc-board").count(), 0, "Map closes the board"); await s("fc-notices-open").click(); await page.waitForTimeout(500);
  if (!(await s("fc-notice-board-open").isVisible())) await s("fc-notices-open").click();
  await s("fc-notice-board-open").click(); await s("fc-one-card").waitFor();

  // 7) Not signed in on this phone: it says so, with the button.
  signedOut = true; await s("fc-one-mail").click(); await page.locator('[data-hpd-smoke="fc-one-sign"] button').waitFor(); await shot(page, "6-signin");

  // 8) Open again later: nothing lights up twice.
  await s("fc-board-close").click(); await clear(); await s("fc-notices-open").click(); await page.waitForTimeout(600); if (await s("fc-notice-board-open").isVisible()) await s("fc-notice-board-open").click(); else { await s("fc-notices-open").click(); await s("fc-notice-board-open").click(); }
  await s("fc-one-card").waitFor(); await page.clock.runFor(6000); assert.equal(await s("fc-one-green").count(), 0, "no second green for the same answer");
  assert.deepEqual(errors, []);
  console.log("PASS one notice at a time: Notices checks the email by itself; one card fits the screen with how late; Resolved (undo), a sent reply and an answer found in the email light up green and go to the archive; next one comes up; details, Do many, full list, sign-in line");
} finally { await browser.close(); }
