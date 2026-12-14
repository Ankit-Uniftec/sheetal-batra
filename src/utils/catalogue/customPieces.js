import { supabase } from "../../lib/supabaseClient";

// ============================================================
// Release 40 (catalogue plan 14): custom pieces are stock of a design
// (design_custom_pieces, db r40_05). One row per physical piece that differs
// from the design's standard options. Never on Shopify; staff set the price;
// sold as-is only, always under the Custom policy.
//
// A hold keeps a piece for the order in progress (30 minutes, kept alive
// while the order form is open); a hold that has run out counts as free.
// ============================================================

export const CUSTOM_HELD_KEY = "sbHeldCustomPieces";
export const CUSTOM_PIECE_MEASUREMENTS = ["Bust", "Waist", "Hip", "Length"];

const missing = (error) => error && (error.code === "42P01" || /design_custom_pieces|does not exist|schema cache/i.test(error.message || ""));

/** Free right now: available, or held with the hold run out. */
export const isFreePiece = (p, now = Date.now()) =>
  !!p && (p.status === "available" || (p.status === "held" && (!p.held_until || new Date(p.held_until).getTime() <= now)));

/** Held by me and still running. */
export const isMyHold = (p, email, now = Date.now()) =>
  !!p && p.status === "held" && String(p.held_by || "").toLowerCase() === String(email || "").toLowerCase()
  && p.held_until && new Date(p.held_until).getTime() > now;

/** Pieces of the given designs, newest first. { installed, pieces }. Never throws. */
export async function loadCustomPieces(productIds, { includeGone = false } = {}) {
  const ids = (productIds || []).filter(Boolean);
  if (!ids.length) return { installed: true, pieces: [] };
  let q = supabase.from("design_custom_pieces").select("*").in("product_id", ids).order("created_at", { ascending: false });
  if (!includeGone) q = q.in("status", ["available", "held"]);
  const { data, error } = await q;
  if (error) {
    if (!missing(error)) console.warn("Custom pieces not loaded:", error.message);
    return { installed: !missing(error), pieces: [] };
  }
  return { installed: true, pieces: data || [] };
}

const call = async (fn, args) => {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(missing(error) ? "Custom pieces are not set up yet: run the Release 40 SQL (r40_05) first." : error.message);
  if (data && data.success === false) throw new Error(data.message || "The change could not be saved.");
  return data;
};

/** Add (no id) or change a piece. Returns the saved row. */
export const saveCustomPiece = async (piece) => (await call("design_custom_piece_save", { p: piece })).piece;
export const voidCustomPiece = (id, reason) => call("design_custom_piece_void", { p_id: id, p_reason: reason });
// The local sample design (REACT_APP_CATALOGUE_SAMPLE_DESIGN=on) has an in-memory piece: nothing is written.
const sample = (id) => process.env.REACT_APP_CATALOGUE_SAMPLE_DESIGN === "on" && String(id || "").startsWith("sample-");
export const holdCustomPiece = async (id, name, piece = null) => (sample(id)
  ? { ...(piece || {}), id, status: "held", held_by_name: name || "", held_until: new Date(Date.now() + 30 * 60000).toISOString() }
  : (await call("design_custom_piece_hold", { p_id: id, p_name: name || null })).piece);
export const releaseCustomPiece = (id) => (sample(id) ? Promise.resolve(null) : call("design_custom_piece_release", { p_id: id }).catch(() => null));
export async function extendCustomHolds(ids) {
  ids = (ids || []).filter((i) => !sample(i));
  if (!ids?.length) return 0;
  const { data, error } = await supabase.rpc("design_custom_pieces_extend", { p_ids: ids });
  if (error) { console.warn("Keeping custom piece holds failed:", error.message); return 0; }
  return data || 0;
}
/** Order placed: [{ id, code, result }] (result "sold" when it worked). */
export const sellCustomPieces = (ids, orderNo) => (ids?.length && ids.every(sample)
  ? Promise.resolve(ids.map((id) => ({ id, result: "sold" })))
  : call("design_custom_pieces_sell", { p_ids: (ids || []).filter((i) => !sample(i)), p_order_no: orderNo }));
/** Order cancelled / revoked: its pieces become available again. Never throws. */
export async function returnCustomPieces(ids, orderNo) {
  if (!ids?.length) return 0;
  const { data, error } = await supabase.rpc("design_custom_pieces_return", { p_ids: ids, p_order_no: orderNo });
  if (error) { console.warn("Custom pieces not returned:", error.message); return 0; }
  return data || 0;
}

export function readCustomHolds() {
  try {
    const v = JSON.parse(sessionStorage.getItem(CUSTOM_HELD_KEY) || "[]");
    return Array.isArray(v) ? v.filter(Boolean) : [];
  } catch { return []; }
}
export function writeCustomHolds(ids) {
  try {
    const u = [...new Set((ids || []).filter(Boolean))];
    if (u.length) sessionStorage.setItem(CUSTOM_HELD_KEY, JSON.stringify(u));
    else sessionStorage.removeItem(CUSTOM_HELD_KEY);
  } catch { /* storage blocked: holds run out on time */ }
}

/** "Emerald Green, Velvet, Long Kurta, Palazzo, Light Dupatta" */
export const pieceChoiceText = (p) =>
  [p?.colour, p?.fabric, p?.top, p?.bottom, p?.dupatta, p?.extra].map((v) => String(v ?? "").trim()).filter(Boolean).join(", ");

/** "Bust 38, Waist 31" from { Bust: 38, Waist: 31 } (flat) or { Kurta: { Bust: 38 } } (by garment). */
export function measurementsText(m) {
  const parts = [];
  const add = (k, v) => { if (v !== "" && v != null) parts.push(`${k} ${v}`); };
  Object.entries(m || {}).forEach(([k, v]) => {
    if (v && typeof v === "object") Object.entries(v).forEach(([f, x]) => add(`${k} ${f}`, x));
    else add(k, v);
  });
  return parts.join(", ");
}

/**
 * The order line for a custom piece, sold as-is: every choice is the piece's,
 * the price is the piece's, and it is always Custom.
 */
export function customPieceLineFields(piece, design, advancePct) {
  const p = design?.product || {};
  const hasDup = !!piece.dupatta && !/^without/i.test(piece.dupatta);
  const choiceText = pieceChoiceText(piece);
  return {
    is_design: true,
    design_id: p.id,
    design_name: p.name,
    product_name: choiceText ? `${p.name} - ${choiceText} (custom piece ${piece.code})` : `${p.name} (custom piece ${piece.code})`,
    price: Math.round(Number(piece.price) || 0),
    discount_exempt: 0,
    price_parts: [{ label: "Custom piece price", amount: Math.round(Number(piece.price) || 0) }],
    fabric: piece.fabric || null,
    top: piece.top || "",
    bottom: piece.bottom || "",
    dupatta_type: hasDup ? piece.dupatta : null,
    includes_dupatta: hasDup,
    design_colour: piece.colour || null,
    design_extra: piece.extra || "",
    size: piece.size,
    variation_id: null,
    listed_combination: false,
    fulfilment: "ready",
    payment_order_type: "Custom",
    custom_why: ["Custom piece from stock"],
    advance_pct: advancePct,
    custom_piece_id: piece.id,
    custom_piece_code: piece.code,
    customised: piece.customised,
    piece_measurements: piece.measurements || {},
    custom_piece_photo: piece.photo_url || null,
    ...(piece.photo_url ? { image_url: piece.photo_url } : {}),
  };
}
