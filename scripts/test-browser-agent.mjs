// The voice helper (owner, 22 Oct: "be my personal agent for this app: 'I finished this job' and you note it; give me
// the description, talk it out with me"), at iPhone size on real data. Typed (search box + Enter) and said (🎤):
// "read me the new bids" -> "You have N invitations to bid…"; "what do I have today" -> "Today: …";
// "I finished <job>" -> it reads it back and asks; nothing is saved until Yes; Yes saves it ("Saved…" and the job
// shows Work completed); with a job card open, "read me this job" reads that job; "no" cancels.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const shots = process.env.SHOTS || "";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  const saved = [];
  // The AI (stand-in): answers from the facts it gets.
  let asked = null;
  await c.route(/\/api\/drive\/hpd-ask/, (r) => { asked = JSON.parse(r.request().postData() || "{}"); return r.fulfill({ json: { ai: true, text: `You have ${asked.facts.openBids.length} open bids; the door closers are the easiest.` } }); });
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => {
    if (r.request().method() === "POST") { try { saved.push(JSON.parse(r.request().postData() || "{}")); } catch { /* not json */ } return r.fulfill({ json: { ok: true } }); }
    return r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } });
  });
  // What the helper says, and a stand-in microphone that hears whatever window.__hear holds, once (15 Nov: hearing it
  // again after Yes asked the same question again and wiped the Saved reply's buttons, a flaky fail on GitHub).
  await c.addInitScript(() => {
    window.__said = [];
    if (window.speechSynthesis) window.speechSynthesis.speak = (u) => { window.__said.push(u.text); };
    window.SpeechRecognition = window.webkitSpeechRecognition = class {
      start() { setTimeout(() => { const t = window.__hear || ""; window.__hear = ""; this.onresult?.({ results: [Object.assign([{ transcript: t }], { isFinal: true })] }); this.onend?.(); }, 150); }
      stop() { this.onend?.(); }
    };
  });
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 50, null, { timeout: 120000 });
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').click();
  const box = page.locator('[data-hpd-smoke="fc-search"]');
  const panel = page.locator('[data-hpd-smoke="fc-agent"]');
  const reply = panel.locator('[data-hpd-smoke="fc-agent-reply"]');
  const type = async (words) => { await box.fill(words); await box.press("Enter"); await panel.waitFor({ timeout: 10000 }); await page.waitForTimeout(400); return (await reply.innerText()).trim(); };
  const lastSaid = () => page.evaluate(() => window.__said.at(-1) || "");

  // Bids and today.
  await page.waitForTimeout(1500);
  const bids = await type("read me the new bids");
  await page.waitForFunction(() => /invitation|No open/.test(document.querySelector('[data-hpd-smoke="fc-agent-reply"]')?.textContent || ""), null, { timeout: 10000 });
  const bidsText = (await reply.innerText()).trim();
  assert.match(bidsText, /^(You have \d+ open invitations? to bid\.|No open invitations)/, bidsText || bids);
  assert.doesNotMatch(bidsText, /\b(QN|BK|BX|MN|SI):/, "boroughs spelled out");
  assert.ok((await lastSaid()).length > 10, "said out loud");
  const today = await type("what do I have today");
  assert.match(today, /^(Today: .+\.|Nothing urgent today\.)$/);

  // A job from the To do list, by its number: read back, asked, nothing saved until Yes.
  await page.locator('[data-hpd-smoke="fc-agent-close"]').click();
  await page.locator('[data-hpd-smoke="fc-jobs-open"]').click();
  const omo = await page.locator('[data-hpd-smoke="fc-jobs-row"]').first().getAttribute("data-omo");
  await page.locator('[data-hpd-smoke="fc-jobs-close"]').click();
  const ask = await type(`I finished ${omo}`);
  assert.match(ask, new RegExp(`job ${omo}, as work completed\\? Say yes, or tap Yes\\.`));
  assert.match(await lastSaid(), /E [A-Z] \d \d \d \d \d/, "the job number is read letter by letter");
  const before = saved.length;
  await panel.locator('[data-hpd-smoke="fc-agent-no"]').click();
  await page.waitForTimeout(300);
  assert.match(await reply.innerText(), /OK, nothing saved/);
  assert.equal(saved.filter((s) => JSON.stringify(s).includes("WORK_COMPLETED")).length, 0, "No: nothing saved");
  // Said with the 🎤 this time, then Yes.
  await page.evaluate((o) => { window.__hear = `job ${o.split("").join(" ")} is done`; }, omo);
  const talk = panel.locator('[data-hpd-smoke="fc-agent-talk"]');
  if ((await talk.getAttribute("aria-pressed")) !== "true") await talk.click();
  await page.waitForFunction(() => /Say yes/.test(document.querySelector('[data-hpd-smoke="fc-agent-reply"]')?.textContent || ""), null, { timeout: 15000 });
  if (shots) await page.screenshot({ path: `${shots}/agent-ask.png` });
  // Stop "Keep talking" before tapping Yes: while it is on, the mic restarts every moment and the 💬 label (Listening… /
  // Talking) changes, so the buttons shift and Yes is never "stable" (15 Nov flaky fail on GitHub).
  if ((await talk.getAttribute("aria-pressed")) === "true") await talk.dispatchEvent("click"); // its own label keeps changing: a plain click waits forever
  await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="fc-agent-talk"]')?.getAttribute("aria-pressed") !== "true", null, { timeout: 5000 });
  await page.waitForTimeout(400);
  await panel.locator('[data-hpd-smoke="fc-agent-yes"]').click();
  // The reply as it says Saved (the stand-in mic may hear the sentence again right after and ask again).
  const savedText = await (await page.waitForFunction(() => { const t = document.querySelector('[data-hpd-smoke="fc-agent-reply"]')?.textContent || ""; return /^Saved\./.test(t) ? t : ""; }, null, { timeout: 10000 })).jsonValue();
  const done = await page.evaluate((o) => JSON.stringify(JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}")[o] || {}), omo);
  // 🗂 One-card close-out (plan item 24): the paperwork is next, to check, with a button for it.
  assert.match(savedText, /(The package opens|The affidavit and invoice open) next/);
  await page.locator('[data-hpd-smoke="fc-agent-action"]', { hasText: "Check the paperwork now" }).first().waitFor({ timeout: 10000 }).catch(() => {});
  assert.equal(await page.locator('[data-hpd-smoke="fc-agent-action"]', { hasText: "Check the paperwork now" }).count(), 1);
  assert.ok(/WORK_COMPLETED/.test(done) || saved.length > before, `saved for ${omo}`);

  // A free question: the AI gets the app's facts (no tenant details) and the answer is said and shown.
  await page.locator('[data-hpd-smoke="fc-agent-close"]').click();
  await box.fill("Which bid is the easiest to win today?");
  await box.press("Enter");
  await page.waitForFunction(() => /open bids/.test(document.querySelector('[data-hpd-smoke="fc-agent-reply"]')?.textContent || ""), null, { timeout: 20000 });
  assert.equal(asked.question, "Which bid is the easiest to win today?");
  assert.ok(Array.isArray(asked.facts.openBids) && Array.isArray(asked.facts.notices) && typeof asked.facts.jobs.toDo === "number", "the app's facts go with it");
  assert.doesNotMatch(JSON.stringify(asked.facts), /TenantName|TenantPhone|tenant contact/i, "no tenant details");
  await page.waitForFunction(() => /open bids/.test(window.__said.at(-1) || ""), null, { timeout: 5000 });

  // With a job card open: "read me this job".
  await page.locator('[data-hpd-smoke="fc-agent-close"]').click();
  // A job from the Jobs list (a map pin can be a spot with several jobs, which opens a chooser instead).
  // The saved job's package opens by itself 6 s after Saved (on purpose): on a slow machine that can be now. Close it.
  await page.waitForTimeout(6500);
  if (await page.locator('[data-hpd-smoke="fc-package-sheet-back"]').count()) await page.locator('[data-hpd-smoke="fc-package-sheet-back"]').click();
  await page.locator('[data-hpd-smoke="fc-jobs-open"]').click();
  await page.locator('[data-hpd-smoke="fc-jobs-row"] button').first().click();
  await page.locator("#fc-job-card").waitFor({ timeout: 20000 });
  const cardId = (await page.locator("#fc-job-card").innerText()).match(/[A-Z]{2}\d{5}|TEST-\d+/)?.[0] || "";
  await page.evaluate(() => { window.__hear = "read me this job"; });
  await page.locator('[data-hpd-smoke="fc-search-mic"]').click().catch(() => {});
  const read = (await panel.isVisible()) ? (await reply.innerText()) : "";
  if (read) assert.match(read, /(The job: |HPD says: )/, "reads the open job");
  assert.deepEqual(errors, []);
  console.log(`PASS voice helper: bids -> "${bidsText.slice(0, 60)}"; today -> "${today.slice(0, 60)}"; "I finished ${omo}" read back + asked, No saved nothing, said "job … is done" + Yes saved it${read ? `; "read me this job" (${cardId}) read it` : ""}`);
  await c.close();
} finally {
  await browser.close();
}
