// Voice alerts (owner, 22 Oct: "instead of beeps I want an actual voice: urgent email, message from Lewis, requesting
// documents, new invitation to bid, confirmation of award"): after its tone, the alert is said out loud with the
// phone's own voice (Web Speech). Works while the app is open; a locked phone only plays its notification sound, so
// the phone alert's text carries the same words. iPhone only speaks after a touch, so the first touch primes it.
// Off / on is remembered on this phone.

import { sayTerms } from "./construction-terms";

const KEY = "hpd-voice-off";
const VOICE_KEY = "hpd-voice-name";
const RATE_KEY = "hpd-voice-rate";
let primed = false;

// 🤫 The helper stays quiet until you ask (idea, 14 Nov): it only talks within 2 minutes of your last tap, so a
// chat answer or a button you pressed is said, but an alert or a reminder never makes the phone talk by itself.
// "Let the helper talk by itself" (localStorage hpd-helper-chatty = 1) brings the old behavior back.
const QUIET_WINDOW_MS = 120000;
let lastTap = 0;
if (typeof window !== "undefined") {
  const mark = () => { lastTap = Date.now(); };
  window.addEventListener("pointerdown", mark, { capture: true, passive: true });
  window.addEventListener("keydown", mark, { capture: true, passive: true });
}
export function helperChatty() { try { return localStorage.getItem("hpd-helper-chatty") === "1"; } catch { return false; } }
export function setHelperChatty(on: boolean) { try { if (on) localStorage.setItem("hpd-helper-chatty", "1"); else localStorage.removeItem("hpd-helper-chatty"); } catch { /* private mode */ } }
export function askedRecently(now = Date.now()) { return helperChatty() || now - lastTap < QUIET_WINDOW_MS; }

export function voiceSupported() {
  return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
}
export function voiceOff() {
  try { return localStorage.getItem(KEY) === "1"; } catch { return false; }
}
export function setVoiceOff(off: boolean) {
  try { if (off) localStorage.setItem(KEY, "1"); else localStorage.removeItem(KEY); } catch { /* private mode */ }
}

// The most natural English voice on the phone (27 Oct, "the app should feel premium"): your pick from Phone alerts if
// you made one, else the phone's best: Premium / Enhanced / natural voices first, then the known clear ones; the
// novelty voices (Bells, Zarvox…) never.
export function voiceScore(v: { name: string; lang: string }) {
  if (!/^en/i.test(v.lang)) return -1;
  let n = /^en[-_]US/i.test(v.lang) ? 20 : 5;
  if (/premium/i.test(v.name)) n += 60;
  if (/enhanced|neural|natural|online/i.test(v.name)) n += 40;
  if (/siri/i.test(v.name)) n += 35;
  if (/\b(ava|zoe|evan|nathan|samantha|allison|aria|jenny|guy|google us english)\b/i.test(v.name)) n += 20;
  if (/novelty|whisper|bells|bad news|good news|bahh|bubbles|cellos|jester|organ|trinoids|zarvox|superstar|wobble|boing|albert|fred|junior|ralph|kathy/i.test(v.name)) n -= 80;
  return n;
}
export function englishVoices(): SpeechSynthesisVoice[] {
  if (!voiceSupported()) return [];
  return window.speechSynthesis.getVoices().filter((v) => voiceScore(v) > 0).sort((a, b) => voiceScore(b) - voiceScore(a));
}
// A natural-sounding voice (the iPhone's free Premium / Enhanced downloads, Siri, neural voices).
export const isNaturalVoice = (name: string) => /premium|enhanced|neural|natural|siri/i.test(name);
export function chosenVoiceName() { try { return localStorage.getItem(VOICE_KEY) || ""; } catch { return ""; } }
export function setChosenVoice(name: string) { try { if (name) localStorage.setItem(VOICE_KEY, name); else localStorage.removeItem(VOICE_KEY); } catch { /* private mode */ } }
export function voiceRate() { try { const r = Number(localStorage.getItem(RATE_KEY)); return r >= 0.7 && r <= 1.4 ? r : 1; } catch { return 1; } }
export function setVoiceRate(r: number) { try { localStorage.setItem(RATE_KEY, String(r)); } catch { /* private mode */ } }
// 🌎 Spanish (owner's pick, 4 Nov: "talk to it in Spanish"): the language of what's said, from its words and accents.
export function langOf(text: string): "es" | "en" {
  const t = ` ${String(text || "").toLowerCase()} `;
  if (/[¿¡ñ]/.test(t)) return "es";
  const hits = (t.match(/ (qué|que|cuántos|cuántas|cuantos|cuantas|cuándo|cuando|dónde|donde|tengo|tienes|hoy|mañana|trabajo|trabajos|el|la|los|las|por|para|está|esta|estoy|hay|mis|mi|del|una|uno|cómo|como|semana|ofertas|avisos|necesito|puedo|dime|gracias|sí|ayer|lunes|martes)(?=[ ,.?!])/g) || []).length;
  const words = t.trim().split(/\s+/).length;
  return hits >= 2 && hits / Math.max(1, words) >= 0.2 ? "es" : "en";
}
// 🗣 Said in another language (a hello to the tenant, 4 Nov): the phone's voice for that language, if it has one.
export function speakIn(text: string, lang: string) {
  if (!voiceSupported() || !text) return false;
  try {
    playThroughSilent();
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = synth.getVoices().filter((x) => x.lang.toLowerCase().startsWith(lang.slice(0, 2).toLowerCase())).sort((a, b) => Number(isNaturalVoice(b.name)) - Number(isNaturalVoice(a.name)) || Number(b.lang === lang) - Number(a.lang === lang))[0];
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = lang;
    u.rate = 0.92;
    u.onend = () => setTalking(false); u.onerror = () => setTalking(false);
    setTalking(true);
    synth.speak(u);
    return Boolean(v);
  } catch { return false; }
}

