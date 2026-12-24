// ============================================================
// Who may use the Comms dashboard and its order screens.
// The Comms team, and the CEO (Sheetal Batra), who opens it from her own
// dashboard with every Comms page and action (owner, 21 Dec 2026).
// ============================================================

export const COMMS_ROLES = ["comms", "ceo"];

/** @param {{ role?: string }|null} sp the salesperson row of the signed-in login */
export const canUseComms = (sp) => !!sp && COMMS_ROLES.includes(sp.role);

/** The CEO is a guest on the Comms screens: they offer her a way back. */
export const isCeoInComms = (sp) => sp?.role === "ceo";
