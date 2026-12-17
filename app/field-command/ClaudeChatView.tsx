"use client";
// 💬 Chat with Claude, the Claude-app look (owner, 10 Dec: "i want better interface like this one with claude from my app"):
// one stream oldest at the top and newest at the bottom, your messages on the right, Claude's answer on the left in plain
// text, Claude's in-between progress notes folded into one "› N steps" line, a spinning star while Claude works, and the
// writing box at the bottom with ＋ (picture, screen video, something's not working), 🎤 and ↑ send.
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { findSameRequest, taskLine, taskTitle } from "../../lib/request-match";

export type ChatThread = {
  id: string; at: string; text: string; status: string;
  updates: { at: string; text: string }[]; steps: { text: string; done: boolean }[];
  workingAt: string; now: { at: string; text: string } | null;
  answers: { at: string; text: string }[]; tryAt: string; ok: string;
};

type Item = { at: string; you: boolean; text: string; first: boolean };
type Run = { you: boolean; item: Item; items: Item[] };

const WORKING_MS = 30 * 60000;
export const threadWorking = (th: ChatThread, now = Date.now()) => th.status !== "Done" && Boolean(th.workingAt) && now - Date.parse(th.workingAt) < WORKING_MS;
const lastAt = (th: ChatThread) => [th.at, ...th.updates.map((u) => u.at), ...th.answers.map((a) => a.at), th.workingAt || ""].sort().slice(-1)[0] || th.at;
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const dayLabel = (iso: string) => {
  const d = new Date(iso); const t = new Date();
  const y = new Date(t); y.setDate(t.getDate() - 1);
  if (d.toDateString() === t.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-US", { weekday: "short", month: "numeric", day: "numeric" });
};
const spanMin = (a: string, b: string) => { const m = Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 60000)); return m < 60 ? `${m} min` : `${Math.round(m / 6) / 10} h`; };
const isIdea = (s: string) => /^💡/.test(s);
const clean = (s: string) => s.replace(/^\((?:auto upgrade|idea|recommend)\)\s*/, "");

// Your message, your answers and Claude's notes in time order; Claude's notes in a row become one run.
export function chatRuns(th: ChatThread): Run[] {
  const items: Item[] = [
    { at: th.at, you: true, text: th.text, first: true },
    ...th.answers.map((a) => ({ at: a.at, you: true, text: a.text, first: false })),
    ...th.updates.map((u) => ({ at: u.at, you: false, text: u.text, first: false })),
  ].filter((m) => m.at && m.text).sort((a, b) => a.at.localeCompare(b.at) || (a.you === b.you ? 0 : a.you ? -1 : 1));
  const runs: Run[] = [];
  for (const it of items) {
    const last = runs[runs.length - 1];
    if (it.you) runs.push({ you: true, item: it, items: [it] });
    else if (last && !last.you) last.items.push(it);
    else runs.push({ you: false, item: it, items: [it] });
  }
  return runs;
}

const Spark = () => <svg className="cc-spark" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8z" /></svg>;

