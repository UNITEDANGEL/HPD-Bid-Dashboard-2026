"use client";

// 🔎 Research a work order (owner, 17 Dec: "push the button, research all the contact we can find for the work order in the
// email, because everything is in there, and from there we can start to update the job"): every email naming the job,
// sent or received, newest first, with who / when / what it says. Read-only; a tap opens the thread in the app.
import { useEffect, useState } from "react";

type Found = { id: string; threadId: string; at: string; from: string; to: string; subject: string; preview: string; sent: boolean };

const who = (s: string) => String(s || "").replace(/<[^>]*>/g, "").replace(/"/g, "").trim() || "someone";
const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", year: "2-digit" });
};

export default function JobResearch({ omo, onOpenThread }: { omo: string; onOpenThread: (threadId: string, title: string) => void }) {
  const [state, setState] = useState<{ busy: boolean; error: string; emails: Found[] | null }>({ busy: true, error: "", emails: null });
  const [all, setAll] = useState(false);
  useEffect(() => {
    let live = true;
    setState({ busy: true, error: "", emails: null });
    fetch("/api/drive/hpd-research", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ omo }) })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!live) return;
        if (!r.ok) setState({ busy: false, error: String(j?.error || `Couldn't search your email (HTTP ${r.status}).`), emails: null });
        else setState({ busy: false, error: "", emails: Array.isArray(j?.emails) ? j.emails : [] });
      })
      .catch(() => { if (live) setState({ busy: false, error: "No connection: try again in a moment.", emails: null }); });
    return () => { live = false; };
  }, [omo]);
  const emails = state.emails || [];
  const shown = all ? emails : emails.slice(0, 6);
  const fromHpd = emails.filter((e) => /@hpd\.nyc\.gov/i.test(e.from)).length;
  const sent = emails.filter((e) => e.sent).length;
  return (
    <section className="fc-research" data-hpd-smoke="fc-research">
      <b className="fc-research-head">📧 Every email about {omo}</b>
      {state.busy ? <p className="fc-research-note"><span className="hpd-spin" aria-hidden="true" /> Searching your email for {omo}…</p>
        : state.error ? <p className="fc-research-note is-error" data-hpd-smoke="fc-research-error">{state.error}</p>
        : !emails.length ? <p className="fc-research-note" data-hpd-smoke="fc-research-none">No email names {omo}.</p>
        : (
          <>
            <p className="fc-research-sum" data-hpd-smoke="fc-research-sum"><b>{emails.length}</b> email{emails.length === 1 ? "" : "s"} · <b>{fromHpd}</b> from HPD · <b>{sent}</b> you sent{emails[0] ? ` · newest ${when(emails[0].at)}` : ""}</p>
            <ol className="fc-research-list">
              {shown.map((e) => (
                <li key={e.id} className={e.sent ? "is-sent" : /@hpd\.nyc\.gov/i.test(e.from) ? "is-hpd" : ""}>
                  <button type="button" data-hpd-smoke="fc-research-email" onClick={() => onOpenThread(e.threadId, `${omo}: ${e.subject}`)}>
                    <span className="fc-research-top"><b>{e.sent ? `📤 You → ${who(e.to).split(",")[0]}` : `📨 ${who(e.from)}`}</b><em>{when(e.at)}</em></span>
                    <span className="fc-research-subj">{e.subject || "(no subject)"}</span>
                    {e.preview ? <small>{e.preview}</small> : null}
                  </button>
                </li>
              ))}
            </ol>
            {emails.length > 6 ? <button type="button" className="fc-research-more" onClick={() => setAll((v) => !v)}>{all ? "Show fewer" : `Show all ${emails.length}`}</button> : null}
          </>
        )}
    </section>
  );
}
