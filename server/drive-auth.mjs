import { smsReady } from "./tenant-sms.mjs";
import { handleDriveBackups } from "./drive-backups.mjs";
import { handleDrivePackages, handlePushSubscribe } from "./drive-packages.mjs";
import { handleDriveVideos } from "./drive-videos.mjs";
import { WORKER_OWNER_ACTIONS, WORKER_PUBLIC_ACTIONS, handleWorkerOwner, handleWorkerPublic } from "./worker-uploads.mjs";
const BACKUP_ACTIONS = ["backups", "backup", "backup-id", "save-backup", "test-backup"];
const PACKAGE_ACTIONS = ["package-folder", "package-file", "email-package", "fax-bid", "fax-status", "hpd-reply", "hpd-draft", "hpd-ask", "hpd-photo", "hpd-scan", "hpd-sent", "hpd-research", "hpd-sent-pdf", "hpd-thread-pdf", "signatures", "pricing", "tenant-sms", "tenant-sms-inbox"];
const VIDEO_ACTIONS = ["video-start", "video-piece", "video-to-package"];
const SCOPE = "https://www.googleapis.com/auth/drive.file";
// Sends approved packages from the owner's Gmail. Optional: Drive works if it is not granted.
const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.send";
// Read mail: only to find HumbleFax's confirmation for a faxed bid (fax-status).
const GMAIL_READ_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const SESSION = "__Host-hpd-drive-session";
const FLOW = "__Host-hpd-drive-flow";
// A year, renewed whenever the app checks in (owner, 22 Oct: "auto sign me in all the time"): one sign-in keeps the
// phone signed in while it is used. Google can still end it (password change, access removed); Disconnect ends it too.
const TTL = 365 * 24 * 60 * 60;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" };
const encode = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const decode = (value) => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));
const cookie = (name, value, age) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
const readCookie = (request, name) => (request.headers.get("Cookie") || "").split(";").map((v) => v.trim()).find((v) => v.startsWith(`${name}=`))?.slice(name.length + 1);

function json(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { ...headers, "Content-Type": "application/json" } });
}
function redirect(url, cookies = []) {
  const result = new Headers({ ...headers, Location: url });
  for (const value of cookies) result.append("Set-Cookie", value);
  return new Response(null, { status: 303, headers: result });
}
function config(env) {
  try {
    const origin = new URL(env.HPD_DRIVE_APP_ORIGIN);
    if (origin.protocol !== "https:" || origin.origin !== env.HPD_DRIVE_APP_ORIGIN) return null;
    if (!env.HPD_DRIVE_CLIENT_ID || !env.HPD_DRIVE_CLIENT_SECRET || !env.HPD_DRIVE_ALLOWED_EMAIL
      || !env.HPD_DRIVE_SESSIONS || decode(env.HPD_DRIVE_ENCRYPTION_KEY).length !== 32) return null;
    return { origin: origin.origin, email: env.HPD_DRIVE_ALLOWED_EMAIL.toLowerCase(), callback: `${origin.origin}/api/drive/callback` };
  } catch { return null; }
}
async function key(env) {
  return crypto.subtle.importKey("raw", decode(env.HPD_DRIVE_ENCRYPTION_KEY), "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function seal(env, value, purpose) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(purpose) }, await key(env), encoder.encode(JSON.stringify(value)));
  return `${encode(iv)}.${encode(new Uint8Array(encrypted))}`;
}
async function unseal(env, value, purpose) {
  try {
    const [iv, data] = value.split(".");
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(iv), additionalData: encoder.encode(purpose) }, await key(env), decode(data));
    const result = JSON.parse(decoder.decode(plain));
    return result.expires > Date.now() ? result : null;
  } catch { return null; }
}
const COOKIE_SESSION = "s2.";
const sessionCookie = async (env, value) => cookie(SESSION, COOKIE_SESSION + await seal(env, value, "session-cookie"), TTL);
async function session(request, env, cfg) {
  const id = readCookie(request, SESSION);
  if (!id) return null;
  let value = null;
  if (id.startsWith(COOKIE_SESSION)) {
    value = await unseal(env, id.slice(COOKIE_SESSION.length), "session-cookie");
  } else if (/^[A-Za-z0-9_-]{43}$/.test(id)) {
    // Older sign-ins kept in KV: still read (and moved into the cookie on the next renewal) while KV answers.
    try {
      const stored = await env.HPD_DRIVE_SESSIONS.get(`session:${id}`);
      value = stored && await unseal(env, stored, `session:${id}`);
    } catch { value = null; }
  }
  return value?.email === cfg.email ? { ...value, id } : null;
}

