// Rows of jobs on stdin -> the same rows on stdout with tenant phones and names masked (scrubPublic): used by
// fetch_older_jobs.py before anything goes in the public list (22 Dec).
import { scrubPublic } from "./privatize_public_data.mjs";
let raw = ""; for await (const c of process.stdin) raw += c;
const mask = (v) => (typeof v === "string" ? scrubPublic(v) : v);
process.stdout.write(JSON.stringify(JSON.parse(raw).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, /file$/i.test(k) ? v : mask(v)])))));
