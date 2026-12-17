// 📸 16 Dec (owner: "this timeline needs to look really, really nice. I need to see the images ... use the test 1 ... create
// your fake images ... everything fake, then apply that to the app"): on the test job, a made-up worker visit (on my way,
// clock in, before photos, a message both ways, after photos, job done, clock out) with drawn door photos. The timeline
// shows each moment once (no "Starting the work" + "Started the work"), the photos in their line (3 before, 3 after,
// worker's), a summary row (3 before · 3 after · on site · messages), and a tap on a photo opens it.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const JOB = "TEST-0001";
const ago = (h, m = 0) => new Date(Date.now() - (h * 60 + m) * 60000).toISOString();
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  // Fake photos: a brick wall and a door, drawn (before: crooked brown door; after: straight blue door).
  const draw = await browser.newPage();
  const imgs = await draw.evaluate(() => {
    const one = (after, label, seed) => {
      const c = document.createElement("canvas"); c.width = c.height = 480; const g = c.getContext("2d");
      for (let y = 0; y < 480; y += 24) for (let x = -(y / 24 % 2) * 24; x < 480; x += 48) { g.fillStyle = `rgb(${150 + ((x * 7 + y * 3 + seed) % 25)},70,55)`; g.fillRect(x, y, 46, 22); }
      g.fillStyle = "#3c3c40"; g.fillRect(140, 84, 200, 396);
      g.fillStyle = after ? "#1e4878" : "#5f4632";
      if (after) g.fillRect(150, 96, 180, 384); else { g.beginPath(); g.moveTo(150 + seed, 105); g.lineTo(336, 96); g.lineTo(336, 480); g.lineTo(150 + seed, 468); g.fill(); }
      g.fillStyle = "#0f172a"; g.fillRect(0, 0, 480, 44); g.fillStyle = "#fff"; g.font = "bold 24px sans-serif"; g.fillText(label, 12, 30);
      return c.toDataURL("image/jpeg", 0.8).split(",")[1];
    };
    return { before: [one(false, "BEFORE · Door gap", 12), one(false, "BEFORE · Hinge", 20), one(false, "BEFORE · Latch", 6)], after: [one(true, "AFTER · Door aligned", 0), one(true, "AFTER · Closer set", 0), one(true, "AFTER · Latching", 0)] };
  });
  await draw.close();
  const files = [
    ...[0, 1, 2].map((n) => ({ id: `fb000000000${n}`, name: `${JOB} BEFORE photo ${n + 1}.jpg`, mimeType: "image/jpeg", side: "before", taken: ago(3, 50 - n * 3), where: "Entrance door", b64: imgs.before[n] })),
    ...[0, 1, 2].map((n) => ({ id: `fa000000000${n}`, name: `${JOB} AFTER photo ${n + 1}.jpg`, mimeType: "image/jpeg", side: "after", taken: ago(1, 20 - n * 3), where: "Entrance door", b64: imgs.after[n] })),
  ];
  const chat = [
    { at: ago(5, 10), from: "boss", text: "Please do the entrance door today" },
    { at: ago(4, 40), from: "worker", text: "🚗 On my way", onway: true },
    { at: ago(4, 5), from: "worker", text: "", clock: { kind: "in", dist: 25 } },
    { at: ago(3, 35), from: "worker", text: "Starting the work" },
    { at: ago(2, 30), from: "worker", text: "Door was dragging on the frame, top hinge loose. Fixing it now" },
    { at: ago(2, 20), from: "boss", text: "Good. Make sure it closes and latches by itself" },
    { at: ago(1, 5), from: "worker", text: `HPD job ${JOB} is done.`, done: true },
    { at: ago(1, 0), from: "worker", text: "", clock: { kind: "out", dist: 30 } },
  ];
  const c = await browser.newContext({ viewport: { width: 400, height: 860 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await c.addInitScript(() => { try { localStorage.setItem("hpd-card-lean", "1"); } catch { /* */ } });
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  await c.route(/\/api\/drive\/worker-chat-boss$/, (r) => r.fulfill({ json: { messages: chat } }));
  await c.route(/\/api\/drive\/worker-(list|file|done|ticket)$/, async (r) => {
    const a = r.request().url().split("/").pop();
    const body = JSON.parse(r.request().postData() || "{}");
    if (a === "worker-list") return r.fulfill({ json: { files: files.map(({ b64, ...f }) => ({ ...f, done: false })) } });
    if (a === "worker-file") return r.fulfill({ body: Buffer.from(files.find((f) => f.id === body.fileId).b64, "base64"), contentType: "image/jpeg" });
    return r.fulfill({ json: { ok: true, pass: "x" } });
  });
  const page = await c.newPage();
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1&job=${JOB}`, { waitUntil: "load", timeout: 180000 });
  await page.locator("#fc-job-card").waitFor({ state: "visible", timeout: 120000 });
  // The worker's 6 photos come onto the job (the summary counts them), then "The whole job" opens every line.
  await page.waitForFunction(() => /3 before[\s\S]*3 after/.test(document.querySelector('[data-hpd-smoke="jc-tl-sum"]')?.textContent || ""), null, { timeout: 90000 });
  await page.locator('[data-hpd-smoke="jc-flow-more"]').click();
  await page.waitForFunction(() => document.querySelectorAll('[data-hpd-smoke="jc-tl-photo"] img').length >= 6, null, { timeout: 20000 });
  const lines = await page.evaluate(() => [...document.querySelectorAll('[data-hpd-smoke="jc-flow-line"]')].map((l) => ({ who: l.getAttribute("data-who"), text: l.querySelector(".jc-tl-text")?.textContent || "", photos: l.querySelectorAll('[data-hpd-smoke="jc-tl-photo"] img').length })));
  const texts = lines.map((l) => l.text);
  const photoLines = lines.filter((l) => l.photos);
  assert.deepEqual(photoLines.map((l) => [l.text, l.photos, l.who]), [["3 after photos", 3, "worker"], ["3 before photos", 3, "worker"]], JSON.stringify(lines));
  assert.equal(texts.filter((x) => /start/i.test(x)).length, 1, `"started" once: ${texts.join(" | ")}`);
  assert.equal(texts.filter((x) => /done/i.test(x)).length, 1, `"done" once: ${texts.join(" | ")}`);
  assert.equal(texts.filter((x) => /On my way/i.test(x)).length, 1, `"on my way" once: ${texts.join(" | ")}`);
  assert.ok(texts.includes("To worker: Good. Make sure it closes and latches by itself"));
  assert.ok(texts.indexOf("Clocked out") < texts.indexOf("3 after photos") && texts.indexOf("3 after photos") < texts.indexOf("3 before photos"), "newest first");
  assert.equal(await page.locator('[data-hpd-smoke="jc-tl-day"]').first().innerText().then((t) => /^today/i.test(t)), true);
  const sum = await page.locator('[data-hpd-smoke="jc-tl-sum"]').innerText();
  assert.match(sum, /📸 3 before[\s\S]*✨ 3 after[\s\S]*⏱ 3 h 5 m on site[\s\S]*💬 3 messages/);
  // The photo really shows (decoded, not a broken image) and a tap opens it.
  assert.ok(await page.locator('[data-hpd-smoke="jc-tl-photo"] img').first().evaluate((i) => i.complete && i.naturalWidth > 100));
  if (process.env.SHOTS) { await page.locator('[data-hpd-smoke="jc-tl-sum"]').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.SHOTS}/job-timeline-photos.png` }); }
  await page.locator('[data-hpd-smoke="jc-tl-photo"]').first().click();
  await page.locator('[data-hpd-smoke="fc-media-viewer"]').waitFor({ timeout: 10000 });
  assert.deepEqual(errors, []);
  console.log(`PASS job timeline with pictures (${JOB}, fake visit): ${lines.length} moments, each once, 3 before + 3 after photos in their lines, summary "${sum.replace(/\s+/g, " ")}", tap opens the photo`);
} finally {
  await browser.close();
}
