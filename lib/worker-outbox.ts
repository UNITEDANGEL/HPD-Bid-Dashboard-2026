// 📶 Worker outbox (owner, 3 Dec: "The worker tried to take the images. He was not able to. Maybe there was no signal ...
// he should be able to upload it on his job card as soon as he receives signal"): every photo / video the worker takes and
// every message (No access, I could not take a photo, Job done...) is kept on the phone until it reaches the job card,
// and is sent again by itself when signal comes back, even after the page was closed and opened again.
// Photos / videos live in this phone's IndexedDB (too big for localStorage); messages in localStorage.
import { idbRetry } from "./idb-retry";

export type OutboxMedia = { key: string; jobId: string; side: "before" | "after"; spot: string; n: number; video: boolean; name: string; type: string; lastModified: number; blob: Blob };
export type OutboxMsg = { id: string; text?: string; clock?: Record<string, unknown>; done?: boolean };

const DB = "hpd-worker-outbox";
const STORE = "media";
function open(): Promise<IDBDatabase> {
  return new Promise((ok, bad) => {
    if (typeof indexedDB === "undefined") return bad(new Error("no IndexedDB"));
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE, { keyPath: "key" }); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => bad(r.error);
  });
}
function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return idbRetry(async () => {
    const db = await open();
    try {
      return await new Promise<T>((ok, bad) => { const q = fn(db.transaction(STORE, mode).objectStore(STORE)); q.onsuccess = () => ok(q.result); q.onerror = () => bad(q.error); });
    } finally { db.close(); }
  });
}
export async function keepMedia(m: OutboxMedia) { try { await run("readwrite", (s) => s.put(m)); } catch { /* private mode: the photo stays on the page */ } }
export async function dropMedia(key: string) { try { await run("readwrite", (s) => s.delete(key)); } catch { /* gone already */ } }
export async function waitingMedia(jobId: string): Promise<OutboxMedia[]> {
  try { return ((await run("readonly", (s) => s.getAll())) as OutboxMedia[]).filter((m) => m && m.jobId === jobId && m.blob); } catch { return []; }
}

const msgKey = (jobId: string) => `hpd-worker-outbox-msg-${jobId}`;
export function waitingMsgs(jobId: string): OutboxMsg[] {
  try { const v = JSON.parse(localStorage.getItem(msgKey(jobId)) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}
export function keepMsg(jobId: string, m: Omit<OutboxMsg, "id">) {
  const all = [...waitingMsgs(jobId), { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, ...m }].slice(-50);
  try { localStorage.setItem(msgKey(jobId), JSON.stringify(all)); } catch { /* private mode */ }
  return all.length;
}
export function dropMsg(jobId: string, id: string) {
  try { localStorage.setItem(msgKey(jobId), JSON.stringify(waitingMsgs(jobId).filter((m) => m.id !== id))); } catch { /* private mode */ }
}
// A failure worth keeping for later: no signal (fetch threw) or the server was down (5xx). A refused pass (4xx) is not.
export const signalProblem = (status: number) => status === 0 || status >= 500;
