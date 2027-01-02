// After the build: no page outside a locked folder may carry the job list. (1 Jan 2027: /jobs/<job>/ still showed the
// address and price to anyone after /data was locked.)
import fs from "node:fs"; import path from "node:path";
const LOCKED = ["data", "private", "jobs", "alerts"];
for (const d of LOCKED.filter((d) => d !== "private")) if (!fs.existsSync(`functions/${d}/_middleware.js`)) { console.error(`No lock on /${d}`); process.exit(1); }
const ids = JSON.parse(fs.readFileSync("data/COA_Fetcher_2026.json", "utf8").replace(/^\uFEFF/, "")).map((r) => r.OMO), bad = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name), rel = path.relative("out", p);
    if (LOCKED.includes(rel)) continue;
    if (e.isDirectory()) walk(p);
    else if (/\.(html|txt|js|json|csv|css)$/.test(e.name)) { const t = fs.readFileSync(p, "utf8"), n = ids.filter((id) => t.includes(id)).length; if (n > 25) bad.push(`${rel} (${n} jobs)`); }
  }
})("out");
if (bad.length) { console.error("The job list is inside pages anyone can open:\n" + bad.join("\n")); process.exit(1); }
console.log("PASS no open page carries the job list");
