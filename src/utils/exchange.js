import { extrasTotalOf } from "./orderLine";
import { supabase } from "../lib/supabaseClient";

// ============================================================
// Exchange orders (db r42_01).
//
// An exchange creates an EXCHANGE ORDER (SB-…-E, -E2, …) linked to the order
// whose items come back, and tracks the returned piece:
//   awaiting return -> received -> accepted (stock / half-made / …) | rejected
//
// Same product (new size or replacement): created straight away, nothing to pay,
//   production starts at once.
// Different product: picked in the order form; the returned value is a credit on
//   it. Dearer -> the client pays the difference; cheaper -> store credit.
//   Production waits until the returned piece is accepted, except our-fault ones.
// ============================================================

/** Mirrors exchange_reasons (r42_01): the current reasons plus the new ones. */
export const EXCHANGE_REASONS = [
  { value: "size_issue", label: "Size issue", ourFault: false },
  { value: "fit_not_meet_expectations", label: "Fit did not meet expectations", ourFault: false },
  { value: "style_preference_changed", label: "Style preference changed", ourFault: false },
  { value: "fabric_or_finish_concern", label: "Fabric or finish concern", ourFault: false },
  { value: "color_variation", label: "Colour variation (different from expected)", ourFault: false },
  { value: "client_not_like_product", label: "Client did not like the product", ourFault: false },
  { value: "client_not_like_quality", label: "Client did not like the quality", ourFault: false },
  { value: "defect_damage", label: "Defect or damage (our fault)", ourFault: true },
  { value: "wrong_item", label: "Wrong item delivered (our fault)", ourFault: true },
  { value: "other", label: "Other", ourFault: false },
];
export const reasonOf = (code) => EXCHANGE_REASONS.find((r) => r.value === code) || null;

export const EXCHANGE_TYPES = [
  { value: "same_product", label: "Same product: new size or replacement" },
  { value: "different_product", label: "Different product or colour" },
];

export const RETURN_STATUS_LABELS = {
  awaiting_return: "Waiting for the returned piece",
  received: "Piece received, to inspect",
  accepted: "Piece accepted",
  rejected: "Piece rejected",
};

export const DISPOSITIONS = [
  { value: "ready_stock", label: "Back to ready stock" },
  { value: "half_made", label: "Half-made (reuse parts)" },
  { value: "alteration", label: "Needs alteration, then stock" },
  { value: "scrap", label: "Scrap" },
];
export const dispositionLabel = (v) => DISPOSITIONS.find((d) => d.value === v)?.label || v || "";

export const RECEIVED_LOCATIONS = ["Store", "Warehouse"];

export const SIZES = ["XXS", "XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL", "5XL", "6XL"];

export const PHOTO_BUCKET = "exchange-files";
export const MAX_PHOTOS = 5;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

const DAY = 864e5;
const statusOf = (o) => String(o?.status || "").toLowerCase();
const orderValue = (o) => Number(o?.net_total ?? o?.grand_total_after_discount ?? o?.grand_total ?? 0) || 0;

/** Is this an exchange order (SB-…-E)? */
export const isExchangeOrder = (o) => o?.is_exchange === true || /-E\d*$/i.test(String(o?.order_no || ""));

/**
 * Why an order can't be exchanged or returned under the normal rules (custom,
 * international, paid with store credit, gift certificate, extras). The same
 * list the order history screen has always shown.
 */
export function nonReturnableReasons(order) {
  const item = order?.items?.[0] || {};
  const reasons = [];
  if (order?.payment_order_type === "Custom") reasons.push("Custom order");
  if (order?.delivery_country && order.delivery_country.toLowerCase() !== "india") reasons.push("International order");
  if (Number(order?.store_credit_used) > 0 && !order?.is_gifting) reasons.push("Store credit order");
  if ((order?.is_gift_certificate || item.is_gift_certificate) && !order?.is_gifting) reasons.push("Gift certificate");
  if (item.extras && item.extras.length > 0) reasons.push("Customized with extras");
  return reasons;
}

