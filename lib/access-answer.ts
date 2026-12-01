// 🌙 The tenant's answer to the night-before text (1 Dec idea 2): "yes" / "no", or null (anything else stays a normal
// reply). Spanish "sí" counts as yes.
export function accessAnswer(body: string): "yes" | "no" | null {
  const t = String(body || "").trim().toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  if (/^(yes|y|yeah|yep|ok|okay|si|sure|confirmed?)\b/.test(t)) return "yes";
  if (/^(no|n|nope|not home|nobody|no one|cant|can t|cancel)\b/.test(t)) return "no";
  return null;
}
// What the job card and the map pin say: only for the appointment the text asked about, while it's still ahead.
export function accessAnswerLine(rec: Record<string, unknown>, today: string): { answer: "yes" | "no" | "waiting"; text: string; tag: string } | null {
  const forDay = String(rec.NightTextFor || "");
  if (!forDay || forDay < today) return null;
  const a = String(rec.AccessAnswer || "");
  const when = new Date(`${forDay}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "numeric", day: "numeric" });
  if (a === "yes") return { answer: "yes", text: `🌙 The tenant answered YES: someone will be home ${when}.`, tag: "✅ home" };
  if (a === "no") return { answer: "no", text: `🌙 The tenant answered NO: nobody home ${when}. Move the visit before your worker drives there.`, tag: "⛔ not home" };
  return { answer: "waiting", text: `🌙 Asked the tenant about ${when} (reply YES / NO): no answer yet.`, tag: "" };
}
