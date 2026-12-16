// 🚫 16 Dec plan: on a partial job, the empty "Why was the work only partially completed?" box fills itself with the
// worker's Can't do places and his reasons (a job note and his ⛔ chat line), with a note under it, and stays editable.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => (r.request().method() === "POST" ? r.fulfill({ json: { ok: true } }) : r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } })));
  await c.route("**/api/drive/worker-chat-boss", (r) => r.fulfill({ json: { messages: [{ from: "worker", text: "⛔ HPD job EQ15239 · Can't do #10 Roof door: Refused access." }] } }));
  const now = new Date().toISOString();
  await c.addInitScript(({ now }) => {
    if (sessionStorage.getItem("seeded")) return;
    localStorage.setItem("hpd-job-notes", JSON.stringify({ EQ15239: [{ text: "Fixed 2 doors. Not done: #9 Bulkhead door (Alarm on the door).", at: now }] }));
    localStorage.setItem("hpd-job-workflow-overrides-v2", JSON.stringify({ EQ15239: { FieldOutcome: "PARTIAL_WORK", ActualWorkCompletionDate: now, FieldVisitHistory: [{ recordedAt: now, outcome: "PARTIAL_WORK", note: "" }] } }));
    sessionStorage.setItem("seeded", "1");
  }, { now });
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/paperwork?job=EQ15239&media=all&outcome=partial_work_completed`, { waitUntil: "load", timeout: 180000 });
  const box = page.locator('[data-hpd-smoke="paperwork-partial-reason"]');
  await box.waitFor({ timeout: 60000 });
  await page.waitForFunction(() => (document.querySelector('[data-hpd-smoke="paperwork-partial-reason"]')?.value || "").length > 0, null, { timeout: 20000 });
  assert.equal(await box.inputValue(), "NOT DONE: #9 BULKHEAD DOOR (ALARM ON THE DOOR); #10 ROOF DOOR (REFUSED ACCESS).");
  await page.locator('[data-hpd-smoke="paperwork-partial-reason-auto"]').waitFor({ timeout: 5000 });
  await box.fill("ADDITIONAL WORK WAS NEEDED");
  await page.waitForTimeout(800);
  assert.equal(await box.inputValue(), "ADDITIONAL WORK WAS NEEDED", "the owner's own words stay");
  assert.equal(await page.locator('[data-hpd-smoke="paperwork-partial-reason-auto"]').count(), 0, "the note goes when he changes it");
  await box.fill("");
  await page.waitForTimeout(800);
  assert.equal(await box.inputValue(), "", "cleared on purpose: not filled again");
  assert.deepEqual(errors, []);
  console.log("PASS partial-work reason: the empty box fills with his Can't do places and reasons, and stays the owner's to change");
} finally {
  await browser.close();
}
