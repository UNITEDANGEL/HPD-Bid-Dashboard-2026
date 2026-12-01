// 🗣 The worker page in Spanish (30 Nov idea 4): one button switches it, the phone remembers. Only the page's own words
// change: HPD's description, the room names printed on the photos and what goes to the boss stay in English (HPD and
// the boss read them).
export type Lang = "en" | "es";

const ES: Record<string, string> = {
  "Your jobs": "Tus trabajos",
  "Your job": "Tu trabajo",
  "job": "trabajo",
  "jobs": "trabajos",
  "Tap a job to see the work and send its before and after photos.": "Toca un trabajo para ver el trabajo y mandar sus fotos de antes y después.",
  "Only the jobs your boss gave you are shown here.": "Aquí solo salen los trabajos que te dio tu jefe.",
  "Tap to open the job": "Toca para abrir el trabajo",
  "before": "antes",
  "after": "después",
  "sent": "enviadas",
  "done": "terminado",
  "Address not found: call your boss": "No se encontró la dirección: llama a tu jefe",
  "Loading the job…": "Cargando el trabajo…",
  "⏰ HPD expects it done by": "⏰ HPD lo espera terminado para el",
  "🚪 Where:": "🚪 Dónde:",
  "🧭 Navigate": "🧭 Cómo llegar",
  "🟢 Clocked in": "🟢 Entrada marcada",
  "🟢 I'm here: clock in": "🟢 Llegué: marcar entrada",
  "🔴 Leaving: clock out": "🔴 Me voy: marcar salida",
  "📞 Call tenant": "📞 Llamar al inquilino",
  "📞 Call": "📞 Llamar a",
  "The work": "El trabajo",
  "📄 HPD's full description": "📄 Descripción completa de HPD (en inglés)",
  "📸 Before and after": "📸 Antes y después",
  "🔁 Take it again": "🔁 Tómala otra vez",
  "Same spot before and after, lights on. Take as many photos and videos as you need.": "El mismo lugar antes y después, con la luz prendida. Toma todas las fotos y videos que necesites.",
  "Also:": "También:",
  "✅ Every room has a before and an after": "✅ Cada cuarto tiene un antes y un después",
  "✅ Rooms still needing photos:": "✅ Cuartos que faltan fotos:",
  "Before": "Antes",
  "After": "Después",
  "First tap where you are (📄 = from HPD's description):": "Primero toca dónde estás (📄 = de la descripción de HPD):",
  "Taking photos in:": "Tomando fotos en:",
  "✏️ Other": "✏️ Otro",
  "e.g. Back bedroom closet": "ej. Clóset del cuarto de atrás",
  "Moving to another room? Tap it first. Use the same spot for its before and after.": "¿Pasas a otro cuarto? Tócalo primero. Usa el mismo lugar para su antes y después.",
  "1️⃣ BEFORE the work": "1️⃣ ANTES del trabajo",
  "2️⃣ AFTER the work": "2️⃣ DESPUÉS del trabajo",
  "taken": "tomadas",
  "📷 Photo": "📷 Foto",
  "🎥 Video": "🎥 Video",
  "🖼 From phone": "🖼 Del teléfono",
  "📍 First tap where you are (Kitchen, Bathroom…), then take the photo.": "📍 Primero toca dónde estás (Cocina, Baño…), después toma la foto.",
  "📷 Retake": "📷 Tomar otra",
  "Send anyway": "Mandar igual",
  "Too dark: turn the lights on or use the flash.": "Muy oscura: prende la luz o usa el flash.",
  "Too bright: move away from the light.": "Muy clara: aléjate de la luz.",
  "Blurry: hold the phone still.": "Borrosa: no muevas el teléfono.",
  "Not clear.": "No se ve bien.",
  "Look at it below: 📷 Retake or Send anyway.": "Mírala abajo: 📷 Tomar otra o Mandar igual.",
  "🏷 Printed on each photo:": "🏷 Impreso en cada foto:",
  "date taken": "fecha",
  "👍 Boss OK": "👍 OK del jefe",
  "✓ Sent": "✓ Enviada",
  "Sending": "Enviando",
  "↻ Send again": "↻ Mandar otra vez",
  "On this phone": "En este teléfono",
  "✓ All are on the job card for your boss.": "✓ Todas están en la tarjeta del trabajo para tu jefe.",
  "Sending to the job card… keep this page open.": "Mandando a la tarjeta del trabajo… deja esta página abierta.",
  "💬 Chat with your boss": "💬 Chat con tu jefe",
  "You": "Tú",
  "Boss": "Jefe",
  "Ask your boss anything about this job here (no WhatsApp needed).": "Pregúntale a tu jefe lo que sea de este trabajo aquí (sin WhatsApp).",
  "Write to your boss…": "Escríbele a tu jefe…",
  "Send": "Mandar",
  "No signal? Try again.": "¿Sin señal? Intenta otra vez.",
  "⚠️ This is an old link: your photos can't reach the job card from it. Ask your boss to send you the job again, then take the photos from the new link.": "⚠️ Este enlace es viejo: tus fotos no llegan a la tarjeta del trabajo. Pídele a tu jefe que te mande el trabajo otra vez y toma las fotos desde el enlace nuevo.",
  "✓ Done (tap to undo)": "✓ Terminado (toca para deshacer)",
  "✅ Job done": "✅ Trabajo terminado",
  "✓ Your boss sees it in the chat below.": "✓ Tu jefe lo ve en el chat de abajo.",
  "Only your job is shown here.": "Aquí solo sale tu trabajo.",
  "‹ All my jobs": "‹ Todos mis trabajos",
  "🟢 Clocked in: your boss sees it": "🟢 Entrada marcada: tu jefe lo ve",
  "🔴 Clocked out: your boss sees it": "🔴 Salida marcada: tu jefe lo ve",
  "with your place.": "con tu ubicación.",
  "(your place wasn't shared).": "(no se compartió tu ubicación).",
  "Not sent: no signal? Tap again.": "No se mandó: ¿sin señal? Toca otra vez.",
  "added.": "agregadas.",
  "✓ Sent anyway:": "✓ Mandada igual:",
  "Open the link your boss sent you. It shows the job: the address, the work and the photos to take.": "Abre el enlace que te mandó tu jefe. Muestra el trabajo: la dirección, el trabajo y las fotos que tomar.",
  "⚠️ This link got cut off on the way, so the job can't show. Ask your boss to send it again.": "⚠️ Este enlace llegó cortado y el trabajo no se puede ver. Pídele a tu jefe que lo mande otra vez.",
  "Couldn't do the job? Tell your boss what happened:": "¿No pudiste hacer el trabajo? Dile a tu jefe qué pasó:",
  "A short note (optional): who you talked to, what you saw…": "Una nota corta (opcional): con quién hablaste, qué viste…",
  "No access": "Sin acceso",
  "Refused access": "No me dejaron entrar",
  "Done by someone else": "Lo hizo otra persona",
  "Partial work": "Trabajo a medias",
  "✓ Sent to your boss:": "✓ Mandado a tu jefe:",
  "Take a photo of the door or building if you can.": "Si puedes, toma una foto de la puerta o del edificio.",
  "Sent.": "Mandado.",
  "Copied: paste it in a text to your boss.": "Copiado: pégalo en un mensaje a tu jefe.",
  "Marked done on this phone.": "Marcado como terminado en este teléfono.",
};

export function makeT(lang: Lang) {
  return (en: string) => (lang === "es" ? ES[en] ?? en : en);
}
export function startLang(): Lang {
  try {
    const saved = localStorage.getItem("hpd-worker-lang");
    if (saved === "es" || saved === "en") return saved;
  } catch { /* private mode */ }
  return typeof navigator !== "undefined" && /^es\b/i.test(navigator.language || "") ? "es" : "en";
}
export function keepLang(lang: Lang) {
  try { localStorage.setItem("hpd-worker-lang", lang); } catch { /* private mode */ }
}
// Every phrase has a Spanish line (the unit test checks the page uses only these).
export const ES_KEYS = Object.keys(ES);
