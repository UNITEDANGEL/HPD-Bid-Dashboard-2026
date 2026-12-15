// 15 Dec (owner: "everything needs to work like a small movie clip ... very premium ... like an iPhone").
// One place for the app's motion:
//  - smoothChange(): a screen change runs as one View Transition (built into Chrome / Safari, free). The tapped row or
//    map pin grows into the job card, the old screen stays on screen until the new one is drawn (no blank, no double
//    draw), and a closing card glides back down.
//  - installTapFeel(): every button answers the moment it is touched (the soft press is CSS) with a tiny vibration
//    where the phone allows it (Android: vibrate; iPhone iOS 18+: the system switch tick), and close buttons of the
//    panels let the panel glide down instead of vanishing.
// Phones set to "Reduce motion" get the plain instant change. Turn it all off on one phone: localStorage fc-motion=off.
// The vibration and soft press work everywhere; only the moves are off in test browsers (see motionOn).
import { flushSync } from "react-dom";

type VtDoc = Document & { startViewTransition?: (update: () => void) => { finished: Promise<void> } };

let lastTap: { el: HTMLElement; at: number } | null = null;
let inUpdate = false;
let lastTick = 0;
let iosSwitch: HTMLLabelElement | null = null;

const HERO = "fc-job-hero";
const SHEET_OUT = "fc-sheet-out";

export function motionOn(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  let pick = "";
  try { pick = window.localStorage.getItem("fc-motion") || ""; } catch { /* private mode */ }
  if (pick === "off") return false;
  // Test browsers (navigator.webdriver) check the screen right after a tap: the moves are off there unless the test
  // turns them on (fc-motion=on, test-browser-motion.mjs). A real phone is never a test browser.
  if (navigator.webdriver && pick !== "on") return false;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
  return typeof (document as VtDoc).startViewTransition === "function" && document.visibilityState === "visible";
}

// The row / pin / button the owner touched in the last moment, if it can be the start of the card's grow.
function tapSource(): HTMLElement | null {
  if (!lastTap || Date.now() - lastTap.at > 900) return null;
  const el = lastTap.el;
  if (!el.isConnected || el.closest("#fc-job-card, .fc-job-sheet")) return null;
  const box = el.getBoundingClientRect();
  if (box.width < 8 || box.height < 8 || box.width * box.height > window.innerWidth * window.innerHeight * 0.5) return null;
  return el;
}

/** Run a React state change as one smooth movie-like change. `grow` = the tapped row grows into what opens. */
export function smoothChange(update: () => void, grow = false): void {
  if (inUpdate || !motionOn()) { update(); return; }
  const doc = document as VtDoc;
  // A second name while the card is open would cancel the move, so the row only grows when no card is showing.
  const source = grow && !document.querySelector("#fc-job-card") ? tapSource() : null;
  if (source) source.style.setProperty("view-transition-name", HERO);
  try {
    doc.startViewTransition!(() => {
      if (source) source.style.removeProperty("view-transition-name");
      inUpdate = true;
      try { flushSync(update); } finally { inUpdate = false; }
    });
  } catch {
    if (source) source.style.removeProperty("view-transition-name");
    update();
  }
}

/** A tiny "tick" under the finger, where the phone allows it. */
export function tapTick(kind: "down" | "click"): void {
  const now = Date.now();
  if (now - lastTick < 70) return;
  try {
    if (kind === "down" && typeof navigator.vibrate === "function") { lastTick = now; navigator.vibrate(8); return; }
  } catch { /* not allowed yet */ }
  if (kind !== "click" || typeof navigator.vibrate === "function" || !/iPhone|iPad|iPod/.test(navigator.userAgent)) return;
  // iPhone (iOS 18+): tapping the label of a system switch gives the phone's own light tick. Kept out of sight and
  // the click never reaches the app.
  try {
    if (!iosSwitch) {
      const label = document.createElement("label");
      label.className = "fc-tick";
      label.setAttribute("aria-hidden", "true");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.setAttribute("switch", "");
      box.tabIndex = -1;
      label.append(box);
      label.addEventListener("click", (event) => event.stopPropagation());
      box.addEventListener("click", (event) => event.stopPropagation());
      document.body.append(label);
      iosSwitch = label;
    }
    lastTick = now;
    iosSwitch.click();
  } catch { /* older iPhone: the soft press still shows */ }
}

const TAPPABLE = "button, a[href], [role=button], [role=tab], summary, label, .leaflet-marker-icon, li";
const PANEL = ".fc-more-sheet, [role=dialog], [aria-modal=true], [class*='-sheet'], [class*='-panel'], [class*='-drawer']";
const CLOSER = "button[aria-label^='Close'], button[aria-label^='close'], button[class*='-close'], button.fc-sheet-close";

/** Install once per page. Returns the remover. */
export function installTapFeel(): () => void {
  if (typeof document === "undefined") return () => undefined;
  const onDown = (event: PointerEvent) => {
    const target = event.target instanceof Element ? event.target : null;
    const hit = target?.closest<HTMLElement>(TAPPABLE);
    if (!hit) return;
    lastTap = { el: hit, at: Date.now() };
    if (hit.matches("button, a[href], [role=button], [role=tab], summary") && !hit.matches(":disabled, [aria-disabled=true]")) tapTick("down");
  };
  const onClick = (event: MouseEvent) => {
    const target = event.target instanceof Element ? event.target : null;
    const hit = target?.closest<HTMLElement>("button, a[href], [role=button], [role=tab], summary");
    if (!hit || hit.matches(":disabled")) return;
    if (event.isTrusted) tapTick("click");
    // A panel's close button: let the panel glide down (the job card has its own move).
    const closer = target?.closest<HTMLElement>(CLOSER);
    if (!closer || !event.isTrusted || inUpdate || !motionOn() || closer.closest("#fc-job-card, .fc-job-sheet, .fc-agent")) return; // the helper card closes at once (it talks back fast)
    const panel = closer.closest<HTMLElement>(PANEL);
    if (!panel) return;
    const pos = getComputedStyle(panel).position;
    if (pos !== "fixed" && pos !== "absolute") return;
    event.stopPropagation();
    event.preventDefault();
    panel.style.setProperty("view-transition-name", SHEET_OUT);
    try {
      const move = (document as VtDoc).startViewTransition!(() => {
        inUpdate = true;
        try {
          flushSync(() => { closer.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window })); });
        } finally {
          inUpdate = false;
        }
      });
      // A panel that stays (its close only folded something) keeps its name until the move ends, so it holds still.
      void move.finished.catch(() => undefined).then(() => panel.style.removeProperty("view-transition-name"));
    } catch {
      panel.style.removeProperty("view-transition-name");
      closer.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
    }
  };
  // iPhone only shows the :active soft press at once when the page listens to touches.
  const onTouch = () => undefined;
  document.addEventListener("touchstart", onTouch, { passive: true });
  document.addEventListener("pointerdown", onDown, true);
  document.addEventListener("click", onClick, true);
  return () => {
    document.removeEventListener("touchstart", onTouch);
    document.removeEventListener("pointerdown", onDown, true);
    document.removeEventListener("click", onClick, true);
  };
}
