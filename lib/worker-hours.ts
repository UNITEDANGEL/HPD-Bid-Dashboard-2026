// ⏱ Worker hours (30 Nov idea 3) and 🧾 the "job finished" report (idea 5), from the worker's clock in / out in the job
// chats. A clock in is closed by the next clock out on the same job; one with no clock out shows "still on site" today
// and "no clock out" on an older day (not counted in the hours, so nobody is paid for a forgotten tap).

export type Clock = { at: string; kind: "in" | "out"; dist?: number };
export type Shift = { job: string; day: string; in: string; out: string; minutes: number; far: boolean; open: boolean };

const nyDay = (t: string | number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(t));
export const nyTime = (t: string) => new Date(t).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
export const hoursText = (m: number) => `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, "0")} m`;

export function workerShifts(jobs: { job: string; clocks: Clock[] }[], now = Date.now()): Shift[] {
  const out: Shift[] = [];
  const today = nyDay(now);
  for (const { job, clocks } of jobs) {
    let open: Clock | null = null;
    const close = (end: Clock | null) => {
      if (!open) return;
      const day = nyDay(open.at);
      const minutes = end ? Math.max(0, Math.round((Date.parse(end.at) - Date.parse(open.at)) / 60000)) : 0;
      out.push({ job, day, in: open.at, out: end?.at || "", minutes, far: (open.dist || 0) > 150 || (end?.dist || 0) > 150, open: !end && day === today });
      open = null;
    };
    for (const c of [...clocks].sort((a, b) => a.at.localeCompare(b.at))) {
      if (c.kind === "in") { close(null); open = c; }
      else if (open && nyDay(open.at) === nyDay(c.at)) close(c);
      else if (open) close(null);
    }
    close(null);
  }
  return out.sort((a, b) => a.in.localeCompare(b.in));
}

// Monday to Sunday of the week holding `now` (New York), as YYYY-MM-DD.
export function weekOf(now = Date.now(), back = 0): { from: string; to: string } {
  const d = new Date(`${nyDay(now)}T12:00:00Z`);
  const mon = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86400000 - back * 7 * 86400000);
  return { from: mon.toISOString().slice(0, 10), to: new Date(mon.getTime() + 6 * 86400000).toISOString().slice(0, 10) };
}

export function hoursSheet(shifts: Shift[], week: { from: string; to: string }) {
  const rows = shifts.filter((s) => s.day >= week.from && s.day <= week.to);
  const total = rows.reduce((n, s) => n + s.minutes, 0);
  const dayName = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "numeric", day: "numeric" });
  const csv = ["Day,Job,In,Out,Hours", ...rows.map((s) => [dayName(s.day), s.job, nyTime(s.in), s.out ? nyTime(s.out) : s.open ? "still on site" : "no clock out", (s.minutes / 60).toFixed(2)].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")), `"Total","","","","${(total / 60).toFixed(2)}"`].join("\n");
  const text = [`Worker hours ${dayName(week.from)} – ${dayName(week.to)}`, ...rows.map((s) => `${dayName(s.day)} · ${s.job} · ${nyTime(s.in)} → ${s.out ? nyTime(s.out) : s.open ? "still on site" : "no clock out"}${s.out ? ` · ${hoursText(s.minutes)}` : ""}`), `Total: ${hoursText(total)}`].join("\n");
  return { rows, total, csv, text, dayName };
}

// 🕘 Your worker's day in words (plan, 9 Dec): today's jobs in order with his times, e.g. "9:05 AM–11:20 AM · ER03395 ·
// 2110 Westbury Ct · 2 h 15 m"; the one he is still on reads "on site now".
export function dayInWords(shifts: Shift[], now = Date.now(), place: (job: string) => string = () => "") {
  const today = nyDay(now);
  const rows = shifts.filter((s) => s.day === today).map((s) => ({ ...s, place: place(s.job) }));
  const total = rows.reduce((n, s) => n + s.minutes, 0);
  const line = (s: (typeof rows)[number]) => [`${nyTime(s.in)}–${s.out ? nyTime(s.out) : s.open ? "on site now" : "no clock out"}`, s.job, s.place, s.out ? hoursText(s.minutes) : ""].filter(Boolean).join(" · ");
  const text = rows.length ? [`Your worker today: ${rows.length} job${rows.length === 1 ? "" : "s"}${total ? `, ${hoursText(total)}` : ""}`, ...rows.map(line)].join("\n") : "";
  return { rows, total, line, text };
}

// 🧾 Job finished report: rooms with both a Before and an After, photo counts, 👍, hours on the job.
export function finishedReport(job: string, files: { side: "before" | "after"; where?: string; ok?: boolean }[], clocks: Clock[], folder = "", now = Date.now()) {
  const rooms = new Map<string, { b: number; a: number }>();
  for (const f of files) {
    const r = String(f.where || "").trim() || "No room picked";
    const o = rooms.get(r) || { b: 0, a: 0 };
    if (f.side === "after") o.a += 1; else o.b += 1;
    rooms.set(r, o);
  }
  const list = [...rooms.entries()].map(([room, n]) => ({ room, before: n.b, after: n.a, both: n.b > 0 && n.a > 0 }));
  const shifts = workerShifts([{ job, clocks }], now);
  const minutes = shifts.reduce((n, s) => n + s.minutes, 0);
  const before = files.filter((f) => f.side === "before").length, after = files.length - before;
  const good = files.filter((f) => f.ok).length;
  const onSite = shifts.some((s) => s.open);
  const lines = [
    `🧾 ${job} finished`,
    `Rooms: ${list.filter((r) => r.both).length} of ${list.length} with before and after${list.length ? ` (${list.map((r) => `${r.both ? "✅" : "⚠️"} ${r.room} ${r.before}/${r.after}`).join(", ")})` : ""}`,
    `Photos: ${before} before · ${after} after${good ? ` · 👍 ${good}` : ""}`,
    `Hours on site: ${minutes ? hoursText(minutes) : onSite ? "still on site" : "no clock in / out"}${shifts.length > 1 ? ` (${shifts.length} visits)` : ""}`,
    ...(folder ? [`Drive folder: https://drive.google.com/drive/folders/${folder}`] : []),
  ];
  return { rooms: list, before, after, good, minutes, onSite, visits: shifts.length, text: lines.join("\n") };
}

// ⏱ Time at the building vs clocked in (plan 9 Dec): the minutes his phone was within 150 m of the building (from the spots
// it sends every 2 minutes) next to the minutes he clocked today, so the pay is right. Under 75% after 30 min = ⚠️.
export function atBuildingLine(clockedMin: number, nearMin: number | undefined) {
  if (typeof nearMin !== "number" || !Number.isFinite(nearMin) || !(clockedMin > 0)) return null;
  const clocked = Math.round(clockedMin), near = Math.min(Math.round(nearMin), clocked);
  const pct = clocked ? Math.round((near / clocked) * 100) : 0;
  const low = clocked >= 30 && pct < 75;
  return { near, clocked, pct, low, text: `📍 Phone at the building ${hoursText(near)} of ${hoursText(clocked)} clocked (${pct}%)${low ? " · ⚠️ less than he clocked: ask him" : ""}` };
}
