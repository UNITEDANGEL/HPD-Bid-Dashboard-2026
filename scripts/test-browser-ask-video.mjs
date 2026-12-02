// 🎥 Ask for a change with a screen video (owner, 1 Dec: "I should be able to upload video for you also ... with my audio
// recorded"): pick a video, Save: 4 still frames ride with the request, the video goes to Google Drive in pieces
// (video-start / video-piece into HPD Video Backup / Claude requests) and the request notes it was saved.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const posted = {};
const drive = { start: null, pieces: 0, bytes: 0 };
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(context);
  await context.route(/hpd-status-worker\.[^/]+\.workers\.dev/, async (r) => {
    if (r.request().method() === "POST" && /\/override$/.test(r.request().url())) { const b = r.request().postDataJSON(); posted[b.key] = { ...(posted[b.key] || {}), ...b.patch }; return r.fulfill({ json: { ok: true } }); }
    return r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } });
  });
  await context.route(/\/api\/drive\/video-start$/, (r) => { drive.start = r.request().postDataJSON(); return r.fulfill({ json: { session: "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=test123" } }); });
  await context.route(/\/api\/drive\/video-piece$/, (r) => {
    const h = r.request().headers();
    const len = r.request().postDataBuffer()?.length || 0;
    drive.pieces += 1; drive.bytes += len;
    const end = Number(h["x-hpd-start"]) + len;
    return r.fulfill({ json: end >= Number(h["x-hpd-total"]) ? { done: true, id: "drivefile1234567" } : { saved: end } });
  });
  await context.route(/geosearch\.planninglabs\.nyc|data\.cityofnewyork\.us/, (r) => r.fulfill({ status: 503, body: "" }));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load" });
  await page.locator('[data-hpd-smoke="fc-more-open"]').click();
  await page.locator('[data-hpd-smoke="fc-version-tag"]').click();
  const wn = page.locator('[data-hpd-smoke="fc-whatsnew"]');
  await wn.waitFor({ timeout: 10000 });
  await wn.locator('[data-hpd-smoke="fc-ask-change-video"]').waitFor({ state: "visible", timeout: 5000 });
  // A short real video made in the page (a moving box), to pick like a screen recording.
  const b64 = await page.evaluate(async () => {
    const c = document.createElement("canvas"); c.width = 320; c.height = 568; const x = c.getContext("2d");
    const rec = new MediaRecorder(c.captureStream(15), { mimeType: "video/webm" }); const parts = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    const done = new Promise((ok) => { rec.onstop = ok; });
    rec.start(200);
    for (let i = 0; i < 20; i++) { x.fillStyle = "#cfe8ff"; x.fillRect(0, 0, 320, 568); x.fillStyle = "#c00"; x.fillRect(10 + i * 10, 200, 80, 80); await new Promise((r) => setTimeout(r, 70)); }
    rec.stop(); await done;
    const buf = new Uint8Array(await new Blob(parts, { type: "video/webm" }).arrayBuffer());
    let s = ""; for (let i = 0; i < buf.length; i++) s += String.fromCharCode(buf[i]); return btoa(s);
  });
  await wn.locator('[data-hpd-smoke="fc-ask-change-video-file"]').setInputFiles({ name: "ScreenRecording.webm", mimeType: "video/webm", buffer: Buffer.from(b64, "base64") });
  await wn.locator('[data-hpd-smoke="fc-ask-change-video-picked"]').waitFor({ timeout: 5000 });
  assert.match(await wn.locator('[data-hpd-smoke="fc-ask-change-video-picked"]').innerText(), /ScreenRecording\.webm/);
  // A video alone can be sent (no typing needed).
  assert.equal(await wn.locator('[data-hpd-smoke="fc-ask-change-save"]').isDisabled(), false);
  await wn.locator('[data-hpd-smoke="fc-ask-change-text"]').fill("It says working on a no access job");
  await wn.locator('[data-hpd-smoke="fc-ask-change-save"]').click();
  const note = wn.locator('[data-hpd-smoke="fc-ask-change-video-note"]');
  await page.waitForFunction(() => /saved in your Google Drive/.test(document.querySelector('[data-hpd-smoke="fc-ask-change-video-note"]')?.textContent || ""), null, { timeout: 30000 });
  const [key, req] = Object.entries(posted).find(([k]) => k.startsWith("CHANGE-REQUEST-")) || [];
  assert.equal(req?.text, "It says working on a no access job");
  assert.match(req?.videoFrames || "", /^data:image\/jpeg;base64,/, "still frames ride with the request");
  assert.ok(req.videoFrames.length < 300000, `frames are small (${req.videoFrames.length})`);
  assert.equal(req.video?.status, "saved");
  assert.equal(req.video?.driveId, "drivefile1234567");
  assert.equal(drive.start?.jobId, "Claude requests");
  assert.equal(drive.start?.mediaId, `request-${key.slice(15)}`);
  assert.equal(drive.start?.mimeType, "video/webm");
  assert.ok(drive.pieces >= 1 && drive.bytes === drive.start.size, `whole video sent (${drive.bytes} of ${drive.start.size})`);
  // The picker is back for the next request.
  await wn.locator('[data-hpd-smoke="fc-ask-change-video"]').waitFor({ state: "visible", timeout: 5000 });
  assert.match(await note.innerText(), /HPD Video Backup/);
  assert.deepEqual(errors, []);
  console.log(`PASS ask with a video: picked, 4 frames saved with the request (${Math.round(req.videoFrames.length / 1024)} KB), video sent to Drive in ${drive.pieces} piece(s) (${drive.bytes} bytes) into Claude requests`);
  await context.close();
} finally {
  await browser.close();
}
