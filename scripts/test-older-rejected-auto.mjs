// 22 Dec (owner, EO04659: a 2023 job rejected 3 times opened blank; "I want this to be automatic"): the fetcher run reads
// rejected old jobs by itself, starts from the published list (never shrinks it), and HPD's closing reason picks the affidavit.
import assert from "node:assert/strict";
import fs from "node:fs";
const y = fs.readFileSync(".github/workflows/run-fetcher.yml", "utf8");
const at = (s) => { const i = y.indexOf(s); assert.ok(i > 0, `run-fetcher.yml has: ${s}`); return i; };
assert.ok(at("run: node scripts/run-safe-fetcher-update.js") < at("fetch_older_jobs.py --rejected && node scripts/update-hpd-job-status.mjs"), "after the new rejections are read");
assert.ok(at("fetch_older_jobs.py --rejected") < at("git add public/data/COA_older.json"), "and the list is saved");
const py = fs.readFileSync("scripts/fetch_older_jobs.py", "utf8");
assert.match(py, /def load[\s\S]*return published_rows\(\)/, "starts from the published list on GitHub");
const raw = fs.readFileSync("public/data/COA_older.json", "utf8");
assert.doesNotMatch(raw, /TenantName|TenantPhone/, "no tenant details in the public list");
const job = JSON.parse(raw).find((j) => j.OMO === "EO04659");
assert.equal(job.Location, "3J"); assert.equal(job.Borough, "Bronx"); assert.equal(Number(job.AwardAmount), 1280);
const st = JSON.parse(fs.readFileSync("public/data/hpd_job_status.json", "utf8"));
assert.equal((st.jobs || st).EO04659.closedReason, "No Access");
assert.match(py, /mask-public-rows\.mjs/, "new jobs are masked before they are public");
const { execFileSync } = await import("node:child_process");
const out = execFileSync("node", ["scripts/mask-public-rows.mjs"], { input: JSON.stringify([{ OMO: "ER00001", COAFile: "ER00001_091223021603.pdf", JobDescription: "CALL TENANT (917) 555-0100. TENANT CONTACT: DOE, JANE" }]), encoding: "utf8" });
assert.doesNotMatch(out, /555-0100|JANE/); assert.match(out, /091223021603/);
console.log("PASS rejected old jobs: read on every fetcher run, list never shrinks, no tenant details, EO04659 = Apt 3J, Bronx, No Access");