export default function ClaudeChatView(props: {
  threads: ChatThread[];
  repliesSeen: string;
  status: { tone: "work" | "on" | "off"; text: string };
  endRef: RefObject<HTMLDivElement | null>;
  onSend: (text: string, replyTo: ChatThread | null) => Promise<void>;
  onYes: (th: ChatThread, text: string) => void;
  onBroken: (note: string) => Promise<boolean>;
  onPickVideo: () => void;
  video: { name: string; mb: number } | null;
  onClearVideo: () => void;
  shot: ReactNode;
  hasShot: boolean;
  notes: string[];
  recs?: { id: string; icon: string; title: string; why: string; sent: boolean }[];
  onRec?: (id: string, how: "do" | "skip") => void;
}) {
  const { threads, repliesSeen, status, endRef } = props;
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState("");
  const [sending, setSending] = useState(false);
  const [plus, setPlus] = useState(false);
  const [shotOpen, setShotOpen] = useState(false);
  const [listening, setListening] = useState(false);
  // 🧠 Already on the list (owner, 15 Dec: "if something duplicate comes up, say we're already doing this"): the task a new
  // message repeats, shown before it is sent.
  const [same, setSame] = useState<ChatThread | null>(null);
  const taRef = useRef<HTMLTextAreaElement | null>(null);
  // 17 Dec (owner: "Chat should not be scrolling"): no small scroll box; the newest 8 talks, older ones one tap away.
  const [shown, setShown] = useState(8);
  const sorted = useMemo(() => [...threads].sort((a, b) => lastAt(a).localeCompare(lastAt(b))), [threads]);
  const ordered = sorted.slice(-shown);
  const older = sorted.length - ordered.length;
  const replyTh = threads.find((t) => t.id === replyTo) || null;
  const canTalk = typeof window !== "undefined" && Boolean((window as unknown as { webkitSpeechRecognition?: unknown; SpeechRecognition?: unknown }).webkitSpeechRecognition || (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition);

  useEffect(() => { const ta = taRef.current; if (!ta) return; ta.style.height = "auto"; ta.style.height = `${Math.min(ta.scrollHeight, 140)}px`; }, [draft]);

  const focusBox = () => window.setTimeout(() => taRef.current?.focus(), 50);
  const send = async (how: "check" | "new" | "add" = "check") => {
    const v = draft.trim();
    if ((!v && !props.video) || sending) return;
    const repeat = how === "check" && !replyTh && v ? findSameRequest(v, threads)?.task || null : null;
    if (repeat) { setSame(repeat); return; }
    const to = how === "add" && same ? same : replyTh;
    setSame(null);
    setSending(true);
    try { await props.onSend(v, to); setDraft(""); setReplyTo(""); setShotOpen(false); } finally { setSending(false); }
    window.setTimeout(() => endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" }), 300);
  };
  const talk = () => {
    const W = window as unknown as { webkitSpeechRecognition?: new () => SpeechLike; SpeechRecognition?: new () => SpeechLike };
    const R = W.SpeechRecognition || W.webkitSpeechRecognition;
    if (!R) return;
    const r = new R(); r.lang = "en-US"; r.interimResults = false;
    r.onresult = (e) => { const t = e.results?.[0]?.[0]?.transcript || ""; if (t) setDraft((d) => (d ? `${d} ${t}` : t)); };
    r.onend = () => setListening(false);
    setListening(true); r.start();
  };

  let lastDay = "";
  return (
    <div className="cc" data-hpd-smoke="fc-chat">
      <p className={`cc-status is-${status.tone}`} data-hpd-smoke="fc-chat-status"><i aria-hidden="true" />{status.text}</p>
      <div className="cc-stream" data-hpd-smoke="fc-chat-stream">
        {older > 0 ? <button type="button" className="cc-older" data-hpd-smoke="fc-chat-older" onClick={() => setShown((n) => n + 10)}>⬆ Show older ({older})</button> : null}
        {!ordered.length ? <p className="cc-empty">Write to Claude below: a change, a question, an idea.</p> : null}
        {ordered.map((th) => {
          const runs = chatRuns(th);
          const working = threadWorking(th);
          const lastClaude = [...runs].reverse().find((r) => !r.you) ;
          return (
            <div key={th.id} className="cc-thread" data-id={th.id}>
              {runs.map((r, ri) => {
                const at = r.you ? r.item.at : r.items[0].at;
                const day = dayLabel(at);
                const sep = day !== lastDay ? <div className="cc-day">{day}</div> : null;
                lastDay = day;
                if (r.you) return (
                  <div key={ri}>{sep}
                    <div className="cc-me" data-hpd-smoke="fc-chat-you">
                      <p>{clean(r.item.text)}</p>
                      <small>{time(r.item.at)}{r.item.first ? <span className={`cc-chip is-${th.status === "Done" ? "done" : working ? "work" : th.status === "Waiting for you" ? "ask" : "seen"}`}>{th.status === "Done" ? "✅ Done" : working ? "⏳ Working" : th.status === "Waiting for you" ? "❓ Needs your answer" : th.updates.length ? "✓ Seen" : "Sent"}</span> : null}</small>
                    </div>
                  </div>
                );
                const steps = r.items.slice(0, -1);
                const answer = r.items[r.items.length - 1];
                const isLast = r === lastClaude;
                const fresh = r.items.some((x) => x.at > repliesSeen);
                // While Claude still works, the newest note is a step too (it is not the answer yet).
                const allSteps = isLast && working ? r.items : steps;
                const shown = isLast && working ? null : answer;
                return (
                  <div key={ri}>{sep}
                    <div className={`cc-cl${fresh ? " is-new" : ""}${shown && isIdea(shown.text) ? " is-recommend" : ""}`} data-hpd-smoke="fc-chat-claude">
                      <span className="cc-av" aria-hidden="true">👷</span>
                      <div className="cc-body">
                        <small>🤖 Claude · {time(answer.at)}{fresh ? <b className="cc-new"> · new</b> : null}</small>
                        {allSteps.length ? (
                          <details className="cc-steps" data-hpd-smoke="fc-chat-steps" open={isLast && working}>
                            <summary><span className="cc-ar">›</span> {allSteps.length} step{allSteps.length === 1 ? "" : "s"}{isLast && working ? " so far" : ` · ${spanMin(allSteps[0].at, answer.at)}`}</summary>
                            <ol>{allSteps.map((x) => <li key={x.at}>{x.text}</li>)}</ol>
                          </details>
                        ) : null}
                        {shown ? <p>{shown.text.replace(/^💡\s*/, "")}</p> : null}
                        {shown ? (
                          <div className="cc-acts">
                            {th.status === "Done" && th.tryAt && isLast ? <a className="cc-go" href={th.tryAt} data-hpd-smoke="fc-chat-try">▶ Try it</a> : null}
                            {isIdea(shown.text) && !th.answers.some((a) => a.at > shown.at) ? <button type="button" className="cc-go" data-hpd-smoke="fc-chat-yes" onClick={() => props.onYes(th, `👍 Yes, do it: ${shown.text.replace(/^💡\s*/, "").split(String.fromCharCode(10))[0].slice(0, 160)}`)}>👍 Yes, do it</button> : null}
                            <button type="button" data-hpd-smoke="fc-chat-reply" onClick={() => { setReplyTo(th.id); focusBox(); }}>↩ Reply</button>
                            {th.status === "Done" && isLast ? <button type="button" data-hpd-smoke="fc-chat-notright" onClick={() => { setReplyTo(th.id); setDraft("Not right: "); focusBox(); }}>👎 Not right</button> : null}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
              {working ? (() => {
                // 🔴 17 Dec (owner: "I should see it live as this is happening ... make it bigger and more interactive"): a big
                // live card while Claude works: pulsing light, how long, a progress bar, every step ticked off, and what's
                // happening right now.
                const total = th.steps.length, done = th.steps.filter((x) => x.done).length;
                const cur = th.steps.findIndex((x) => !x.done);
                const mins = Math.max(0, Math.round((Date.now() - Date.parse(th.at)) / 60000));
                return (
                  <div className="cc-live" data-hpd-smoke="fc-chat-typing" role="status">
                    <div className="cc-live-head"><i className="cc-live-dot" aria-hidden="true" /><b>Claude is working on it</b><small>{mins < 1 ? "just started" : mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60} min`}</small></div>
                    {total ? (
                      <>
                        <div className="cc-live-bar" data-hpd-smoke="fc-chat-live-bar" aria-label={`${done} of ${total} steps done`}><span style={{ width: `${Math.round((Math.max(done, 0.35) / total) * 100)}%` }} /></div>
                        <ol className="cc-live-steps" data-hpd-smoke="fc-chat-live-steps">
                          {th.steps.map((x, i) => <li key={i} className={x.done ? "is-done" : i === cur ? "is-now" : ""}><span aria-hidden="true">{x.done ? "✓" : i === cur ? "" : i + 1}</span>{x.text}</li>)}
                        </ol>
                      </>
                    ) : null}
                    <p className="cc-think"><Spark /><span className="cc-shimmer">Now: {th.now?.text || th.steps.find((x) => !x.done)?.text || "Working on it"}…</span></p>
                  </div>
                );
              })() : null}
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      {/* ✨ 15 Dec (owner: "we need a recommendation box in the Claude ... I like your recommendation"): what I think should
          come next, as cards you swipe; one tap sends it, no typing and no questions back. */}
      {!draft && props.recs?.length ? (
        <section className="cc-recs" data-hpd-smoke="fc-chat-recs" aria-label="Recommended upgrades">
          <header><Spark /><b>Recommended</b><small>{props.recs.filter((r) => !r.sent).length} to pick · swipe</small></header>
          <div className="cc-recs-row">
            {props.recs.map((r) => (
              <article key={r.id} className={`cc-rec${r.sent ? " is-sent" : ""}`} data-hpd-smoke="fc-chat-rec" data-id={r.id}>
                <span className="cc-rec-icon" aria-hidden="true">{r.icon}</span>
                <b>{r.title}</b>
                <p>{r.why}</p>
                {r.sent ? <small className="cc-rec-sent" data-hpd-smoke="fc-chat-rec-sent">✓ On my list</small> : (
                  <div className="cc-rec-do">
                    <button type="button" className="cc-rec-yes" data-hpd-smoke="fc-chat-rec-do" onClick={() => props.onRec?.(r.id, "do")}>Do it</button>
                    <button type="button" className="cc-rec-no" data-hpd-smoke="fc-chat-rec-skip" aria-label={`Not now: ${r.title}`} onClick={() => props.onRec?.(r.id, "skip")}>Not now</button>
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {!draft && !replyTh ? (
        <div className="cc-sugg" data-hpd-smoke="fc-chat-sugg">
          {["🔤 Make the text bigger", "🚀 Keep upgrading the app", "❓ What changed today?"].map((s) => (
            <button key={s} type="button" onClick={() => { setDraft(s.slice(s.indexOf(" ") + 1)); focusBox(); }}>{s}</button>
          ))}
          <button type="button" data-hpd-smoke="fc-chat-sugg-broken" onClick={() => void props.onBroken("")}>🐞 Something&apos;s broken</button>
        </div>
      ) : null}

      <form className="cc-comp" data-hpd-smoke="fc-chat-box" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        {plus ? (
          <div className="cc-plus" data-hpd-smoke="fc-chat-plus-menu">
            <button type="button" data-hpd-smoke="fc-chat-plus-picture" onClick={() => { setShotOpen(true); setPlus(false); }}><span>📷</span><b>Picture of the app<small>Show me what to change</small></b></button>
            <button type="button" data-hpd-smoke="fc-chat-plus-video" onClick={() => { props.onPickVideo(); setPlus(false); }}><span>🎥</span><b>Screen video with your voice<small>Record, talk, then pick it here</small></b></button>
            <button type="button" data-hpd-smoke="fc-chat-plus-broken" onClick={() => { setPlus(false); void props.onBroken(draft).then((ok) => { if (ok) setDraft(""); }); }}><span>🐞</span><b>Something&apos;s not working<small>Sends your last taps so I see what broke</small></b></button>
          </div>
        ) : null}
        {same && draft.trim() ? (() => { const l = taskLine(same); return (
          <div className="cc-same" data-hpd-smoke="fc-chat-same" role="status">
            <b>🧠 Already on my list</b>
            <p>&ldquo;{taskTitle(same.text).slice(0, 90)}&rdquo;</p>
            <small className={`is-${l.tone}`}>{l.icon} {l.line}</small>
            <div className="cc-same-do">
              <button type="button" className="cc-rec-yes" data-hpd-smoke="fc-chat-same-add" onClick={() => void send("add")}>Add to that one</button>
              <button type="button" className="cc-rec-no" data-hpd-smoke="fc-chat-same-new" onClick={() => void send("new")}>Send as new</button>
            </div>
          </div>
        ); })() : null}
        <div className="cc-box">
          {replyTh ? <small className="cc-replying" data-hpd-smoke="fc-chat-replying">↩ Answering: {clean(replyTh.text).slice(0, 50)}{replyTh.text.length > 50 ? "…" : ""} <button type="button" aria-label="Cancel the reply" onClick={() => setReplyTo("")}>✕</button></small> : null}
          <div className={shotOpen || props.hasShot ? "cc-shot" : "cc-shot is-hidden"}>{props.shot}</div>
          {props.video ? <small className="cc-att" data-hpd-smoke="fc-ask-change-video-picked">🎥 {props.video.name} · {props.video.mb} MB <button type="button" aria-label="Remove the video" onClick={props.onClearVideo}>✕</button></small> : null}
          <textarea ref={taRef} rows={1} data-hpd-smoke="fc-chat-input" aria-label="Message to Claude" placeholder={replyTh ? "Your answer…" : "Reply to Claude…"} value={draft} onChange={(e) => { setDraft(e.target.value); setSame(null); }} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && window.matchMedia("(pointer: fine)").matches) { e.preventDefault(); void send(); } }} />
          <div className="cc-row">
            <button type="button" className="cc-rnd" aria-label="Add a picture, video or report" aria-expanded={plus} data-hpd-smoke="fc-chat-plus" onClick={() => setPlus((v) => !v)}>＋</button>
            <span className="cc-sp" />
            {canTalk ? <button type="button" className={`cc-rnd${listening ? " is-on" : ""}`} aria-label="Talk" data-hpd-smoke="fc-chat-mic" onClick={talk}>🎤</button> : null}
            <button type="submit" className="cc-rnd cc-send" aria-label="Send" data-hpd-smoke="fc-chat-send" disabled={(!draft.trim() && !props.video) || sending}>{sending ? "…" : "↑"}</button>
          </div>
        </div>
        {props.notes.filter(Boolean).map((n) => <p key={n} className="cc-note" role="status">{n}</p>)}
      </form>
    </div>
  );
}

type SpeechLike = { lang: string; interimResults: boolean; start: () => void; onresult: ((e: { results?: { [i: number]: { [j: number]: { transcript?: string } } } }) => void) | null; onend: (() => void) | null };