function pickVoice(lang: "es" | "en" = "en") {
  if (lang === "es") {
    const es = window.speechSynthesis.getVoices().filter((v) => /^es/i.test(v.lang)).sort((a, b) => Number(/US|MX/i.test(b.lang)) - Number(/US|MX/i.test(a.lang)));
    if (es[0]) return es[0];
  }
  const all = englishVoices();
  const chosen = chosenVoiceName();
  return (chosen && all.find((v) => v.name === chosen)) || all[0];
}

// 🎙 Three voices to pick from (plan item 17): the 3 best English voices on this phone (natural ones first), each said
// with the same sentence, without saving anything until the owner taps "Use this voice".
export function topVoices(n = 3): SpeechSynthesisVoice[] { return englishVoices().slice(0, n); }
export function sampleVoice(name: string, text: string) {
  if (!voiceSupported() || !name || !text) return false;
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const v = englishVoices().find((x) => x.name === name);
    const u = new SpeechSynthesisUtterance(speechText(text));
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = "en-US";
    u.rate = (v && isNaturalVoice(v.name) ? 0.94 : 0.98) * voiceRate();
    u.onboundary = (e) => { const word = /^[^\s]+/.exec(u.text.slice(e.charIndex || 0))?.[0] || ""; if (word) window.dispatchEvent(new CustomEvent(SPEAK_WORD_EVENT, { detail: { word } })); };
    synth.speak(u);
    return true;
  } catch { return false; }
}

// Said the way a person would (27 Oct): no emoji or bullets, "58°F" -> "58 degrees", "mph" -> "miles per hour".
export function speechText(text: string) {
  // 🔤 Trade shorthand said in full (owner, 30 Nov: "SQFT means square feet"): lib/construction-terms.
  return sayTerms(text)
    .replace(/\p{Extended_Pictographic}|️|‍/gu, "")
    .replace(/^\s*[•·]\s*/gm, "")
    // Said like a person (plan item 14, warmer talk): no symbols read out.
    .replace(/\s*(?:->|→)\s*/g, ", then ").replace(/\s+·\s+/g, ", ").replace(/\s&\s/g, " and ")
    .replace(/\(\+(\d+) more\)/g, "and $1 more").replace(/\be\.g\.\s*/gi, "like ")
    .replace(/(\d+)°\s*F\b/g, "$1 degrees").replace(/(\d+)°/g, "$1 degrees")
    .replace(/\bmph\b/g, "miles per hour").replace(/(\d) ?mi\b/g, "$1 miles").replace(/(\d) ?min\b/g, "$1 minutes")
    .replace(/\s*\n+\s*/g, ". ").replace(/([.!?:])\.\s/g, "$1 ").replace(/\s+/g, " ").trim();
}

// Speaking now or not, for the helper's "Stop talking" button.
let talking = false;
function setTalking(on: boolean) {
  if (talking === on) return;
  talking = on;
  try { window.dispatchEvent(new CustomEvent("hpd-speaking", { detail: on })); } catch { /* old browser */ }
}
export function isSpeaking() { return talking; }
export function stopSpeaking() {
  try { if (voiceSupported()) window.speechSynthesis.cancel(); } catch { /* no voice */ }
  setTalking(false);
}

// On a touch: an empty utterance so later ones are allowed (iPhone).
export function primeVoice() {
  if (primed || !voiceSupported()) return;
  try { const u = new SpeechSynthesisUtterance(" "); u.volume = 0; window.speechSynthesis.speak(u); primed = true; } catch { /* no voice */ }
}

