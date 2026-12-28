import { supabase } from "../lib/supabaseClient";
import { storeByName, storeByPrefix } from "./stores";
import { canonicalSize } from "../screens/StockRoom/stockRoomModel";

// ============================================================
// Where ready pieces are (r59_01): shown on the order form and in the SA's
// inventory, saved on the order line as `stock_place`:
//   { id, name, size, transfer }  sold from that location (transfer = not the SA's own store)
//   { id: null }                  sold, location to be confirmed by the inventory team
//   no stock_place                an order from before, or a made-to-order line
// Which stores exist and what they hold is read through database functions,
// because the order form is often open in the client's own login.
// ============================================================

const storeOf = (l) => (l?.order_prefixes || []).map(storeByPrefix).find(Boolean) || (l?.kind === "store" ? storeByName(l.name) : null);
/** "GK Delhi" for the GK Delhi Store; other locations keep their name. */
export const placeName = (l) => storeOf(l)?.short || l?.name || "";

let locationsOnce = null;
/** Every active location, or null when r59_01 is not on this database (then no locations are shown at all). */
export function loadLocations() {
  if (!locationsOnce) {
    locationsOnce = supabase.rpc("stock_order_locations").then(({ data, error }) => {
      if (error || !Array.isArray(data)) { locationsOnce = null; return null; }
      return data;
    });
  }
  return locationsOnce;
}

/** Location by location stock of one product: [{ variation_id, size, location_id, qty }], or null when it can't be read. */
export async function loadPlaces(productId) {
  const { data, error } = await supabase.rpc("stock_order_places", { p_product: productId });
  if (error || !Array.isArray(data)) { console.warn("Stock by location not loaded:", error?.message); return null; }
  return data;
}

const sameSize = (a, b) => canonicalSize(a) === canonicalSize(b);

/**
 * The places one ready size can be sold from, the SA's own store first.
 * Never more in all than `free`: when the locations' counts say more than the
 * total (a sale not yet taken off a location), the last places are cut.
 * What no location accounts for is one last entry with id null ("to confirm").
 *
 * @param rows       loadPlaces()
 * @param locations  loadLocations()
 * @param lines      the other lines of this order (their pieces are spoken for)
 * @returns {{ id, name, size, qty, own }[]}  [] when locations are not available
 */
export function placesFor({ rows, locations, variationId = null, size, free, storeName, lines = [], productId }) {
  if (!rows || !locations || !(free > 0)) return [];
  const mine = storeByName(storeName)?.key;
  const taken = (id) => lines
    .filter((it) => it.product_id === productId && (it.variation_id || null) === variationId && it.stock_place?.id === id && sameSize(it.size, size))
    .reduce((n, it) => n + (Number(it.quantity) || 1), 0);
  const list = locations
    .filter((l) => l.for_orders)
    .map((l) => {
      const row = rows.find((r) => r.location_id === l.id && (r.variation_id || null) === variationId && sameSize(r.size, size));
      return { id: l.id, name: placeName(l), size: row?.size || size, qty: (Number(row?.qty) || 0) - taken(l.id), own: !!mine && storeOf(l)?.key === mine };
    })
    .filter((p) => p.qty > 0)
    .sort((a, b) => Number(b.own) - Number(a.own)); // otherwise the Stock Room's order
  let left = free;
  const out = [];
  list.forEach((p) => {
    const qty = Math.min(p.qty, left);
    if (qty > 0) { out.push({ ...p, qty }); left -= qty; }
  });
  if (left > 0) out.push({ id: null, name: "", size, qty: left, own: false });
  return out;
}

/** What is saved on the order line. */
export const placeField = (p) => (p?.id ? { id: p.id, name: p.name, size: p.size, transfer: !p.own } : { id: null });

/** Short words for one line of an order: { text, kind } or null (nothing to say). */
export function placeLabel(item) {
  const p = item?.stock_place;
  if (!p) return null;
  if (!p.id) return { text: "Location to confirm", kind: "ask" };
  return p.transfer ? { text: `Transfer from ${p.name}`, kind: "move" } : { text: p.name, kind: "own" };
}

/**
 * The order was placed: take its ready pieces off the chosen locations.
 * Never blocks the order. Gives back the lines as saved (one whose location no
 * longer had the piece now says "to confirm"), or null when nothing was done.
 */
export async function takeFromPlaces(orderId, items) {
  if (!orderId || !(items || []).some((it) => it?.stock_place?.id && !it.custom_piece_id)) return null;
  try {
    const { data, error } = await supabase.rpc("stock_order_take", { p_order: orderId });
    if (error) throw error;
    return Array.isArray(data) ? data : null;
  } catch (e) {
    console.error("Stock locations not updated (the order is placed):", e.message);
    return null;
  }
}

/** The order was cancelled or revoked: its pieces go back to the same locations. Never throws. */
export async function returnToPlaces(order) {
  if (!order?.id || !(order.items || []).some((it) => it?.stock_place?.id && !it.custom_piece_id)) return;
  try {
    const { error } = await supabase.rpc("stock_order_return", { p_order: order.id });
    if (error) throw error;
  } catch (e) {
    console.error("Stock locations not put back (the order is cancelled):", e.message);
  }
}
