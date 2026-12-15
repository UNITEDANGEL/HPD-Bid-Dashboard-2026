// 🧠 Know every task (owner, 15 Dec: "I need to know exactly what's going on with each task we're giving it ... if
// something duplicate comes up, you can always say: we're already doing this, or this is already in there").
// Plain-words status of one request, and a check for a new request that repeats one already on the list.

export type TaskLike = { id: string; at: string; text: string; status: string; steps: { text: string; done: boolean }[]; workingAt: string; updates?: { at: string; text: string }[]; now?: { at: string; text: string } | null };

const TAG = /^\((said to the helper|from the chat|idea|auto upgrade|plan|recommend)\)\s*/i;
export const taskTitle = (text: string) => text.replace(TAG, "").replace(/\s+/g, " ").trim();

const STOP = new Set("the a an and or but to of in on for with this that it is are be can you me my i we our your please make need want should would could just also like so then than there here at as by from up down out into all any each every more much very really thing things something get got do does did have has had will one some them they its was were what when where which who how not no yes ok okay app".split(" "));
const stem = (w: string) => w.replace(/(ings|ing|ies|es|ed|ly|s)$/, (m) => (m === "ies" ? "y" : "")).slice(0, 7);
export function keyWords(text: string): Set<string> {
  return new Set(taskTitle(text).toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length >= 3 && !STOP.has(w)).map(stem).filter((w) => w.length >= 3));
}

// The closest open (or recently done, 14 days) task that says mostly the same thing, or null.
export function findSameRequest<T extends TaskLike>(text: string, tasks: T[], now = Date.now()): { task: T; score: number } | null {
  const mine = keyWords(text);
  if (mine.size < 2) return null;
  let best: { task: T; score: number } | null = null;
  for (const t of tasks) {
    const age = now - Date.parse(t.at);
    if (t.status === "Done" && age > 14 * 86400000) continue;
    if (age > 60 * 86400000) continue;
    const theirs = keyWords(t.text);
    if (theirs.size < 2) continue;
    let shared = 0;
    for (const w of mine) if (theirs.has(w)) shared++;
    const score = shared / Math.min(mine.size, theirs.size);
    if (shared >= 2 && score >= 0.6 && (!best || score > best.score)) best = { task: t, score };
  }
  return best;
}

const hm = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }); };
const day = (iso: string, now: number) => { const d = new Date(iso), n = new Date(now); return d.toDateString() === n.toDateString() ? "today" : new Date(now - 86400000).toDateString() === d.toDateString() ? "yesterday" : d.toLocaleDateString("en-US", { month: "short", day: "numeric" }); };

// One plain line: what is happening with this task right now.
export function taskLine(t: TaskLike, now = Date.now()): { icon: string; tone: "done" | "ask" | "work" | "wait"; line: string } {
  const doneSteps = t.steps.filter((s) => s.done).length;
  const next = t.steps.find((s) => !s.done);
  const lastUpdate = t.updates?.length ? t.updates[t.updates.length - 1] : null;
  if (t.status === "Done") { const at = lastUpdate?.at || t.at; return { icon: "✅", tone: "done", line: `Done ${day(at, now)} ${hm(at)}`.trim() }; }
  if (t.status === "Waiting for you") return { icon: "❓", tone: "ask", line: "Waiting for your answer" };
  const working = Boolean(t.workingAt) && now - Date.parse(t.workingAt) < 30 * 60000;
  if (working) {
    const what = t.now?.text || next?.text || "";
    return { icon: "🔨", tone: "work", line: `Doing now${t.steps.length ? ` · step ${Math.min(doneSteps + 1, t.steps.length)} of ${t.steps.length}` : ""}${what ? `: ${what}` : ""}` };
  }
  if (doneSteps) return { icon: "⏸", tone: "wait", line: `Paused · ${doneSteps} of ${t.steps.length} steps done${next ? `; next: ${next.text}` : ""}` };
  return { icon: "⏳", tone: "wait", line: `In line · sent ${day(t.at, now)} ${hm(t.at)}`.trim() };
}
