// 🚪 2 Dec (owner, ER04924: "I should have been able to delete the images I took. Those were took by mistake"): a photo
// saved for No access / Refused / Done by others shows on the job card (👁 See the door photos) and can be deleted there.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const JOB = "EQ15239";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const open = async () => {
    await page.goto(`${baseUrl}/map/?omo=${JOB}&view=all`, { waitUntil: "load", timeout: 180000 });
    await page.locator("#fc-job-card").waitFor({ timeout: 60000 });
  };
  await open();
  const dataUrl = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";
  const idb = (fn, arg) => page.evaluate(([src, a]) => new Promise((res) => { const q = indexedDB.open("hpd-field-photos-v1"); q.onsuccess = () => { res(new Function("db", "a", src)(q.result, a)); }; }), [fn, arg]);
  await idb(`return new Promise((res) => { const st = db.transaction("photos", "readwrite").objectStore("photos"); st.put({ id: "door-test-1", jobId: a.job, kind: "no_access", mediaType: "image", evidenceLabel: "No Access Evidence", address: "", location: "", borough: "", outcome: "NO_ACCESS", name: a.job + " no access.jpg", type: "image/jpeg", size: 200, dataUrl: a.url, capturedAt: "2026-12-02T15:00:00.000Z", stamped: true }); st.transaction.oncomplete = () => res(); });`, { job: JOB, url: dataUrl });
  const count = () => idb(`return new Promise((res) => { const g = db.transaction("photos").objectStore("photos").getAll(); g.onsuccess = () => res(g.result.filter((x) => x.jobId === a).length); });`, JOB);
  assert.equal(await count(), 1);
  await open();
  const see = page.locator('[data-hpd-smoke="jc-media-see-door"]');
  await see.waitFor({ timeout: 20000 });
  assert.match(await see.innerText(), /See the 1 door photo/);
  await see.click();
  await page.locator('[data-hpd-smoke="fc-media-viewer"]').waitFor({ timeout: 10000 });
  assert.equal(await page.locator('[data-hpd-smoke="fc-media-tab-door"]').getAttribute("aria-selected"), "true", "opens on the Door tab");
  const item = page.locator('[data-hpd-smoke="fc-media-item"]');
  await item.first().waitFor({ timeout: 10000 });
  assert.equal(await item.count(), 1);
  assert.match(await item.first().locator('[data-hpd-smoke="fc-media-door-kind"]').innerText(), /No access/);
  await item.first().locator('[data-hpd-smoke="fc-media-delete"]').click();
  await page.locator('[data-hpd-smoke="fc-media-delete-yes"]').click();
  await page.waitForFunction(() => /Deleted from this job card/.test(document.querySelector('[data-hpd-smoke="fc-media-said"]')?.textContent || ""), null, { timeout: 10000 });
  assert.equal(await count(), 0, "deleted from the phone, so it stays out of the package");
  assert.deepEqual(errors, []);
  console.log("PASS door photos: a No access photo shows on the job card (See the 1 door photo), opens on the 🚪 Door tab with its label, and 🗑 deletes it");
  await c.close();
} finally {
  await browser.close();
}
