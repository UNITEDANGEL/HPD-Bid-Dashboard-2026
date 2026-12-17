// 👉 15 Dec (app request 20261215160245, "your worker's page, redesigned"): one big button on top of his page always says
// what to do now and does it: clock in → BEFORE photo of each place → start → finish → AFTER photo of each place → Job done.
// Each HPD place (room row) has its own 📷 camera button too.
import assert from "node:assert/strict";
import { chromium } from "playwright";
const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const b64 = (s) => Buffer.from(s, "utf8").toString("base64url");
const PASS = "1a2.ABCDEFGHIJKLMNOPQRSTUV";
const job = { id: "EQ15240", address: "1207 1 AVENUE, NEW YORK, 10065", apt: "4B", by: "11/20/2026", work: ["Replace kitchen faucet", "Repair bathroom ceiling"], photos: ["Before photos", "After photos"], where: "Inside the apartment (apt 4B)", full: "1) AT KITCHEN REPLACE THE FAUCET. 2) AT BATHROOM REPAIR THE CEILING." };
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let chat = [];
  await c.route(/\/api\/drive\/worker-chat$/, async (r) => {
    if (r.request().method() === "POST") { try { const b = r.request().postDataJSON(); if (b?.text) chat.push({ at: new Date().toISOString(), from: "worker", text: b.text }); } catch { /* not JSON */ } }
    return r.fulfill({ json: { ok: true, messages: chat, files: [] } });
  });
  await c.route(/\/api\/drive\/worker-(start|piece)/, (r) => r.request().url().endsWith("worker-start") ? r.fulfill({ json: { session: "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=abc" } }) : r.fulfill({ json: { done: true, id: "f1" } }));
  await c.route(/googleapis\.com\/upload/, (r) => r.fulfill({ json: { id: "f1" } }));
  await c.route(/hpd-status-worker/, (r) => r.fulfill({ json: { ok: true, overrides: {} } }));
  const jpg = (n) => ({ name: `${n}.jpg`, mimeType: "image/jpeg", buffer: Buffer.from("x") });
  const nextIs = (k) => page.waitForFunction((k) => document.querySelector('[data-hpd-smoke="worker-next"]')?.getAttribute("data-next") === k, k, { timeout: 15000 });
  const tapNext = () => page.locator('button[data-hpd-smoke="worker-next-go"]').click();
  const shootNext = async (n) => { const [fc] = await Promise.all([page.waitForEvent("filechooser"), tapNext()]); await fc.setFiles(jpg(n)); };

  await page.goto(`${baseUrl}/worker/#j=${b64(JSON.stringify(job))}&k=${PASS}`, { waitUntil: "load" });
  await page.reload({ waitUntil: "load" });
  await page.locator('[data-hpd-smoke="worker-job"]').waitFor({ timeout: 30000 });

  // ① 17 Dec: not there yet: the big button on top starts the visit, above Navigate.
  await nextIs("visit");
  const go = page.locator('button[data-hpd-smoke="worker-next-go"]');
  assert.match(await go.innerText(), /start the visit/i);
  const gb = await go.boundingBox(), nb = await page.locator('[data-hpd-smoke="worker-nav"]').boundingBox();
  assert.ok(gb && nb && gb.y < nb.y, "the next-step button sits above Navigate");
  assert.ok(gb.height >= 60, "big button");
  assert.match(await page.locator('[data-hpd-smoke="worker-next-step"]').innerText(), /Step 1 of 6/);

  // ② Visit started: what did you find? → I got in: start the work → BEFORE photo of the first place, labeled with it.
  chat = [{ at: new Date(Date.now() - 60000).toISOString(), from: "worker", text: "🟢 Clocked in · 20 m", clock: { kind: "in", dist: 20 } }];
  await page.reload({ waitUntil: "load" });
  await nextIs("found");
  await page.locator('[data-hpd-smoke="worker-start"]').click();
  await nextIs("before");
  const rows = await page.locator('[data-hpd-smoke="worker-room-row"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-room")));
  assert.ok(rows.length >= 2, `two HPD places (${rows.join(", ")})`);
  assert.equal(await page.locator('[data-hpd-smoke="worker-room-cam"][data-side="before"]').count(), rows.length, "a 📷 Before button on every place");
  assert.match(await go.innerText(), new RegExp(`BEFORE photo · ${rows[0]}`, "i"));
  await shootNext("b1");
  await page.waitForFunction((r) => [...document.querySelectorAll('[data-hpd-smoke="worker-item"]')].some((x) => x.textContent.includes(r)), rows[0], { timeout: 10000 });
  // ③ The second place's own camera button.
  await page.locator(`[data-hpd-smoke="worker-room-cam"][data-room="${rows[1]}"] input`).setInputFiles(jpg("b2"));
  await page.waitForFunction(() => document.querySelectorAll('[data-hpd-smoke="worker-room-cam"][data-side="before"]').length === 0, null, { timeout: 10000 });
  // ④ Finished → AFTER of each place → Job done.
  await nextIs("finish");
  await tapNext();
  await nextIs("after");
  assert.match(await go.innerText(), /AFTER photo/);
  assert.equal(await page.locator('[data-hpd-smoke="worker-room-cam"][data-side="after"]').count(), rows.length, "a 📷 After button on every place");
  await shootNext("a1");
  await page.locator(`[data-hpd-smoke="worker-room-cam"][data-room="${rows[1]}"] input`).setInputFiles(jpg("a2"));
  await nextIs("jobdone");
  // Spanish too.
  await page.locator('[data-hpd-smoke="worker-lang"]').click();
  await page.waitForFunction(() => /Trabajo hecho/.test(document.querySelector('[data-hpd-smoke="worker-next"]')?.textContent || "") && /Paso 6 de 6/.test(document.querySelector('[data-hpd-smoke="worker-next"]')?.textContent || ""), null, { timeout: 5000 });
  await page.locator('[data-hpd-smoke="worker-lang"]').click();
  await tapNext();
  await nextIs("done");
  assert.ok(chat.some((m) => /is done/.test(m.text)), "Job done reached the boss");
  assert.deepEqual(errors, []);
  console.log(`PASS worker next-step button: visit → found → started → before (${rows.join(", ")}) → finish → after → job done → done; a 📷 per place; Spanish`);
} finally { await browser.close(); }
