// 📷 Photo count chip on the job card (plan, 14 Nov): "N photos/videos still needed" counts down as photos are saved.
// 📋 Photo checklist per job (idea list): TEST-0001 on an iPhone starts with all four ⬜ (before photos, before video,
// after photos, after video); a before photo ticks "Before photos" and the line says what's still to take.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";
import { loadLib } from "./daily-report.mjs";

const { photoChecklist, checklistLine } = await loadLib("photo-checklist");
const { photosStillNeeded } = await loadLib("photo-checklist");
assert.deepEqual(photosStillNeeded(null), { left: 0, line: "" }); // 3 Dec: nothing on a job with no pictures yet
assert.equal(photosStillNeeded({ before: 4, beforeVideos: 1, after: 0 }).line, "📷 4 before, 0 after · still to take: after pictures");
assert.equal(photosStillNeeded({ before: 7, beforeVideos: 1, after: 2, afterVideos: 0 }).line, "📷 7 before, 2 after ✓"); // as many as you like
assert.ok(!/still needed|of 3/.test(photosStillNeeded({ before: 1, after: 1 }).line));
const { bidsBriefLine } = await loadLib("photo-checklist");
assert.equal(bidsBriefLine({}), "");
assert.equal(bidsBriefLine({ unsentToday: 3, tomorrow: 2, firstTime: "11:00 AM" }), "3 bids due today, the closest closes at 11:00 AM and 2 due tomorrow");
assert.equal(bidsBriefLine({ unsentToday: 1, firstTime: "9:00 AM" }), "1 bid due today, closing at 9:00 AM");
assert.equal(bidsBriefLine({ tomorrow: 1 }), "1 due tomorrow");
const none = photoChecklist(null);
assert.deepEqual(none.map((i) => i.done), [false, false, false, false]);
const some = photoChecklist({ before: 4, beforeVideos: 1, after: 2, afterVideos: 0 });
assert.deepEqual(some.map((i) => [i.done, i.note]), [[true, "3 ✓"], [true, "1 ✓"], [true, "2 ✓"], [false, "none yet"]]);
assert.equal(checklistLine(some), "Still to take: after video");
assert.equal(checklistLine(photoChecklist({ before: 2, beforeVideos: 1, after: 2, afterVideos: 1 })), "All photos and videos HPD needs are saved ✓");

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  await c.addInitScript(() => { try { localStorage.setItem("hpd-safety-TEST-0001", "x"); } catch {} if (window.speechSynthesis) window.speechSynthesis.speak = (u) => { setTimeout(() => u.onend?.(), 30); }; });
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?omo=TEST-0001&view=all`, { waitUntil: "load", timeout: 180000 });
  await page.locator("#fc-job-card").waitFor({ timeout: 60000 });
  const list = page.locator('[data-hpd-smoke="jc-photo-list"]');
  await list.waitFor({ timeout: 20000 });
  const chip = page.locator('[data-hpd-smoke="jc-photo-count"]');
  assert.equal(await chip.count(), 0, "no photo line before any picture (3 Dec)");
  assert.equal(await list.locator("li.is-done").count(), 0);
  // 📸 Photos in one place (plan 2026-12-04-a): one box, one big Take button for the first thing still needed; no count line at the top.
  const take = list.locator('[data-hpd-smoke="jc-photo-take"]');
  assert.equal(await take.textContent(), "📷 Take before photo");
  assert.equal(await list.locator(".jc-stage").count(), 2, "Before / After thumbnails are inside the photo box");
  assert.equal(await page.locator('[data-hpd-smoke="jc-status-line"]').filter({ hasText: /\d+ before, \d+ after/ }).count(), 0, "the status line no longer repeats the counts");
  assert.match(await list.locator("b").first().textContent(), /^📸 Still to take: before photos, before video, after photos, after video$/);
  await page.locator('input.fc-hidden-file[accept="image/*"][capture]').first().setInputFiles({ name: "p.png", mimeType: "image/png", buffer: png });
  const keep = page.locator('[data-hpd-smoke="jc-retake-keep"]'); await keep.waitFor({ timeout: 20000 }); await keep.click();
  await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="jc-photo-list-before-photos"]')?.classList.contains("is-done"), null, { timeout: 20000 });
  assert.match(await page.locator('[data-hpd-smoke="jc-photo-list-before-photos"]').textContent(), /✅Before photos1 ✓/);
  assert.match(await list.locator("b").first().textContent(), /^📸 Still to take: before video, after photos, after video$/);
  assert.match(await chip.textContent(), /^📷 1 before, 0 after$/);
  assert.equal(await take.textContent(), "🎥 Take before video");
  assert.equal(await take.getAttribute("data-kind"), "before");
  assert.deepEqual(errors, []);
  console.log("PASS photo checklist: four items ⬜; no photo line until a picture; a before photo ticks Before photos and shows 1 before, 0 after; one Take button for what is next");
} finally {
  await browser.close();
}
