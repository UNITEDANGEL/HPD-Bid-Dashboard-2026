"use client";

// 📩 Notices, the first screen (owner's pick C + A, 25 Dec: "i want a better notices" → "start with the notices"): four
// big boxes (Answer HPD now / Fix and get paid / Read messages / Waiting on HPD) and the most urgent one with "Do it".
// Answer HPD now goes through them one at a time (NoticeWalk). The map and the full lists stay one tap away.
import { useState } from "react";
import type { BoardRow } from "../../lib/notice-board";
import { walkBadge } from "./NoticeWalk";

export type NoticeTodo = { todo: BoardRow[]; again: BoardRow[]; waiting: BoardRow[] };

type Props = NoticeTodo & {
  loading: boolean; signedOut: boolean; fixCount: number; held: string; messageCount: number;
  addressOf: (omo: string) => string;
  onAnswer: () => void; onAgain: () => void; onFix: () => void; onMessages: () => void; onJob: (omo: string) => void;
  onMap: () => void; onLists: () => void; onClose: () => void;
};

export default function NoticesHome({ todo, again, waiting, loading, signedOut, fixCount, held, messageCount, addressOf, onAnswer, onAgain, onFix, onMessages, onJob, onMap, onLists, onClose }: Props) {
  const [showWaiting, setShowWaiting] = useState(false);
  const top = todo[0];
  // Answered by email but the affidavit / invoice never went: HPD still waits for it.
  const noPaper = (r: BoardRow) => !r.steps.sent.done && !r.filed;
  const owed = waiting.filter(noPaper).length;
  const n = (x: number) => (loading ? "…" : x || "✓");
  const day = (iso: string) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "numeric", day: "numeric" }) : "");
  return (
    <section className="fc-nhome" role="dialog" aria-label="Notices" data-hpd-smoke="fc-nhome">
      <header>
        <h2>Notices</h2>
        <button type="button" aria-label="Close" data-hpd-smoke="fc-nhome-close" onClick={onClose}>✕</button>
      </header>
      <button type="button" className="fc-nbox is-answer" data-hpd-smoke="fc-nhome-answer" disabled={!todo.length} onClick={onAnswer}>
        <span aria-hidden="true">✉️</span><b>Answer HPD now<small>24 and 72 hour notices, missing papers</small></b><em>{n(todo.length)}</em>
      </button>
      {again.length ? (
        <button type="button" className="fc-nbox is-again" data-hpd-smoke="fc-nhome-again" onClick={onAgain}>
          <span aria-hidden="true">🔁</span><b>Asked again<small>Marked sent or done, HPD wrote after that</small></b><em>{again.length}</em>
        </button>
      ) : null}
      <button type="button" className="fc-nbox is-fix" data-hpd-smoke="fc-nhome-fix" onClick={onFix}>
        <span aria-hidden="true">💵</span><b>Fix and get paid<small>Rejected and corrections{held ? ` · ${held} held` : ""}</small></b><em>{n(fixCount)}</em>
      </button>
      <button type="button" className="fc-nbox is-read" data-hpd-smoke="fc-nhome-messages" onClick={onMessages}>
        <span aria-hidden="true">💬</span><b>Read messages<small>{signedOut ? "Sign in with Google to see them" : "HPD wrote to you"}</small></b><em>{signedOut ? "?" : n(messageCount)}</em>
      </button>
      <button type="button" className="fc-nbox is-wait" data-hpd-smoke="fc-nhome-waiting" aria-expanded={showWaiting} disabled={!waiting.length} onClick={() => setShowWaiting((v) => !v)}>
        <span aria-hidden="true">⏳</span><b>Waiting on HPD{owed ? <small className="is-owed">You answered. {owed} still need{owed === 1 ? "s" : ""} the paperwork</small> : <small>You answered, nothing to do</small>}</b><em>{loading ? "…" : waiting.length}</em>
      </button>
      {showWaiting ? (
        <ul data-hpd-smoke="fc-nhome-waiting-list">
          {waiting.map((r) => (
            <li key={r.key}><button type="button" onClick={() => onJob(r.omo)}><b>{r.omo}</b> {addressOf(r.omo)}<small>{r.lastMineAt || r.steps.sent.at ? `You answered ${day(r.lastMineAt || r.steps.sent.at)}` : "Answered"}{noPaper(r) ? <em> · paperwork not sent yet</em> : null}</small></button></li>
          ))}
        </ul>
      ) : null}
      {top ? (
        <>
          <h3>Most urgent</h3>
          <div className="fc-nhome-top" data-hpd-smoke="fc-nhome-top" data-omo={top.omo}>
            <i>{top.kind === "docs" ? "📎" : `${top.hours}h`}</i>
            <b>{top.omo} · {walkBadge(top)}<small>{addressOf(top.omo)}</small></b>
            <button type="button" data-hpd-smoke="fc-nhome-do" onClick={onAnswer}>Do it ›</button>
          </div>
        </>
      ) : null}
      <footer>
        <button type="button" data-hpd-smoke="fc-nhome-map" onClick={onMap}>🗺 See them on the map</button>
        <button type="button" data-hpd-smoke="fc-nhome-lists" onClick={onLists}>📋 All lists</button>
      </footer>
    </section>
  );
}
