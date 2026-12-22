// 📅 22 Dec (owner: "on the worker job card we might want to save the appointment also ... I need the calendar ... that's good
// for the notes"): the worker picks the day and time on his page. It goes as one chat line (with his note); the server puts
// only the day, time and state on the job's shared entry; the owner's app saves it once as the job's appointment.
import { appointmentLabel, appointmentPatch, type Appointment } from "./appointments";

export type WorkerAppt = { date: string; start: string; end: string; state: "confirmed" | "requested" | "cancelled"; note: string };
const WORDS = { confirmed: "confirmed", requested: "asked, waiting for an answer", cancelled: "cancelled" } as const;
const clean = (v: string) => String(v || "").replace(/\s+/g, " ").trim().slice(0, 200);
const at = (t: string) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
const to24 = (t: string) => { const m = /^(\d{1,2}):(\d\d) (AM|PM)$/.exec(t); return m ? `${String((Number(m[1]) % 12) + (m[3] === "PM" ? 12 : 0)).padStart(2, "0")}:${m[2]}` : ""; };

// "📅 HPD job ER00108 · Appointment confirmed: Thu 12/24/2026, 10:00 AM to 11:00 AM. Note: call before"
export function workerApptText(id: string, a: WorkerAppt) {
  const [y, m, d] = a.date.split("-").map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
  const note = clean(a.note);
  return `📅 HPD job ${id} · Appointment ${WORDS[a.state]}: ${day} ${String(m).padStart(2, "0")}/${String(d).padStart(2, "0")}/${y}, ${at(a.start)} to ${at(a.end)}.${note ? ` Note: ${note}` : ""}`;
}
export function workerApptOf(text: string): WorkerAppt | null {
  const m = /^📅 HPD job \S+ · Appointment (confirmed|asked, waiting for an answer|cancelled): \w{3} (\d\d)\/(\d\d)\/(\d{4}), (\d{1,2}:\d\d [AP]M) to (\d{1,2}:\d\d [AP]M)\.(?: Note: (.*))?$/u.exec(String(text || "").trim());
  if (!m) return null;
  return { date: `${m[4]}-${m[2]}-${m[3]}`, start: to24(m[5]), end: to24(m[6]), state: m[1] === "confirmed" ? "confirmed" : m[1] === "cancelled" ? "cancelled" : "requested", note: m[7] || "" };
}
export const workerNoteText = (id: string, note: string) => `📝 HPD job ${id} · Note: ${clean(note)}`;
export const apptLabel = (a: WorkerAppt) => appointmentLabel(a as unknown as Appointment);
// One hour, never past midnight.
export const hourLater = (t: string) => { const [h, m] = t.split(":").map(Number); return h >= 23 ? "23:59" : `${String(h + 1).padStart(2, "0")}:${String(m).padStart(2, "0")}`; };

// The owner's side: the stamp ("2026-12-24 10:00-11:00 confirmed") not saved yet on the job, as the patch to save once.
export function pendingWorkerAppt(job: Record<string, unknown>) {
  const stamp = String(job.WorkerAppt || ""), when = String(job.WorkerApptAt || "");
  const m = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d)-(\d\d:\d\d) (confirmed|requested|cancelled)$/.exec(stamp);
  if (!m || !Number.isFinite(Date.parse(when)) || String(job.WorkerApptApplied || "") === when) return null;
  const had = job.Appointment as Appointment | undefined;
  const appt: Appointment = { date: m[1], start: m[2], end: m[3], state: m[4] as Appointment["state"], contact: had?.contact || "Tenant", phone: had?.phone || "", note: "Set by your worker (his note is in the job's chat).", reminder: 60 };
  let patch: Record<string, unknown> = { WorkerApptApplied: when };
  try { patch = { ...appointmentPatch(job, appt, when), ...patch }; } catch { /* a day already past: only marked as seen */ }
  return { at: when, appt, patch };
}
