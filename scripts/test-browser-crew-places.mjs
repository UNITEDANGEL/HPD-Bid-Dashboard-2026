// 📍 Plan 10 Dec item 17: the 👷 Crew box on the job card lists HPD's places (the same ones the worker's page asks for)
// with ✅ before / ✅ after each, from the worker's photos (faked Drive), and the folded Crew line says how many still
// need a photo. A job with one place (or one room) shows no list.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const JOB = "EQ14157"; // HPD's job: building entrance door + public hall
const ONE = "EQ15239"; // bathroom wash basin + bathroom pipe = one room
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  await c.route(/\/api\/drive\/worker-(chat-boss|hours|spots)$/, (r) => r.fulfill({ json: { messages: [], jobs: [], spots: [], visits: [] } }));
  const jpg0 = Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=", "base64");
  await c.route(/\/api\/drive\/worker-(ticket|list|file|done)/, async (r) => {
    const a = r.request().url().split("/").pop();
    const job = JSON.parse(r.request().postData() || "{}").job || "";
    if (a === "worker-ticket") return r.fulfill({ json: { pass: "1a2.ABCDEFGHIJKLMNOPQRSTUV" } });
    if (a === "worker-list") {
      const files = String(job).includes(JOB) || !job ? [
        { id: "f0000000001", name: `${JOB} BEFORE photo 1.jpg`, mimeType: "image/jpeg", side: "before", done: true, taken: "2026-12-10T15:00:00Z", where: "Building entrance door" },
        { id: "f0000000002", name: `${JOB} AFTER photo 1.jpg`, mimeType: "image/jpeg", side: "after", done: true, taken: "2026-12-10T17:00:00Z", where: "Building entrance door" },
        { id: "f0000000003", name: `${JOB} BEFORE photo 2.jpg`, mimeType: "image/jpeg", side: "before", done: true, taken: "2026-12-10T15:10:00Z", where: "Public hall" },
      ] : [];
      return r.fulfill({ json: { files, folder: "fold00000001" } });
    }
    if (a === "worker-file") return r.fulfill({ body: jpg0, contentType: "image/jpeg" });
    return r.fulfill({ json: { ok: true } });
  });
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?omo=${JOB}&view=all`, { waitUntil: "load", timeout: 180000 });
  await page.locator("#fc-job-card").waitFor({ timeout: 60000 });
  // Folded: the Crew line already says one place still needs a photo.
  await page.waitForFunction(() => /📍 1 needs a photo/.test(document.querySelector('[data-hpd-smoke="jc-crew-toggle-sum"]')?.textContent || ""), null, { timeout: 30000 });
  await page.locator('[data-hpd-smoke="jc-crew-toggle"]').click();
  const box = page.locator('[data-hpd-smoke="jc-crew-places"]');
  await box.waitFor({ timeout: 10000 });
  assert.match(await page.locator('[data-hpd-smoke="jc-crew-places-sum"]').innerText(), /1 of 2 still needs a photo/);
  const rows = await page.locator('[data-hpd-smoke="jc-crew-place"]').evaluateAll((els) => els.map((e) => ({ text: e.textContent, before: e.dataset.before, after: e.dataset.after })));
  assert.equal(rows.length, 2, "two places for EQ14157");
  assert.match(rows[0].text, /Building entrance door/);
  assert.deepEqual([rows[0].before, rows[0].after], ["1", "1"], "door: before + after in");
  assert.match(rows[1].text, /Public hall.*✅ before.*⬜ after/);
  assert.deepEqual([rows[1].before, rows[1].after], ["1", "0"], "public hall: no after yet");
  // Large, clear text on an iPhone: the place names are at least 16px and fit the screen.
  const look = await box.evaluate((el) => ({ font: parseFloat(getComputedStyle(el.querySelector("p")).fontSize), right: el.getBoundingClientRect().right }));
  assert.ok(look.font >= 16, `place text ${look.font}px`);
  assert.ok(look.right <= 390, "list fits the iPhone screen");
  // 🚫 13 Dec plan: the worker marked the public hall Can't do -> 🚫 with his reason, not "needs a photo".
  const p2 = await c.newPage();
  p2.on("pageerror", (e) => errors.push(e.message));
  await p2.route(/\/api\/drive\/worker-chat-boss$/, (r) => r.fulfill({ json: { messages: [{ at: "2026-12-10T16:00:00Z", from: "worker", text: `⛔ HPD job ${JOB} · Can't do Public hall: Refused access.` }] } }));
  await p2.goto(`${baseUrl}/map/?omo=${JOB}&view=all`, { waitUntil: "load", timeout: 180000 });
  await p2.locator("#fc-job-card").waitFor({ timeout: 60000 });
  await p2.locator('[data-hpd-smoke="jc-crew-toggle"]').click();
  const hall = p2.locator('[data-hpd-smoke="jc-crew-place"][data-skip]');
  await hall.waitFor({ timeout: 30000 });
  assert.match(await hall.innerText(), /Public hall[\s\S]*🚫 Can.t do: Refused access/);
  assert.equal(await hall.getAttribute("data-skip"), "Refused access");
  // 📷 14 Dec plan: the 🚫 line says whether his proof photo of that place came in.
  const hasPhoto = (await hall.getAttribute("data-before")) === "1" || (await hall.getAttribute("data-after")) === "1";
  assert.equal(await hall.locator('[data-hpd-smoke="jc-crew-place-proof"]').getAttribute("data-proof"), hasPhoto ? "1" : "0");
  assert.match(await hall.locator('[data-hpd-smoke="jc-crew-place-proof"]').innerText(), hasPhoto ? /📷 photo of it ✅/ : /📷 no photo of it yet/);
  // 🔁 Plan (16 Dec): a 🔁 next to his proof photo asks him to take it again (alarm or lock must show) -> worker-retake with that photo.
  assert.ok(hasPhoto, "the public hall has his photo in this test");
  let asked = null;
  await p2.route(/\/api\/drive\/worker-retake$/, (r) => { asked = JSON.parse(r.request().postData() || "{}"); return r.fulfill({ json: { ok: true, messages: [{ at: "2026-12-10T16:00:00Z", from: "worker", text: `⛔ HPD job ${JOB} · Can't do Public hall: Refused access.` }] } }); });
  const again = hall.locator('[data-hpd-smoke="jc-skip-retake"]');
  const againLook = await again.evaluate((el) => ({ h: el.getBoundingClientRect().height, font: parseFloat(getComputedStyle(el).fontSize), right: el.getBoundingClientRect().right }));
  assert.ok(againLook.h >= 44 && againLook.font >= 16 && againLook.right <= 390, JSON.stringify(againLook));
  await again.click();
  await p2.waitForFunction(() => /you asked him to take it again/.test(document.querySelector('[data-hpd-smoke="jc-crew-place"][data-skip] [data-hpd-smoke="jc-crew-place-proof"]')?.textContent || ""), null, { timeout: 10000 });
  assert.equal(asked?.fileId, "f0000000003", "asks for his newest photo of the public hall");
  assert.match(asked?.note || "", /Public hall[\s\S]*alarm or the lock/);
  assert.equal(await hall.locator('[data-hpd-smoke="jc-skip-retake"]').count(), 0, "button gone once asked");
  assert.match(await p2.locator('[data-hpd-smoke="jc-crew-places-sum"]').innerText(), /🚫 1 he can't do/);
  assert.doesNotMatch(await p2.locator('[data-hpd-smoke="jc-crew-places-sum"]').innerText(), /still need/);
  assert.doesNotMatch(await p2.locator('[data-hpd-smoke="jc-crew-toggle-sum"]').innerText(), /needs a photo/, "a Can't do place is not a missing photo");
  const hallLook = await hall.evaluate((el) => ({ font: parseFloat(getComputedStyle(el.querySelector("i")).fontSize), right: el.getBoundingClientRect().right }));
  assert.ok(hallLook.font >= 16 && hallLook.right <= 390, JSON.stringify(hallLook));
  await p2.close();
  // ↩ 14 Dec plan: he took the public hall back (↩ Undo on his page) -> the card drops the 🚫, it needs a photo again.
  const p2b = await c.newPage();
  p2b.on("pageerror", (e) => errors.push(e.message));
  await p2b.route(/\/api\/drive\/worker-chat-boss$/, (r) => r.fulfill({ json: { messages: [{ at: "2026-12-10T16:00:00Z", from: "worker", text: `⛔ HPD job ${JOB} · Can't do Public hall: Refused access.` }, { at: "2026-12-10T16:05:00Z", from: "worker", text: `↩ HPD job ${JOB} · Back on the list: Public hall.` }] } }));
  await p2b.goto(`${baseUrl}/map/?omo=${JOB}&view=all`, { waitUntil: "load", timeout: 180000 });
  await p2b.locator("#fc-job-card").waitFor({ timeout: 60000 });
  await p2b.locator('[data-hpd-smoke="jc-crew-toggle"]').click();
  await p2b.locator('[data-hpd-smoke="jc-crew-places"]').waitFor({ timeout: 10000 });
  await p2b.waitForTimeout(1500);
  assert.equal(await p2b.locator('[data-hpd-smoke="jc-crew-place"][data-skip]').count(), 0, "taken back = no 🚫");
  assert.match(await p2b.locator('[data-hpd-smoke="jc-crew-places-sum"]').innerText(), /1 of 2 still needs a photo/);
  await p2b.close();
  // 📍 Plan item 20: the worker is on the job (his Start today) -> its map pin says "📍 1 place left" (the public hall's after).
  const p3 = await c.newPage();
  p3.on("pageerror", (e) => errors.push(e.message));
  await p3.addInitScript((job) => { try { localStorage.setItem("hpd-job-workflow-overrides-v2", JSON.stringify({ [job]: { WorkerStartedAt: new Date(Date.now() - 30 * 60000).toISOString() } })); } catch { /* */ } }, JOB);
  await p3.goto(`${baseUrl}/map/?omo=${JOB}&view=all`, { waitUntil: "load", timeout: 180000 });
  await p3.locator("#fc-job-card").waitFor({ timeout: 60000 });
  const tag = p3.locator('[data-hpd-smoke="fc-places-left"]');
  await tag.first().waitFor({ state: "attached", timeout: 30000 });
  assert.equal(await tag.count(), 1, "one pin with places left");
  assert.equal(await tag.getAttribute("data-left"), "1");
  assert.match(await tag.textContent(), /📍 1 place left/);
  // The pins re-draw now and then: read the size off the tag that's on the map at that moment.
  await p3.waitForFunction(() => parseFloat(getComputedStyle(document.querySelector('[data-hpd-smoke="fc-places-left"]')).fontSize) >= 12, null, { timeout: 10000 });
  // 📍 Plan item 21: tapping the tag opens the job card's 👷 Crew box right at HPD's places list.
  await p3.evaluate(() => document.querySelector('[data-hpd-smoke="fc-places-left"]').dispatchEvent(new MouseEvent("click", { bubbles: true })));
  const placesList = p3.locator('[data-hpd-smoke="jc-crew-places"]');
  await placesList.waitFor({ state: "visible", timeout: 15000 });
  assert.equal(await p3.locator('[data-hpd-smoke="jc-crew-toggle"]').getAttribute("aria-expanded"), "true", "crew box opened by the tag");
  await p3.waitForFunction(() => { const r = document.querySelector('[data-hpd-smoke="jc-crew-places"]').getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight; }, null, { timeout: 10000 });
  // 📋 Plan item 25: the Today summary lists the job he started, with the same "📍 1 place left" tag.
  await p3.evaluate(() => document.querySelector('#fc-job-card [aria-label="Close"], #fc-job-card .fc-close')?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  const menuButton = p3.locator('[aria-label="Show map controls"], [aria-label*="menu" i]').first();
  const summaryEntry = p3.locator('[data-hpd-smoke="fc-summary-open"]');
  for (let i = 0; i < 3 && !(await summaryEntry.isVisible().catch(() => false)); i += 1) { await menuButton.click({ force: true }).catch(() => {}); await p3.waitForTimeout(500); }
  await summaryEntry.evaluate((el) => el.click());
  const rowTag = p3.locator('[data-hpd-smoke="fc-today-places-left"]');
  await rowTag.first().waitFor({ timeout: 15000 });
  assert.equal(await rowTag.count(), 1, "one Today row with places left");
  assert.equal(await rowTag.getAttribute("data-left"), "1");
  assert.match(await rowTag.textContent(), /📍 1 place left/);
  assert.match(await rowTag.locator("xpath=..").innerText(), new RegExp(`${JOB}[\\s\\S]*👷 worker started`));
  // 👷 29 Dec (auto upgrade): his Start today = "1 on site now" on top of Today, before the list; tap opens the job card.
  const hereBox = p3.locator('[data-hpd-smoke="fc-today-here"]');
  assert.equal(await hereBox.getAttribute("data-count"), "1");
  assert.match(await hereBox.innerText(), new RegExp(`1 on site now[\\s\\S]*${JOB}[\\s\\S]*Since \\d`));
  const hereLook = await p3.locator('[data-hpd-smoke="fc-today-here-job"]').evaluate((el) => ({ h: el.getBoundingClientRect().height, font: parseFloat(getComputedStyle(el).fontSize), right: el.getBoundingClientRect().right, first: !!(el.compareDocumentPosition(document.querySelector('[data-hpd-smoke="fc-today-places-left"]')) & Node.DOCUMENT_POSITION_FOLLOWING) }));
  assert.ok(hereLook.h >= 44 && hereLook.font >= 16 && hereLook.right <= 390 && hereLook.first, JSON.stringify(hereLook));
  if (process.env.SHOT_HERE) await p3.screenshot({ path: process.env.SHOT_HERE });
  const rowLook = await rowTag.evaluate((el) => ({ font: parseFloat(getComputedStyle(el).fontSize), bg: getComputedStyle(el).backgroundColor, right: el.getBoundingClientRect().right }));
  assert.ok(rowLook.font >= 13 && rowLook.bg === "rgb(234, 88, 12)" && rowLook.right <= 400, JSON.stringify(rowLook));
  await p3.locator('[data-hpd-smoke="fc-today-here-job"]').click();
  await p3.locator("#fc-job-card").waitFor({ timeout: 15000 });
  assert.match(await p3.locator("#fc-job-card").innerText(), new RegExp(JOB), "tap opens his job");
  await p3.close();
  // 🚪 Plan item 32: he tapped Clock out anyway with the door + public hall missing an after photo; the door's came in since,
  // so the folded Crew line shows only the public hall, in red. Clocked back in = no red line.
  const p4 = await c.newPage();
  p4.on("pageerror", (e) => errors.push(e.message));
  await p4.addInitScript((job) => { try { localStorage.setItem("hpd-job-workflow-overrides-v2", JSON.stringify({ [job]: { WorkerClockKind: localStorage.getItem("t-kind") || "out", WorkerClockAt: new Date(Date.now() - 20 * 60000 - Number(localStorage.getItem("t-out-days") || 0) * 86400000).toISOString(), WorkerClockLeft: "Building entrance door · Public hall" } })); } catch { /* */ } }, JOB);
  await p4.goto(`${baseUrl}/map/?omo=${JOB}&view=all`, { waitUntil: "load", timeout: 180000 });
  await p4.locator("#fc-job-card").waitFor({ timeout: 60000 });
  const leftLine = p4.locator('[data-hpd-smoke="jc-crew-left"]');
  await p4.waitForFunction(() => /📍 1 needs a photo/.test(document.querySelector('[data-hpd-smoke="jc-crew-toggle-sum"]')?.textContent || ""), null, { timeout: 30000 });
  await leftLine.waitFor({ timeout: 10000 });
  assert.equal((await leftLine.innerText()).trim(), "🚪 left without an after photo: Public hall", "the door's after photo came in: only the hall");
  const leftLook = await leftLine.evaluate((el) => ({ color: getComputedStyle(el).color, font: parseFloat(getComputedStyle(el).fontSize), right: el.getBoundingClientRect().right }));
  assert.ok(leftLook.color === "rgb(255, 155, 148)" && leftLook.font >= 15 && leftLook.right <= 390, JSON.stringify(leftLook));
  // 📩 18 Dec (auto upgrade): one tap sends "Send the after photo of: Public hall" in his chat; then it says you asked.
  let said = null;
  await p4.route(/\/api\/drive\/worker-chat-boss$/, (r) => {
    const b = JSON.parse(r.request().postData() || "{}");
    if (b.text) said = b.text;
    return r.fulfill({ json: { messages: said ? [{ at: new Date().toISOString(), from: "boss", text: said }] : [] } });
  });
  const askBtn = p4.locator('[data-hpd-smoke="jc-ask-after"]');
  await askBtn.waitFor({ timeout: 10000 });
  const askLook = await askBtn.evaluate((el) => ({ h: el.getBoundingClientRect().height, font: parseFloat(getComputedStyle(el).fontSize), right: el.getBoundingClientRect().right, color: getComputedStyle(el).color }));
  assert.ok(askLook.h >= 44 && askLook.font >= 16 && askLook.right <= 390, JSON.stringify(askLook));
  assert.match(await askBtn.innerText(), /📩 Ask him for the after photo$/);
  await askBtn.click();
  await p4.locator('[data-hpd-smoke="jc-ask-after-done"]').waitFor({ timeout: 10000 });
  assert.equal(said, "Send the after photo of: Public hall");
  assert.equal(await p4.locator('[data-hpd-smoke="jc-ask-after"]').count(), 0, "button gone once asked");
  // ⏰ 25 Dec (auto upgrade): asked yesterday and still no photo -> red line with the place + 📩 Ask him again; asked again = back to green.
  const back = async (days, r) => {
    const at = new Date(Date.now() - days * 86400000).toISOString();
    let again = "";
    await p4.unroute(/\/api\/drive\/worker-chat-boss$/);
    await p4.route(/\/api\/drive\/worker-chat-boss$/, (q) => {
      const b = JSON.parse(q.request().postData() || "{}");
      if (b.text) again = b.text;
      return q.fulfill({ json: { messages: [{ at, from: "boss", text: "Send the after photo of: Public hall" }, ...(again ? [{ at: new Date().toISOString(), from: "boss", text: again }] : [])] } });
    });
    await p4.evaluate((n) => localStorage.setItem("t-out-days", String(n)), days + 1);
    await p4.goto(`${baseUrl}/map/?omo=${JOB}&view=all&r=${r}`, { waitUntil: "load", timeout: 180000 });
    await p4.locator("#fc-job-card").waitFor({ timeout: 60000 });
    const late = p4.locator('[data-hpd-smoke="jc-ask-after-late"]');
    await late.waitFor({ timeout: 30000 });
    return { late, sent: () => again };
  };
  const y = await back(1, "y");
  assert.equal((await y.late.innerText()).trim(), "⏰ Asked yesterday, still missing: Public hall");
  const lateLook = await y.late.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, color: getComputedStyle(el).color, font: parseFloat(getComputedStyle(el).fontSize), right: el.getBoundingClientRect().right }));
  assert.ok(lateLook.bg === "rgb(127, 29, 29)" && lateLook.color === "rgb(255, 255, 255)" && lateLook.font >= 16 && lateLook.right <= 390, JSON.stringify(lateLook));
  assert.equal((await askBtn.innerText()).trim(), "📩 Ask him again");
  assert.equal(y.sent(), "", "nothing goes without the tap");
  if (process.env.SHOT) await p4.locator('[data-hpd-smoke="jc-crew-toggle"]').evaluate((el) => el.scrollIntoView({ block: "center" })).then(() => p4.screenshot({ path: process.env.SHOT }));
  await askBtn.click();
  await p4.locator('[data-hpd-smoke="jc-ask-after-done"]').waitFor({ timeout: 10000 });
  assert.equal(y.sent(), "Send the after photo of: Public hall");
  assert.equal(await y.late.count(), 0, "asked again today: no red line");
  const d3 = await back(3, "d3");
  assert.match(await d3.late.innerText(), /Asked 3 days ago, still missing: Public hall/);
  await p4.unroute(/\/api\/drive\/worker-chat-boss$/);
  await p4.evaluate(() => localStorage.setItem("t-kind", "in"));
  await p4.goto(`${baseUrl}/map/?omo=${JOB}&view=all&r=2`, { waitUntil: "load", timeout: 180000 });
  await p4.locator("#fc-job-card").waitFor({ timeout: 60000 });
  await p4.waitForFunction(() => /📍 1 needs a photo/.test(document.querySelector('[data-hpd-smoke="jc-crew-toggle-sum"]')?.textContent || ""), null, { timeout: 30000 });
  assert.equal(await p4.locator('[data-hpd-smoke="jc-crew-left"]').count(), 0, "clocked back in: no red line");
  await p4.close();
  // One room (bathroom wash basin + bathroom pipe) = the worker's page picks it by itself, so no list here either.
  await page.goto(`${baseUrl}/map/?omo=${ONE}&view=all`, { waitUntil: "load", timeout: 180000 });
  await page.locator("#fc-job-card").waitFor({ timeout: 60000 });
  await page.waitForTimeout(1500);
  assert.equal(await page.locator('[data-hpd-smoke="jc-crew-places"]').count(), 0, "one room: no places list");
  assert.deepEqual(errors, [], "no page errors");
  console.log("crew places: ok");
} finally {
  await browser.close();
}