/** Within the exchange window? 72 hours after delivery; gifting: 30 days from purchase. */
export function inExchangeWindow(order, now = Date.now()) {
  if (statusOf(order) !== "delivered") return false;
  if (order?.is_gifting) return !!order.created_at && now - new Date(order.created_at).getTime() <= 30 * DAY;
  return !!order?.delivered_at && now - new Date(order.delivered_at).getTime() <= 72 * 36e5;
}

/**
 * Can this order be exchanged, and how?
 * @returns {{ canOpen:boolean, normalOk:boolean, problems:string[], message:string }}
 *   canOpen   the Exchange button shows (any delivered order)
 *   normalOk  within the rules; otherwise any reason can still be used, with a note saying why (r51_06)
 */
export function exchangeEligibility(order, now = Date.now()) {
  if (statusOf(order) !== "delivered") {
    return { canOpen: false, normalOk: false, problems: [], message: "Only a delivered order can be exchanged." };
  }
  const problems = nonReturnableReasons(order);
  if (!inExchangeWindow(order, now)) problems.push(order?.is_gifting ? "More than 30 days since purchase" : "More than 72 hours since delivery");
  return {
    canOpen: true,
    normalOk: problems.length === 0,
    problems,
    message: problems.length ? `Outside the exchange rules: ${problems.join(", ")}. You can still exchange it: write why below.` : "",
  };
}

/**
 * A line's weight when the paid amount is shared out: price x quantity + extras,
 * less its own collector-code discount when the order has codes on chosen
 * products (code_discount, utils/codeScope.js). Same as exchange_item_gross (r52_01).
 */
export const itemGross = (item) =>
  Math.max(0, (Number(item?.price) || 0) * Math.max(Number(item?.quantity) || 1, 1) + extrasTotalOf(item) - (Number(item?.code_discount) || 0));

/**
 * The value given back for these items: their share of what the client paid
 * (after discounts). The database works it out the same way and has the last word.
 */
export function returnedValue(order, indices) {
  const items = Array.isArray(order?.items) ? order.items : [];
  const idx = [...new Set(indices || [])].filter((i) => i >= 0 && i < items.length);
  if (!idx.length) return 0;
  const value = orderValue(order);
  const all = items.reduce((s, it) => s + itemGross(it), 0);
  if (idx.length === items.length || all <= 0) return value;
  return Math.round((value * idx.reduce((s, i) => s + itemGross(items[i]), 0) / all) * 100) / 100;
}

/** The next exchange number for display (the database gives the real one). */
export function exchangeOrderNo(rootOrderNo, n) {
  return `${rootOrderNo}-E${n > 1 ? n : ""}`;
}

/**
 * Money on an exchange order placed through the order form.
 * @param newValue  what the new order comes to after discounts/shipping
 * @param credit    the value given back
 * @returns {{ used:number, payable:number, leftOver:number }}
 */
export function exchangeMoney(newValue, credit) {
  const n = Math.max(0, Number(newValue) || 0);
  const c = Math.max(0, Number(credit) || 0);
  const used = Math.min(n, c);
  return { used, payable: Math.round((n - used) * 100) / 100, leftOver: Math.round((c - used) * 100) / 100 };
}

/**
 * The exchange order for a same-product exchange: the original's client,
 * delivery and salesperson, with the given-back items in their new size.
 * Money is zero (the database sets it).
 */
export function buildSameProductOrder(original, indices, newSizes = {}, salesperson = {}) {
  const items = (original?.items || [])
    .map((it, i) => ({ it, i }))
    .filter(({ i }) => indices.includes(i))
    .map(({ it, i }) => ({ ...it, size: newSizes[i] || it.size, exchanged_from_size: it.size || null }));
  return {
    delivery_name: original.delivery_name,
    delivery_email: original.delivery_email,
    delivery_phone: original.delivery_phone,
    delivery_country: original.delivery_country,
    delivery_address: original.delivery_address,
    delivery_city: original.delivery_city,
    delivery_state: original.delivery_state,
    delivery_pincode: original.delivery_pincode,
    mode_of_delivery: original.mode_of_delivery,
    delivery_date: original.delivery_date,
    order_type: original.order_type,
    order_flag: original.order_flag || "Normal",
    payment_order_type: original.payment_order_type,
    is_gifting: original.is_gifting,
    salesperson: salesperson.name || original.salesperson,
    salesperson_phone: salesperson.phone || original.salesperson_phone,
    salesperson_email: (salesperson.email || original.salesperson_email || "").toLowerCase() || null,
    salesperson_store: salesperson.store || original.salesperson_store,
    items,
    total_quantity: items.reduce((s, it) => s + (Number(it.quantity) || 1), 0),
  };
}