// Say it after the tone (delay ms); a newer alert replaces one still being said.
// The iPhone's silent switch mutes web sounds unless the page says it plays audio like a music app (Safari 16.4+;
// owner, 23 Oct: "I don't hear the sound alert or the voice").
export function playThroughSilent() {
  try { const nav = navigator as unknown as { audioSession?: { type: string } }; if (nav.audioSession && nav.audioSession.type !== "playback") nav.audioSession.type = "playback"; } catch { /* older iPhone */ }
}

// 🚗 Driving mode (3 Nov): only the first sentence or two are said (the whole answer stays on screen).
let brief = false;
export function setBriefSpeech(on: boolean) { brief = on; }
export function briefText(text: string) {
  const parts = speechText(text).split(/(?<=[.!?])\s+/);
  let out = "";
  for (const p of parts) { if (out && `${out} ${p}`.length > 160) break; out = out ? `${out} ${p}` : p; }
  return out.length > 220 ? `${out.slice(0, 217)}…` : out;
}

export const SPEAK_WORD_EVENT = "hpd-speak-word";
// The mouth shape for a word: closed for m / b / p, round for o / u, wide for e / i, open for a.
export type Viseme = "closed" | "mid" | "open" | "wide" | "round";
export function visemesOf(word: string): Viseme[] {
  const w = String(word || "").toLowerCase().replace(/[^a-záéíóúñ]/g, "");
  if (!w) return ["mid"];
  const vowel = (/[aeiouáéíóú]/.exec(w) || [""])[0];
  const shape: Viseme = /[oóuú]/.test(vowel) ? "round" : /[eéiíy]/.test(vowel) ? "wide" : vowel ? "open" : "mid";
  const start: Viseme = /^[mbp]/.test(w) ? "closed" : "mid";
  const end: Viseme = /[mbp]$/.test(w) ? "closed" : "mid";
  return [start, shape, end];
}

// About when the phone will be done saying what it was given (for a queued line's give-up time).
let busyUntil = 0;
// queue: said after what's being said now instead of cutting it off (🗣 the rest of an answer whose first sentence
// was said while it was still coming). An empty queued line waits for the talking to end, then calls onEnd.
export function speak(text: string, delay = 900, onEnd?: () => void, queue = false) {
  if (queue && !text && voiceSupported() && !voiceOff()) {
    const t0 = Date.now();
    const wait = () => { if (!window.speechSynthesis.speaking || Date.now() - t0 > 30000) onEnd?.(); else window.setTimeout(wait, 250); };
    window.setTimeout(wait, 250);
    return true;
  }
  if (!text || !voiceSupported() || voiceOff() || !askedRecently()) { if (onEnd) window.setTimeout(onEnd, 300); return false; }
  playThroughSilent();
  try {
    window.setTimeout(() => {
      const synth = window.speechSynthesis;
      const ahead = queue ? Math.max(0, busyUntil - Date.now()) : 0;
      if (!queue) synth.cancel();
      busyUntil = Date.now() + ahead + Math.min(60000, 2500 + text.length * 80);
      const said = brief ? briefText(text) : speechText(text);
      const lang = langOf(text);
      const v = pickVoice(lang);
      let done = false;
      const fin = () => { if (!done) { done = true; setTalking(false); onEnd?.(); } };
      const u = new SpeechSynthesisUtterance(said);
      // 👄 Each word as it's said, so the helper's mouth follows the words (owner idea, 4 Nov).
      u.onboundary = (e) => { if (e.name && e.name !== "word") return; const word = /^[^\s]+/.exec(said.slice(e.charIndex || 0))?.[0] || ""; if (word) window.dispatchEvent(new CustomEvent(SPEAK_WORD_EVENT, { detail: { word } })); };
      if (v) { u.voice = v; u.lang = v.lang; } else u.lang = lang === "es" ? "es-US" : "en-US";
      // A natural (Premium / Enhanced) voice sounds more real a little slower, like a person talking.
      u.rate = (v && isNaturalVoice(v.name) ? 0.94 : 0.98) * voiceRate();
      // A question lifts a little, like a person asking (owner, 4 Nov: "make him sound like a real person").
      u.pitch = /\?\s*$/.test(said) ? 1.05 : 1;
      u.volume = 1;
      u.onend = fin; u.onerror = fin;
      u.onstart = () => setTalking(true);
      synth.speak(u);
      // Some phones never say "done": give up after the time it would take to say it (and what's ahead of it).
      window.setTimeout(fin, ahead + Math.min(60000, 2500 + text.length * 80));
      setTalking(true);
    }, delay);
    return true;
  } catch { return false; }
}
