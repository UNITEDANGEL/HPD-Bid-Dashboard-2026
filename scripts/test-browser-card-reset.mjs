// 🔄 22 Dec (owner: "I need option to reset job card at bottom if needed that way if we make mistake we can go back and
// correct it"): both cards: one tap only asks, the second resets; the owner can undo.
import assert from "node:assert/strict";
import { chromium } from "playwright";
const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const S = (k) => `[data-hpd-smoke="${k}"]`;
const at = new Date(Date.now() - 600000).toISOString();
try {
  const errors = [], chat = [];
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", locale: "en-US", timezoneId: "America/New_York" });
  const overrides = { "TEST-0001": { OMO: "TEST-0001", FieldOutcome: "REFUSED_ACCESS", WorkflowStatus: "REFUSED_ACCESS", StatusOverride: "Refused Access", status: "Refused Access", RefusalDate: at, FieldArrivedAt: at, FieldVisitHistory: [{ recordedAt: at, outcome: "REFUSED_ACCESS", note: "" }] } };
  await c.route(/\/api\//, (r) => r.fulfill({ json: {} }));
  await c.route(/\/api\/drive\/worker-chat$/, (r) => { const b = r.request().postDataJSON?.() || {}; if (b.text || b.clock) chat.push({ at: new Date().toISOString(), from: "worker", text: b.text || "", ...(b.clock ? { clock: b.clock } : {}) }); return r.fulfill({ json: { messages: chat, files: [] } }); });
  await c.route(/hpd-status-worker/, (r) => r.fulfill({ json: { ok: true, overrides, accepted: [] } }));
  const saved = (p) => p.evaluate(() => JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}")["TEST-0001"] || {});
  const owner = async () => {
    const p = await c.newPage(); p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(`${baseUrl}/map/?view=all&map=1&job=TEST-0001`, { waitUntil: "load" });
    const b = p.locator(S("jc-reset")); await b.waitFor({ timeout: 60000 }); await b.scrollIntoViewIfNeeded();
    await b.click(); assert.match(await b.innerText(), /Tap again/, "one tap only asks");
    assert.notEqual((await saved(p)).FieldOutcome, "", "one tap changes nothing");
    await b.click(); await p.locator(S("jc-reset-undo")).waitFor();
    const s = await saved(p); assert.equal(s.FieldOutcome, ""); assert.equal(s.FieldArrivedAt, ""); assert.equal(s.FieldVisitHistory.length, 2);
    await p.locator(S("jc-reset-undo")).click(); await p.locator(S("jc-reset-undo")).waitFor({ state: "detached" });
    const u = await saved(p); assert.equal(u.FieldOutcome, "REFUSED_ACCESS"); assert.equal(u.FieldArrivedAt, at);
  };
  const worker = async () => {
    const p = await c.newPage(); p.on("pageerror", (e) => errors.push(e.message));
    const url = `${baseUrl}/worker/#o=TEST-0001&k=t1.AAAAAAAAAAAAAAAAAAAAAA&t=Sample&p=2125550100`;
    await p.goto(url, { waitUntil: "load" });
    await p.locator(S("worker-next-go")).click({ timeout: 30000 });
    await p.locator(S("worker-gate-row")).locator("button").first().click();
    await p.locator(S("worker-noaccess")).waitFor();
    const b = p.locator(S("worker-reset")); await b.click(); assert.ok(await p.locator(S("worker-noaccess")).isVisible(), "one tap only asks");
    await b.click(); await p.locator(S("worker-noaccess")).waitFor({ state: "detached" });
    assert.equal(chat.filter((m) => /^🔄 HPD job TEST-0001 · Card reset/.test(m.text)).length, 1, "the boss is told once");
    await p.locator(S("worker-gate")).waitFor(); // back to "what did you find?"
    await p.goto("about:blank"); await p.goto(url, { waitUntil: "load" });
    await p.locator(S("worker-reset")).waitFor({ timeout: 30000 });
    assert.equal(await p.locator(S("worker-noaccess")).count(), 0, "still reset after reopening");
    await p.locator(S("worker-start")).click(); await p.locator(S("worker-finish")).waitFor();
  };
  await Promise.all([owner(), worker()]);
  assert.deepEqual(errors, []);
  console.log("PASS card reset: tap twice on both cards, back to step 1, kept after reopening, the owner can undo");
} finally { await browser.close(); }
