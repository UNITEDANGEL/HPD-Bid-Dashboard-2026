"use client";
// 📅 The appointment and the notes on the worker's job card (owner, 22 Dec): a month calendar, the hours, what the tenant
// said, and a note. Saved = the boss's job card has it too. The tenant only gets a text if the worker taps Send himself.
import { useEffect, useState } from "react";
import { appointmentCalendarHref, nyToday, validateAppointment, type Appointment } from "../../lib/appointments";
import { apptLabel, hourLater, workerApptOf, workerApptText, workerNoteText, type WorkerAppt } from "../../lib/worker-appt";
import { smsHref } from "../../lib/tenant-text";

const HOURS = ["08:00", "09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00"];
const NOTES = ["Call before coming", "Ring the bell", "The super opens", "Dog in the apartment"];
const short = (t: string) => { const h = Number(t.slice(0, 2)); return `${((h + 11) % 12) + 1} ${h < 12 ? "AM" : "PM"}`; };

export function WorkerAppointment({ id, address, tenantPhone, chat, send, t, lang }: { id: string; address: string; tenantPhone?: string; chat: { at: string; from: string; text: string }[]; send: (text: string) => Promise<boolean>; t: (s: string) => string; lang: string }) {
  const keep = `hpd-worker-appt-${id}`;
  const [mine, setMine] = useState<{ at: string; a: WorkerAppt } | null>(null);
  const [open, setOpen] = useState(false);
  const [today, setToday] = useState("");
  const [month, setMonth] = useState("");
  const [date, setDate] = useState("");
  const [start, setStart] = useState("10:00");
  const [state, setState] = useState<WorkerAppt["state"]>("confirmed");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    const d = nyToday(); setToday(d); setMonth(d.slice(0, 7));
    try { const o = JSON.parse(localStorage.getItem(keep) || "null"); if (o?.a?.date) setMine(o); } catch { /* private mode */ }
  }, [keep]);
  // The newest of: the job's chat, and what this phone saved (no signal yet).
  const fromChat = chat.filter((m) => m.from === "worker").map((m) => ({ at: m.at, a: workerApptOf(m.text) })).filter((x): x is { at: string; a: WorkerAppt } => Boolean(x.a)).sort((x, y) => x.at.localeCompare(y.at)).pop() || null;
  const last = mine && (!fromChat || mine.at > fromChat.at) ? mine : fromChat;
  const saved = last && last.a.state !== "cancelled" ? last.a : null;
  const notes = chat.filter((m) => m.from === "worker" && m.text.startsWith(`📝 HPD job ${id} · Note: `)).slice(-3).map((m) => m.text.split(" · Note: ").slice(1).join(" · Note: "));

  const loc = lang === "es" ? "es-US" : "en-US";
  const [y, m] = (month || "2026-01").split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const move = (n: number) => { const d = new Date(Date.UTC(y, m - 1 + n, 1)); setMonth(d.toISOString().slice(0, 7)); };
  const show = () => { if (saved) { setDate(saved.date); setMonth(saved.date.slice(0, 7)); setStart(saved.start); setState(saved.state); setNote(saved.note); } setMsg(""); setOpen(true); };

  async function store(a: WorkerAppt, done: string) {
    setBusy(true); setMsg("");
    const ok = await send(workerApptText(id, a));
    setBusy(false);
    if (!ok) { setMsg(t("Not sent: no signal? Tap again.")); return; }
    const row = { at: new Date().toISOString(), a };
    setMine(row); try { localStorage.setItem(keep, JSON.stringify(row)); } catch { /* private mode */ }
    setOpen(false); setMsg(done);
  }
  async function save() {
    const a: WorkerAppt = { date, start, end: hourLater(start), state, note: note.trim() };
    if (!date) { setMsg(t("Tap a day on the calendar first.")); return; }
    try { validateAppointment({ ...a, contact: "Tenant", phone: "", reminder: 60 } as Appointment); } catch { setMsg(t("Pick today or a later day, and a time.")); return; }
    await store(a, t("✅ Appointment saved. Your boss sees it on the job."));
  }
  async function noteOnly() {
    if (!note.trim()) { setMsg(t("Write the note first.")); return; }
    setBusy(true); setMsg("");
    const ok = await send(workerNoteText(id, note));
    setBusy(false);
    if (!ok) { setMsg(t("Not sent: no signal? Tap again.")); return; }
    setNote(""); setOpen(false); setMsg(t("✅ Note saved. Your boss sees it on the job."));
  }
  const calendar = saved && typeof window !== "undefined" ? appointmentCalendarHref(id, address, { ...saved, contact: "Tenant", phone: "", note: "", reminder: 60 } as Appointment, window.location.origin) : "";
  const words = saved ? `Hello, about the NYC HPD repair at ${address}: your appointment is ${apptLabel(saved)}. Please reply YES to confirm.` : "";

  return (
    <section className="wj-appt" data-hpd-smoke="worker-appt" data-state={saved?.state || "none"}>
      {saved && !open ? (
        <div className="wj-appt-saved" data-hpd-smoke="worker-appt-saved">
          <small>{t(saved.state === "confirmed" ? "📅 Appointment · the tenant said yes" : "📅 Appointment · waiting for the tenant's answer")}</small>
          <b>{apptLabel(saved)}</b>
          {saved.note ? <span>📝 {saved.note}</span> : null}
          <div className="wj-appt-row">
            <a href={calendar} data-hpd-smoke="worker-appt-calendar">{t("🔔 Add to my calendar")}</a>
            {tenantPhone ? <a href={smsHref(tenantPhone, words)} data-hpd-smoke="worker-appt-text">{t("💬 Text it to the tenant")}</a> : null}
          </div>
        </div>
      ) : null}
      {!open ? <button type="button" className="wj-appt-open" data-hpd-smoke="worker-appt-open" onClick={show}>{t(saved ? "✏️ Change the appointment or add a note" : "📅 Appointment and notes")}</button> : (
        <div className="wj-appt-form" data-hpd-smoke="worker-appt-form">
          <div className="wj-cal-head">
            <button type="button" aria-label={t("Month before")} disabled={month <= today.slice(0, 7)} onClick={() => move(-1)}>‹</button>
            <b data-hpd-smoke="worker-appt-month">{new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(loc, { month: "long", year: "numeric", timeZone: "UTC" })}</b>
            <button type="button" aria-label={t("Next month")} data-hpd-smoke="worker-appt-next-month" onClick={() => move(1)}>›</button>
          </div>
          <div className="wj-cal">
            {Array.from({ length: 7 }, (_, i) => <i key={`w${i}`}>{new Date(Date.UTC(2026, 1, 1 + i)).toLocaleDateString(loc, { weekday: "short", timeZone: "UTC" }).slice(0, 3)}</i>)}
            {Array.from({ length: first }, (_, i) => <span key={`b${i}`} />)}
            {Array.from({ length: days }, (_, i) => { const d = `${month}-${String(i + 1).padStart(2, "0")}`; return <button key={d} type="button" data-hpd-smoke="worker-appt-day" data-date={d} disabled={d < today} aria-pressed={d === date} className={d === today ? "is-today" : ""} onClick={() => { setDate(d); setMsg(""); }}>{i + 1}</button>; })}
          </div>
          <b className="wj-appt-label">{t("What time?")}</b>
          <div className="wj-hours">{HOURS.map((h) => <button key={h} type="button" data-hpd-smoke="worker-appt-hour" data-hour={h} aria-pressed={h === start} onClick={() => setStart(h)}>{short(h)}</button>)}</div>
          <label className="wj-appt-other">{t("Another time")} <input type="time" value={start} data-hpd-smoke="worker-appt-time" onChange={(e) => { if (e.target.value) setStart(e.target.value); }} /></label>
          <b className="wj-appt-label">{t("What did the tenant say?")}</b>
          <div className="wj-two">
            <button type="button" data-hpd-smoke="worker-appt-yes" aria-pressed={state === "confirmed"} onClick={() => setState("confirmed")}>{t("✅ Yes, that's good")}</button>
            <button type="button" data-hpd-smoke="worker-appt-wait" aria-pressed={state === "requested"} onClick={() => setState("requested")}>{t("⏳ Not sure yet")}</button>
          </div>
          <b className="wj-appt-label">{t("📝 Note")}</b>
          <div className="wj-notes">{NOTES.map((n) => <button key={n} type="button" data-hpd-smoke="worker-appt-chip" onClick={() => setNote((v) => (v.includes(t(n)) ? v : [v.trim(), t(n)].filter(Boolean).join(". ")).slice(0, 200))}>+ {t(n)}</button>)}</div>
          <textarea rows={2} maxLength={200} value={note} data-hpd-smoke="worker-appt-note" placeholder={t("e.g. Home after 3, call first")} onChange={(e) => setNote(e.target.value)} />
          <button type="button" className="wj-appt-save" disabled={busy} data-hpd-smoke="worker-appt-save" onClick={() => void save()}>{busy ? "…" : date ? `${t("📅 Save:")} ${apptLabel({ date, start, end: hourLater(start), state, note })}` : t("📅 Save the appointment")}</button>
          <div className="wj-two">
            <button type="button" disabled={busy} data-hpd-smoke="worker-note-save" onClick={() => void noteOnly()}>{t("📝 Save only the note")}</button>
            <button type="button" onClick={() => { setOpen(false); setMsg(""); }}>{t("✕ Close")}</button>
          </div>
          {saved ? <button type="button" className="wj-appt-cancel" disabled={busy} data-hpd-smoke="worker-appt-cancel" onClick={() => void store({ ...saved, state: "cancelled" }, t("Appointment cancelled. Your boss sees it."))}>{t("Cancel this appointment")}</button> : null}
        </div>
      )}
      {msg ? <p className="wj-appt-msg" role="status" data-hpd-smoke="worker-appt-msg">{msg}</p> : null}
      {notes.length && !open ? <ul className="wj-appt-notes" data-hpd-smoke="worker-notes">{notes.map((n, i) => <li key={i}>📝 {n}</li>)}</ul> : null}
    </section>
  );
}
