// The live site on http://localhost:3900 for our own tests: same pages, with the server key on /data (the job list opens
// only for the signed-in owner, server/data-door.mjs). The key stays in this process.
import http from "node:http";
import { statusKey } from "../server/status-gate.mjs";
const SITE = "https://hpd-bid-dashboard-2026.pages.dev", key = await statusKey(process.env.HPD_PRIVATE_DATA_KEY);
if (!key) throw new Error("HPD_PRIVATE_DATA_KEY is missing");
http.createServer(async (req, res) => {
  try {
    if (!["GET", "HEAD"].includes(req.method)) { res.writeHead(405).end(); return; }
    const url = new URL(req.url, SITE);
    if (url.origin !== SITE) { res.writeHead(400).end(); return; }
    const r = await fetch(url, { method: req.method, redirect: "manual", headers: url.pathname.startsWith("/data/") ? { "X-HPD-Key": key } : {} });
    const headers = Object.fromEntries([...r.headers].filter(([k]) => !["content-encoding", "content-length", "transfer-encoding", "connection", "strict-transport-security"].includes(k)));
    if (headers.location) headers.location = headers.location.replace(SITE, "");
    res.writeHead(r.status, headers).end(Buffer.from(await r.arrayBuffer()));
  } catch { res.writeHead(502).end(); }
}).listen(3900, "127.0.0.1", () => console.log("live site on http://localhost:3900"));
