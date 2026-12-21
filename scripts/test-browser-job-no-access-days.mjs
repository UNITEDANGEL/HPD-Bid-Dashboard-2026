// 🔒 16 Dec (owner: "when I say no access, it should know the dates the work was supposed to start and close ... the days
// in the week, because we don't work Sunday ... save the date for once, and the next step should be the next no access
// date on the bottom button"): on the test job with HPD's window 2 weeks back, No access offers HPD's start (Mon–Sat days,
// no Sunday), saves the 1st try on it, the big button turns into "2nd no access: pick the date", its days start 3 days
// later (no Sunday), one tap saves the 2nd, and the big button is then Make the papers. Let's go offers Waze and Google.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const JOB = "TEST-0001";
const nyDay = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(ms));
const today = nyDay(Date.now());
const back = (n) => nyDay(Date.parse(`${today}T16:00:00Z`) - n * 86400000);
const sunday = (d) => new Date(`${d}T12:00:00Z`).getUTCDay() === 0;
// HPD's window: start 16 days ago (a Sunday moves on), finish 5 days ago.
let start = back(16); if (sunday(start)) start = back(15);
const finish = back(5);
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 400, height: 860 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  await c.route(/\/api\/drive\/worker-/, (r) => r.fulfill({ json: { messages: [], files: [] } }));
  await c.addInitScript(([j, s, f]) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("hpd-card-lean", "1");
    localStorage.setItem("hpd-job-workflow-overrides-v2", JSON.stringify({ [j]: { WorkStartDate: s, WorkCompletionDate: f, AwardDate: s } }));
  }, [JOB, start, finish]);
  const page = await c.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1&job=${JOB}`, { waitUntil: "load", timeout: 180000 });
  await page.locator("#fc-job-card").waitFor({ state: "visible", timeout: 120000 });

  // Let's go: Waze and Google under the big button; the road and its bubble.
  assert.equal(await page.locator('[data-hpd-smoke="jc-flow-next"]').getAttribute("data-step"), "go");
  assert.match(await page.locator('[data-hpd-smoke="jc-go-waze"]').getAttribute("href"), /waze\.com/);
  assert.match(await page.locator('[data-hpd-smoke="jc-go-google"]').getAttribute("href"), /google\.com\/maps/);
  assert.match(await page.locator('[data-hpd-smoke="jc-road-bubble"]').innerText(), /Next: Let's go/);
  assert.equal(await page.locator('[data-hpd-smoke="jc-flow-road"] li.is-now i').evaluate((e) => getComputedStyle(e).animationName).then((n) => /jc-now-glow|jc-road-pulse/.test(n)), true, "the current stage glows");

  // 1st no access: HPD's start is picked, the days skip Sunday.
  await page.locator('[data-hpd-smoke="jc-affidavit-no_access_1_waiting_72h"]').click();
  const first = page.locator('[data-hpd-smoke="jc-na-days-first"]');
  await first.waitFor();
  assert.match(await first.innerText(), /HPD start .* · finish .*1st try: .*\(no Sundays\)/s);
  const days1 = await first.locator('[data-hpd-smoke="jc-na-day"]').evaluateAll((b) => b.map((x) => x.getAttribute("data-day")));
  assert.equal(days1[0], start, "HPD's start is the first choice");
  assert.ok(days1.length >= 5 && days1.every((d) => !sunday(d)), `Mon–Sat only: ${days1}`);
  assert.equal(await page.locator('[data-hpd-smoke="jc-outcome-date"]').inputValue(), start, "the date box shows HPD's start");
  await page.locator('[data-hpd-smoke="jc-step-save-outcome"]').first().click();
  await page.waitForFunction((j) => (JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}")[j] || {}).NoAccessFirstAttemptAt, JOB);
  const o1 = await page.evaluate((j) => JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}")[j], JOB);
  assert.equal(nyDay(Date.parse(o1.NoAccessFirstAttemptAt)), start, "1st try saved on HPD's start");

  // The big button: 2nd no access.
  const next = page.locator('[data-hpd-smoke="jc-flow-next"]');
  await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="jc-flow-next"]')?.getAttribute("data-step") === "second");
  assert.match(await next.innerText(), /Start the 2nd try|2nd try opens/);
  await next.click();
  const second = page.locator('[data-hpd-smoke="jc-na-days-second"]');
  await second.waitFor();
  const days2 = await second.locator('[data-hpd-smoke="jc-na-day2"]').evaluateAll((b) => b.map((x) => x.getAttribute("data-day")));
  const gap = (Date.parse(days2[0]) - Date.parse(start)) / 86400000;
  assert.ok(gap >= 3 && gap <= 4 && !sunday(days2[0]), `2nd try 3+ days after the 1st (4 when the 3rd day is a Sunday): ${start} → ${days2[0]}`);
  assert.ok(days2.every((d) => !sunday(d)));
  await second.locator('[data-hpd-smoke="jc-na-day2"]').first().click();
  await page.waitForFunction((j) => (JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}")[j] || {}).NoAccessSecondAttemptAt, JOB);
  const o2 = await page.evaluate((j) => JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}")[j], JOB);
  assert.equal(nyDay(Date.parse(o2.NoAccessSecondAttemptAt)), days2[0]);
  await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="jc-flow-next"]')?.getAttribute("data-step") === "papers");
  assert.match(await next.getAttribute("href"), /paperwork/);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/job-no-access-days.png` });
  assert.deepEqual(errors, []);
  console.log(`PASS no access days on the card: HPD window ${start}..${finish}, 1st try = HPD's start, Mon–Sat only, big button → 2nd no access (${days2[0]}) → Make the papers; Waze + Google under Let's go; road pulses`);
} finally {
  await browser.close();
}