/** Error text from Supabase, without the PL/pgSQL context lines. */
export const cleanError = (e) => String(e?.message || e || "").split("\n")[0];

/**
 * Create the exchange order and its journey (one database call). Barcodes are
 * minted straight away unless production waits for the returned piece.
 * @returns the new order row (+ exchange_id, production_waits, credit_issued)
 */
export async function createExchange(originalId, order, exchange) {
  const { data, error } = await supabase.rpc("create_exchange_order", {
    p_original_id: originalId, p_order: order, p_exchange: exchange,
  });
  if (error) throw new Error(cleanError(error));
  if (!data.production_waits) await mintExchangePieces(data);
  return data;
}

/** Barcodes for an exchange order (never blocks: the order is already saved). */
export async function mintExchangePieces(orderRow) {
  try {
    const { ensureOrderComponents } = await import("./barcodeService");
    await ensureOrderComponents(orderRow);
    return true;
  } catch (e) {
    console.error("Exchange barcodes not minted:", e);
    return false;
  }
}

export async function markPieceReceived(exchangeId, location, note) {
  const { error } = await supabase.rpc("exchange_mark_received", { p_exchange_id: exchangeId, p_location: location, p_note: note || null });
  if (error) throw new Error(cleanError(error));
}

/**
 * Accept or reject the returned piece. When the exchange order was waiting for
 * it, accepting mints its barcodes so production starts.
 */
export async function inspectPiece(exchangeId, accept, disposition, note) {
  const { data, error } = await supabase.rpc("exchange_inspect", {
    p_exchange_id: exchangeId, p_accept: accept, p_disposition: accept ? disposition : null, p_note: note || null,
  });
  if (error) throw new Error(cleanError(error));
  if (data?.start_production && data.exchange_order_id) {
    const { data: row } = await supabase.from("orders").select("*").eq("id", data.exchange_order_id).single();
    if (row) data.minted = await mintExchangePieces(row);
  }
  return data;
}

/** Exchanges touching these orders (as the original or as the exchange order). */
export async function loadExchanges(orderIds) {
  const ids = [...new Set((orderIds || []).filter(Boolean))];
  if (!ids.length) return [];
  const list = ids.join(",");
  const { data, error } = await supabase.from("order_exchanges").select("*")
    .or(`original_order_id.in.(${list}),exchange_order_id.in.(${list})`)
    .order("created_at", { ascending: true });
  if (error) {
    if (!/order_exchanges|does not exist|schema cache/i.test(error.message || "")) console.warn("Exchanges not loaded:", error.message);
    return [];
  }
  return data || [];
}

export async function uploadExchangePhotos(orderNo, files) {
  const urls = [];
  for (const f of files || []) {
    const path = `${orderNo}/${Date.now()}-${f.name.replace(/[^\w.-]+/g, "_")}`;
    const { error } = await supabase.storage.from(PHOTO_BUCKET).upload(path, f, { upsert: false });
    if (error) throw new Error(`Photo ${f.name} not uploaded: ${error.message}`);
    urls.push(supabase.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl);
  }
  return urls;
}

// ---- a different-product exchange travels through the order form -------------
const CTX_KEY = "exchangeOrder";

/** Remember the exchange while staff pick the new product in the order form. */
export const saveExchangeContext = (ctx) => sessionStorage.setItem(CTX_KEY, JSON.stringify(ctx));
export const readExchangeContext = () => {
  try { return JSON.parse(sessionStorage.getItem(CTX_KEY) || "null"); } catch { return null; }
};
export const clearExchangeContext = () => sessionStorage.removeItem(CTX_KEY);
