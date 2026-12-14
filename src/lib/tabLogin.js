// ============================================================
// Each browser tab keeps its own login.
//
// Supabase normally keeps ONE login for the whole browser. Signing in as someone
// else in a second tab, or starting a client's order there (the order runs on the
// client's login), then also changed who the first tab was: its order could be
// saved under another person. Here a tab stays the person who signed in to it.
//
//   this tab (sessionStorage)   its own login
//   this browser (localStorage) staff logins, by login id, so that tabs of the SAME
//                               login share its renewed keys, and a new tab opens
//                               as the last person who signed in.
// During an order (the staff login is parked in `associateSession`) the live login
// is the client's: it stays in this tab and is never offered to another one.
// ============================================================

const OWN = "sb-tab-login";
const STAFF = "sb-tab-staff"; // email of the person this tab was signed in as, outside an order
const SHARED = "sb-login:";
const LAST = "sb-login-last";
const PARKED = "associateSession";
const KEEP_DAYS = 7;

const parse = (text) => { try { return JSON.parse(text || "null"); } catch { return null; } };
/** Is this the client's login of an order being written here (not the parked person's own)? */
const isClients = (session) => {
  const parked = parse(sessionStorage.getItem(PARKED));
  return !!parked && String(parked.user?.email || "").toLowerCase() !== String(session?.user?.email || "-").toLowerCase();
};

/** The login's id: the same through every renewal, different for every sign-in. */
export function loginId(session) {
  try {
    const part = String(session.access_token).split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(part)).session_id || null;
  } catch { return null; }
}

const sharedOf = (id) => (id ? parse(localStorage.getItem(SHARED + id)) : null);
const isLogin = (s) => !!(s && s.access_token && s.refresh_token);
const newer = (a, b) => ((Number(b?.expires_at) || 0) > (Number(a?.expires_at) || 0) ? b : a);

const keep = (session) => {
  sessionStorage.setItem(OWN, JSON.stringify(session));
  if (!isClients(session) && session.user?.email) sessionStorage.setItem(STAFF, session.user.email.toLowerCase());
};
const share = (session) => {
  const id = loginId(session);
  if (!id || sharedOf(id)?.out) return;
  localStorage.setItem(SHARED + id, JSON.stringify(session));
  localStorage.setItem(LAST, id);
};

/** Logins not used for a week, and notes of finished ones, are removed. */
function tidy() {
  const limit = Date.now() - KEEP_DAYS * 864e5;
  Object.keys(localStorage).filter((k) => k.startsWith(SHARED)).forEach((k) => {
    const s = parse(localStorage.getItem(k));
    if (!s || (s.out || (Number(s.expires_at) || 0) * 1000) < limit) localStorage.removeItem(k);
  });
}

function read(legacyKey) {
  const raw = sessionStorage.getItem(OWN);
  if (raw === "none") return null; // signed out here: never take over another tab's login
  const own = parse(raw);
  if (isLogin(own)) {
    const shared = sharedOf(loginId(own));
    if (shared?.out) return null;
    const best = isLogin(shared) ? newer(own, shared) : own;
    if (best !== own) keep(best);
    return best;
  }
  // A new tab: the last login of this browser, or the one kept the old way before this release.
  const last = sharedOf(localStorage.getItem(LAST));
  const found = isLogin(last) ? last : parse(localStorage.getItem(legacyKey));
  if (!isLogin(found)) return null;
  keep(found);
  if (found !== last && !isClients(found)) share(found);
  return found;
}

/** The storage supabase-js uses for its login. `legacyKey`: where it was kept before. */
export function tabStorage(mainKey, legacyKey) {
  const other = new Map(); // anything else supabase keeps is only needed on this page
  try { tidy(); } catch { /* storage blocked */ }
  return {
    getItem: (key) => {
      if (key !== mainKey) return other.get(key) ?? null;
      const s = read(legacyKey);
      return s ? JSON.stringify(s) : null;
    },
    setItem: (key, value) => {
      if (key !== mainKey) { other.set(key, value); return; }
      const session = parse(value);
      if (!isLogin(session)) return;
      keep(session);
      if (!isClients(session)) share(session);
    },
    removeItem: (key) => {
      if (key !== mainKey) { other.delete(key); return; }
      const id = loginId(parse(sessionStorage.getItem(OWN)));
      sessionStorage.setItem(OWN, "none");
      if (!id) return;
      if (loginId(parse(localStorage.getItem(legacyKey))) === id) localStorage.removeItem(legacyKey);
      if (!sharedOf(id)) return; // a client's login: only this tab had it
      localStorage.setItem(SHARED + id, JSON.stringify({ out: Date.now() })); // tabs of the same login sign out too
      if (localStorage.getItem(LAST) === id) localStorage.removeItem(LAST);
    },
  };
}

/** Calls back when this tab's login was signed out in another tab. */
export function onLoginEnded(callback) {
  window.addEventListener("storage", (e) => {
    if (!e.key?.startsWith(SHARED) || !parse(e.newValue)?.out) return;
    if (e.key === SHARED + loginId(parse(sessionStorage.getItem(OWN)))) callback();
  });
}

/**
 * The newest keys of a parked staff login. Another tab of the same person may
 * have renewed them while an order was being written; the old ones stop working.
 */
export function newestLogin(saved) {
  const shared = sharedOf(loginId(saved));
  if (!isLogin(shared) || newer({ expires_at: expiryOf(saved) }, shared) !== shared) return saved;
  return { ...saved, access_token: shared.access_token, refresh_token: shared.refresh_token };
}
const expiryOf = (s) => {
  try { return JSON.parse(atob(String(s.access_token).split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).exp || 0; } catch { return 0; }
};
/** A parked login renewed during an order: the other tabs of that person get the new keys. */
export function shareRenewed(next) {
  const shared = sharedOf(loginId(next));
  if (!isLogin(shared)) return;
  localStorage.setItem(SHARED + loginId(next), JSON.stringify({
    ...shared, access_token: next.access_token, refresh_token: next.refresh_token, expires_at: expiryOf(next),
  }));
}

/** Who works in this tab, also while a client's order is open. Null when not signed in. */
export const staffEmail = () => {
  const parked = parse(sessionStorage.getItem(PARKED))?.user?.email;
  return (parked || sessionStorage.getItem(STAFF) || "").toLowerCase() || null;
};

/**
 * After a password sign-in. An order left open here by someone else is removed
 * from the tab, so it can never be placed under the new person's name; the same
 * person finds it again.
 * @param {string|null} before staffEmail() before signing in
 */
export function settleSignIn(email, before) {
  const own = sessionStorage.getItem(OWN);
  if (before && before !== String(email).toLowerCase()) sessionStorage.clear();
  ["associateSession", "returnToAssociate", "returnDashboard"].forEach((k) => sessionStorage.removeItem(k));
  const session = parse(own);
  if (isLogin(session)) { keep(session); share(session); }
}
