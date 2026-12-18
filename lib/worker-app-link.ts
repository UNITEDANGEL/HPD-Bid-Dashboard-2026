// 📲 18 Dec (owner: "give me the worker app so I can download it on the worker's phone"): the WhatsApp message the boss
// sends with the worker's job list link. He opens it, then taps "📲 Put this app on your phone" on his page; the Home
// Screen icon then opens his jobs. No phone number lives here: the worker's WhatsApp number is kept only on the boss's
// phone (localStorage hpd-worker-wa).
import type { Lang } from "./worker-lang";

export function workerAppMessage(link: string, lang: Lang = "en"): string {
  const url = String(link || "").trim();
  return lang === "es"
    ? `Tu app de trabajos HPD: ${url} — ábrela y toca 📲 Pon esta app en tu teléfono.`
    : `Your HPD jobs app: ${url} — open it, then tap 📲 Put this app on your phone.`;
}

// Both languages in one message (the boss doesn't have to pick).
export function workerAppMessageBoth(link: string): string {
  return `${workerAppMessage(link, "en")}\n\n${workerAppMessage(link, "es")}`;
}