// Signed in as the owner (the Google sign-in cookie)? For other private routes (server/private-data.mjs).
export async function signedInOwner(request, env) {
  const cfg = config(env);
  if (!cfg) return false;
  return Boolean(await session(request, env, cfg));
}

// All private file operations pass the same owner/session/Google identity checks.
export async function handleDriveAuth(request, env, fetcher = fetch) {
  const url = new URL(request.url);
  const action = url.pathname.replace(/\/$/, "").split("/").pop();
  const cfg = config(env);
  if (!cfg) return json({ configured: false, connected: false, syncEnabled: false, error: "Drive connection setup is pending." }, action === "session" ? 200 : 503);
  if (url.origin !== cfg.origin) return json({ error: "Origin not allowed." }, 403);
  if (!["session", "start", "callback", "disconnect", "check", "push-subscribe", "claim", ...BACKUP_ACTIONS, ...PACKAGE_ACTIONS, ...VIDEO_ACTIONS, ...WORKER_OWNER_ACTIONS, ...WORKER_PUBLIC_ACTIONS].includes(action)) return json({ error: "Not found." }, 404);
  const method = ["start", "disconnect", "check", "backup-id", "save-backup", "test-backup", "push-subscribe", "claim", ...PACKAGE_ACTIONS, ...VIDEO_ACTIONS, ...WORKER_OWNER_ACTIONS, ...WORKER_PUBLIC_ACTIONS].includes(action) ? "POST" : "GET";
  if (request.method !== method) return json({ error: "Method not allowed." }, 405);
  if (method === "POST" && request.headers.get("Origin") !== cfg.origin) return json({ error: "Origin not allowed." }, 403);
  try {
    // 👷 The worker's phone sends Before / After photos and videos with the job's pass (server/worker-uploads.mjs): the
    // owner's Google access comes from the encrypted copy kept when the owner made the pass.
    if (WORKER_PUBLIC_ACTIONS.includes(action)) {
      const getAccess = async () => {
        let owner = null;
        try { const stored = await env.HPD_DRIVE_SESSIONS.get("worker-owner"); owner = stored && await unseal(env, stored, "worker-owner"); } catch { owner = null; }
        if (!owner?.refreshToken || owner.email !== cfg.email) return "";
        const r = await fetcher("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ client_id: env.HPD_DRIVE_CLIENT_ID, client_secret: env.HPD_DRIVE_CLIENT_SECRET, refresh_token: owner.refreshToken, grant_type: "refresh_token" }), signal: AbortSignal.timeout(15000) });
        const t = await r.json().catch(() => ({}));
        return r.ok && t.access_token ? t.access_token : "";
      };
      return await handleWorkerPublic(request, action, env, fetcher, getAccess, () => signedInOwner(request, env));
    }
    // Phone alerts register without a Google sign-in (21 Oct: "this has to be automatic").
    if (action === "push-subscribe") {
      const saved = await session(request, env, cfg).catch(() => null);
      return await handlePushSubscribe(request, env, fetcher, Boolean(saved));
    }
    // The iPhone Home Screen app signs in with Google in a separate browser sheet, whose cookies the app never sees
    // (owner, 22 Oct: "why 0 all"). The app sends a one-time code with the sign-in; the callback keeps the sign-in
    // under that code for 10 minutes (encrypted); back in the app, "claim" moves it into the app's own cookie, once.
    if (action === "claim") {
      const body = await request.json().catch(() => ({}));
      const handoff = String(body?.handoff || "");
      if (!/^[A-Za-z0-9_-]{32,64}$/.test(handoff)) return json({ claimed: false, error: "Bad code." }, 400);
      let value = null;
      try {
        const stored = await env.HPD_DRIVE_SESSIONS.get(`handoff:${handoff}`);
        if (stored) { await env.HPD_DRIVE_SESSIONS.delete(`handoff:${handoff}`); value = await unseal(env, stored, `handoff:${handoff}`); }
      } catch { value = null; }
      if (!value || value.email !== cfg.email) return json({ claimed: false });
      const response = json({ claimed: true, connected: true });
      response.headers.append("Set-Cookie", await sessionCookie(env, value));
      return response;
    }
    if (action === "session") {
      const saved = await session(request, env, cfg);
      // aiReady: the helper's AI is connected (Workers AI binding or Anthropic key); just yes / no, the AI isn't called.
      return json({ configured: true, connected: Boolean(saved), email: saved?.email || null, verifiedAt: saved?.verifiedAt || null, canEmail: Boolean(saved?.canEmail), syncEnabled: false, smsReady: smsReady(env), aiReady: Boolean(env.AI || env.ANTHROPIC_API_KEY) });
    }
    if (action === "check" || BACKUP_ACTIONS.includes(action) || PACKAGE_ACTIONS.includes(action) || VIDEO_ACTIONS.includes(action) || WORKER_OWNER_ACTIONS.includes(action)) {
      const saved = await session(request, env, cfg);
      if (!saved) { console.error(`drive ${action}: not signed in (no saved Google sign-in on this device)`); return json({ reconnectRequired: true, error: "Sign in to Google Drive again." }, 401); }
      const renew = () => fetcher("https://oauth2.googleapis.com/token", {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: env.HPD_DRIVE_CLIENT_ID, client_secret: env.HPD_DRIVE_CLIENT_SECRET,
          refresh_token: saved.refreshToken, grant_type: "refresh_token" }), signal: AbortSignal.timeout(15000),
      });
      let renewed;
      try { renewed = await renew(); } catch { renewed = await renew(); } // one retry when Google is slow
      let token = await renewed.json();
      // Owner, 21 Dec: "never ask me to sign in again". Google keeps a limited number of sign-ins per account and
      // cancels the oldest; a phone that signed in before (its sealed cookie) then moves to the newest kept sign-in
      // instead of being signed out.
      if (!renewed.ok && token.error === "invalid_grant") {
        let kept = null;
        try { const stored = await env.HPD_DRIVE_SESSIONS.get("worker-owner"); kept = stored && await unseal(env, stored, "worker-owner"); } catch { kept = null; }
        if (kept?.refreshToken && kept.email === cfg.email && kept.refreshToken !== saved.refreshToken) {
          const again = await fetcher("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ client_id: env.HPD_DRIVE_CLIENT_ID, client_secret: env.HPD_DRIVE_CLIENT_SECRET, refresh_token: kept.refreshToken, grant_type: "refresh_token" }), signal: AbortSignal.timeout(15000) }).catch(() => null);
          const t2 = again ? await again.json().catch(() => ({})) : {};
          if (again?.ok && t2.access_token) { renewed = again; token = { ...t2, refresh_token: t2.refresh_token || kept.refreshToken }; console.error(`drive ${action}: old sign-in cancelled by Google; moved to the newest kept sign-in`); }
        }
      }
      if (!renewed.ok) {
        if (token.error === "invalid_grant") {
          if (!saved.id.startsWith(COOKIE_SESSION)) { try { await env.HPD_DRIVE_SESSIONS.delete(`session:${saved.id}`); } catch {} }
          const response = json({ reconnectRequired: true, error: "Google revoked or expired access (invalid_grant). Reconnect Google Drive." }, 401);
          response.headers.append("Set-Cookie", cookie(SESSION, "", 0));
          return response;
        }
        return json({ error: "Google access renewal failed. Your saved connection and local records were kept." }, 503);
      }
      if (!token.access_token) return json({ error: "Google did not return renewed access. Try again later." }, 503);
      const authHeaders = { Authorization: `Bearer ${token.access_token}` };
      const identityResponse = await fetcher("https://openidconnect.googleapis.com/v1/userinfo", { headers: authHeaders, signal: AbortSignal.timeout(15000) });
      if (!identityResponse.ok) return json({ error: "Could not verify the renewed Google connection." }, 503);
      const identity = await identityResponse.json();
      if (identity.sub !== saved.sub || identity.email_verified !== true || identity.email?.toLowerCase() !== cfg.email) {
        return json({ error: "Renewed Google identity did not match the approved account." }, 403);
      }
      const driveResponse = await fetcher("https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)", { headers: authHeaders, signal: AbortSignal.timeout(15000) });
      if (!driveResponse.ok) return json({ error: `Google Drive access check failed (HTTP ${driveResponse.status}). Connection kept; check API availability and permission.` }, 503);
      const drive = await driveResponse.json();
      if (drive.user?.emailAddress?.toLowerCase() !== cfg.email) return json({ error: "Google Drive account did not match." }, 403);
      const verifiedAt = new Date().toISOString();
      const { id, ...previous } = saved;
      // Google reports the granted scopes on refresh; keep "can send email" accurate.
      const canEmail = token.scope ? String(token.scope).split(" ").includes(GMAIL_SCOPE) : Boolean(saved.canEmail);
      const value = { ...previous, refreshToken: token.refresh_token || saved.refreshToken, canEmail, verifiedAt, expires: Date.now() + TTL * 1000 };
      const renewSession = action === "check" || Boolean(token.refresh_token) || canEmail !== Boolean(saved.canEmail) || !saved.verifiedAt
        || Date.now() - Date.parse(saved.verifiedAt) >= 6 * 3600000;
      const fromKv = !id.startsWith(COOKIE_SESSION);
      const renewedCookie = renewSession || fromKv ? await sessionCookie(env, value) : "";
      const response = BACKUP_ACTIONS.includes(action)
        ? await handleDriveBackups(request, action, authHeaders, fetcher)
        : PACKAGE_ACTIONS.includes(action)
          ? await handleDrivePackages(request, action, authHeaders, fetcher, env, cfg.email)
          : VIDEO_ACTIONS.includes(action)
            ? await handleDriveVideos(request, action, authHeaders, fetcher)
            : WORKER_OWNER_ACTIONS.includes(action)
            ? await handleWorkerOwner(request, action, authHeaders, fetcher, env, async () => {
              // Keep the owner's Google access (encrypted) for the worker uploads; written only when it changed or is a week old.
              let kept = null;
              try { const stored = await env.HPD_DRIVE_SESSIONS.get("worker-owner"); kept = stored && await unseal(env, stored, "worker-owner"); } catch { kept = null; }
              if (kept && kept.refreshToken === value.refreshToken && Date.now() - (kept.keptAt || 0) < 7 * 86400000) return;
              await env.HPD_DRIVE_SESSIONS.put("worker-owner", await seal(env, { refreshToken: value.refreshToken, email: cfg.email, keptAt: Date.now(), expires: Date.now() + 400 * 86400000 }, "worker-owner"));
            })
            : json({ configured: true, connected: true, email: cfg.email, verifiedAt, canEmail, syncEnabled: false });
      if (renewedCookie) response.headers.append("Set-Cookie", renewedCookie);
      return response;
    }
    if (action === "disconnect") {
      const saved = await session(request, env, cfg);
      if (saved && !saved.id.startsWith(COOKIE_SESSION)) { try { await env.HPD_DRIVE_SESSIONS.delete(`session:${saved.id}`); } catch {} }
      if (saved?.refreshToken) {
        try { await fetcher(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(saved.refreshToken)}`, { method: "POST", signal: AbortSignal.timeout(10000) }); } catch {}
      }
      return redirect(`${cfg.origin}/storage/`, [cookie(SESSION, "", 0)]);
    }
    if (action === "start") {
      const state = random();
      const verifier = random();
      const asked = url.searchParams.get("back") || "";
      const back = /^\/(map|paperwork|storage)\/[A-Za-z0-9/?=&_.-]*$/.test(asked) ? asked : "/storage/";
      const handoff = /^[A-Za-z0-9_-]{32,64}$/.test(url.searchParams.get("handoff") || "") ? url.searchParams.get("handoff") : "";
      const flow = await seal(env, { state, verifier, back, handoff, expires: Date.now() + 600000 }, "oauth-flow");
      const challenge = encode(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(verifier))));
      const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      auth.search = new URLSearchParams({ client_id: env.HPD_DRIVE_CLIENT_ID, redirect_uri: cfg.callback,
        response_type: "code", scope: `openid email ${SCOPE} ${GMAIL_SCOPE} ${GMAIL_READ_SCOPE}`, state, code_challenge: challenge,
        code_challenge_method: "S256", access_type: "offline", prompt: "consent", login_hint: cfg.email }).toString();
      return redirect(auth.href, [cookie(FLOW, flow, 600)]);
    }
    const flow = await unseal(env, readCookie(request, FLOW) || "", "oauth-flow");
    const fail = (reason) => redirect(`${cfg.origin}/storage/?error=${reason}`, [cookie(FLOW, "", 0)]);
    if (!flow || !url.searchParams.get("state") || flow.state !== url.searchParams.get("state")) return fail("invalid_state");
    if (url.searchParams.has("error")) return fail("denied");
    const code = url.searchParams.get("code");
    if (!code) return fail("missing_code");
    const tokenResponse = await fetcher("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code, client_id: env.HPD_DRIVE_CLIENT_ID, client_secret: env.HPD_DRIVE_CLIENT_SECRET,
        redirect_uri: cfg.callback, grant_type: "authorization_code", code_verifier: flow.verifier }),
      signal: AbortSignal.timeout(15000),
    });
    if (!tokenResponse.ok) return fail("exchange_failed");
    const token = await tokenResponse.json();
    if (!token.access_token || !token.refresh_token || !String(token.scope || "").split(" ").includes(SCOPE)) return fail("permission_missing");
    // User identity comes directly from Google over TLS, never a browser email header.
    const identityResponse = await fetcher("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${token.access_token}` }, signal: AbortSignal.timeout(15000),
    });
    if (!identityResponse.ok) return fail("identity_failed");
    const identity = await identityResponse.json();
    if (!identity.sub || identity.email_verified !== true || identity.email?.toLowerCase() !== cfg.email) return fail("wrong_account");
    const canEmail = String(token.scope || "").split(" ").includes(GMAIL_SCOPE);
    const value = { email: cfg.email, sub: identity.sub, refreshToken: token.refresh_token, canEmail, expires: Date.now() + TTL * 1000 };
    // The newest sign-in is kept (encrypted) for the worker's uploads and for phones whose older sign-in Google cancels.
    try { await env.HPD_DRIVE_SESSIONS.put("worker-owner", await seal(env, { refreshToken: token.refresh_token, email: cfg.email, keptAt: Date.now(), expires: Date.now() + 400 * 86400000 }, "worker-owner")); } catch (e) { console.error(`drive callback: newest sign-in not kept (${e?.name})`); }
    // Started from the Home Screen app: keep it for the app to claim (10 minutes, encrypted, one use).
    if (flow.handoff) { try { await env.HPD_DRIVE_SESSIONS.put(`handoff:${flow.handoff}`, await seal(env, value, `handoff:${flow.handoff}`), { expirationTtl: 600 }); } catch (e) { console.error(`drive callback: handoff not kept (${e?.name})`); } }
    return redirect(`${cfg.origin}${flow.back || "/storage/"}`, [cookie(FLOW, "", 0), await sessionCookie(env, value)]);
  } catch (error) {
    console.error(`drive ${action} failed in the Google connection: ${error?.name}: ${String(error?.message || "").slice(0, 120)}`);
    // Never return OAuth responses or credentials: only where it failed and the kind of error.
    const kind = error?.name === "TimeoutError" || error?.name === "AbortError" ? "Google didn't answer in time" : `${String(error?.name || "Error").slice(0, 40)}`;
    return json({ connected: false, syncEnabled: false, error: `Google connection problem (${kind}, step: ${action}). Try again in a minute; your local records are unchanged.` }, 503);
  }
}
