// 🔒 16 Dec (owner: "when I say no access, it should know these were the dates the work was supposed to start and close ...
// these are the days in the week, because we don't work Sunday ... save the date for once, and the next step should be the
// next no access date, on the bottom button"): the days to offer for each No access try.
//  - 1st try: HPD's work window (start .. finish, from the award if there's no start), Monday to Saturday, up to today.
//  - 2nd try: at least 3 days (72 hours) after the 1st, Monday to Saturday, up to today; inside HPD's window when it can be.

const DAY = 86400000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
function readDay(v: unknown): number {
  const s = String(v ?? "").trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})/);
  if (m) return Date.UTC(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[1] - 1, +m[2]);
  const t = Date.parse(s);
  if (!Number.isFinite(t)) return NaN;
  const d = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(t));
  return readDay(d);
}
export const isSunday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay() === 0;
// A Sunday moves to the Monday (we don't work Sundays).
export const workDay = (day: string) => (isSunday(day) ? iso(readDay(day) + DAY) : day);
export function dayLabel(day: string) {
  const d = new Date(`${day}T12:00:00Z`);
  return d.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "numeric", day: "numeric" });
}

export type NoAccessDays = {
  which: "first" | "second";
  start: string; finish: string; // HPD's window ("" when unknown)
  from: string; // earliest day allowed
  suggest: string; // the day the app picks
  choices: string[]; // Mon–Sat days to tap (suggest first)
  late: boolean; // the suggested day is after HPD's finish date
  note: string;
};

export function noAccessDays(input: { start?: unknown; finish?: unknown; award?: unknown; first?: unknown; today: string; max?: number }): NoAccessDays {
  const max = input.max ?? 6;
  const today = readDay(input.today);
  const award = readDay(input.award);
  const s0 = readDay(input.start);
  const start = Number.isFinite(s0) ? (Number.isFinite(award) ? Math.max(s0, award) : s0) : award;
  const finish = readDay(input.finish);
  const first = readDay(input.first);
  const which = Number.isFinite(first) ? "second" : "first";
  let from = which === "second" ? first + 3 * DAY : Number.isFinite(start) ? start : today;
  if (which === "first" && from > today) from = today; // a start still ahead: only today can be a try now
  const choices: string[] = [];
  for (let d = from; d <= today && choices.length < max; d += DAY) { const day = iso(d); if (!isSunday(day)) choices.push(day); }
  // A 2nd try not due yet: no day to tap; the suggestion is the day it opens.
  const suggest = choices[0] || workDay(iso(which === "second" ? from : today));
  const fin = Number.isFinite(finish) ? iso(finish) : "";
  const late = Boolean(fin) && suggest > fin;
  const win = Number.isFinite(start) ? `HPD start ${dayLabel(iso(start))}${fin ? ` · finish ${dayLabel(fin)}` : ""}` : fin ? `HPD finish ${dayLabel(fin)}` : "";
  const note = which === "first"
    ? `${win ? `${win}. ` : ""}1st try: ${dayLabel(suggest)} (no Sundays).`
    : `1st try ${dayLabel(iso(first))} → 2nd try from ${dayLabel(workDay(iso(first + 3 * DAY)))} (72 hours, no Sundays)${late ? `, after HPD's finish ${dayLabel(fin)}` : ""}.`;
  return { which, start: Number.isFinite(start) ? iso(start) : "", finish: fin, from: iso(from), suggest, choices, late, note };
}
