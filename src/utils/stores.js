// ============================================================
// The physical stores: one list for every screen (December 2026).
//
//   GK Delhi Store   renamed from "Delhi Store". New orders: SB-GK2-…
//                    Old orders keep their SB-DLC-… numbers and saved values;
//                    they are shown under the new name.
//   Ambawatta Store  new store. Orders: SB-AMB-…
//   Ludhiana Store   unchanged. Orders: SB-LDHC-…
//
// `key` is the stored channel key (order_components.channel_key and friends),
// `category` the product store_category, `pickup` what a store-pickup order
// saves in mode_of_delivery. `oldPickup` lists earlier saved values that still
// mean this store. Ambawatta is matched before Delhi, so an address or name
// that also says "Delhi" can never put it under GK Delhi.
// ============================================================

export const STORES = [
  {
    key: "delhi",
    label: "GK Delhi Store",
    short: "GK Delhi",
    category: "Delhi",
    prefixes: ["GK2", "DLC"],
    pickup: "GK Delhi Store",
    oldPickup: ["Delhi Store"],
    address: "S-208, Greater Kailash II, Basement, New Delhi, Delhi 110048",
    city: "Delhi",
    color: "#2e7d32",
    chartColor: "#d5b85a",
  },
  {
    key: "ambawatta",
    label: "Ambawatta Store",
    short: "Ambawatta",
    category: "Ambawatta",
    prefixes: ["AMB"],
    pickup: "Ambawatta Store",
    oldPickup: [],
    address: "H5/11, Kalka Das Marg, Ambawatta -1, Mehrauli, New Delhi 110030",
    city: "Delhi",
    color: "#ef6c00",
    chartColor: "#c17c3a",
  },
  {
    key: "ludhiana",
    label: "Ludhiana Store",
    short: "Ludhiana",
    category: "Ludhiana",
    prefixes: ["LDHC"],
    pickup: "Ludhiana Store",
    oldPickup: [],
    address: "S.C.O no. 22, Sun View Plaza Ludhiana, Punjab 142027",
    city: "Ludhiana",
    color: "#00897b",
    chartColor: "#8B7355",
  },
];

export const STORE_LABELS = STORES.map((s) => s.label);
export const storeByKey = (key) => STORES.find((s) => s.key === key) || null;
export const storeByLabel = (label) => STORES.find((s) => s.label === label) || null;

/** The store an order-number code belongs to: "GK2" / "DLC" → GK Delhi. */
export const storeByPrefix = (prefix) => {
  const p = String(prefix || "").trim().toUpperCase();
  return p ? STORES.find((s) => s.prefixes.includes(p)) || null : null;
};

/**
 * The store a salesperson's (messy) store_name means. Handles the old
 * spellings: "Delhi", "DLC", "Delhi Store", "GK Delhi Store"; "Ludhiana",
 * "ldhc", "llc"; "Ambawatta", "Ambawata", "AMB". null when unclear.
 */
export const storeByName = (name) => {
  const s = String(name || "").trim().toLowerCase();
  if (!s) return null;
  if (s.includes("ambawat") || s === "amb") return storeByKey("ambawatta");
  if (s.includes("delhi") || s === "dlc" || s === "gk2" || /\bgk\b/.test(s)) return storeByKey("delhi");
  if (s.includes("ludhiana") || s.includes("ldhc") || s.includes("llc")) return storeByKey("ludhiana");
  return null;
};

/** The store a saved mode_of_delivery picks up from, or null (home delivery, warehouse…). */
export const storeByPickup = (mode) => {
  const m = String(mode || "").trim().toLowerCase();
  if (!m) return null;
  return STORES.find((s) => [s.pickup, ...s.oldPickup].some((v) => v.toLowerCase() === m)) || null;
};

/** Every saved value that means a store pickup, old and new. */
export const PICKUP_VALUES = STORES.flatMap((s) => [s.pickup, ...s.oldPickup]);

/** The delivery choices staff pick from on new orders. */
export const DELIVERY_CHOICES = ["Home Delivery", ...STORES.map((s) => s.pickup)];

/**
 * Store filter match on an order's saved salesperson_store: "Delhi Store"
 * (old) and "GK Delhi Store" (new) both count as the GK Delhi Store. Values
 * that are not stores (B2B, Exhibition…) must match exactly.
 */
export const salespersonStoreIs = (order, label) => {
  const st = storeByLabel(label);
  return st ? storeByName(order?.salesperson_store)?.key === st.key : order?.salesperson_store === label;
};

/**
 * The name to SHOW for a saved store or pickup value: "Delhi Store" (staff
 * rows, and every order placed from them) reads "GK Delhi Store". Every filter,
 * list, chart, export and PDF goes through this, so old and new orders share
 * one name. Only the exact old names change: "WH Delhi" (the warehouse), B2B,
 * Exhibition, "Home Delivery"… come back as they are. Never save the result.
 */
const SHOWN_NAMES = Object.fromEntries(STORES.flatMap((s) =>
  [s.label, s.pickup, ...s.oldPickup].map((v) => [v.toLowerCase(), s.label])));
export const storeNameOf = (value) => {
  const v = String(value ?? "").trim();
  return SHOWN_NAMES[v.toLowerCase()] || v;
};

/** The same, inside a longer text such as "Delhi Store, Website". */
export const storeNamesIn = (text) => String(text ?? "").split(", ").map(storeNameOf).join(", ");

/**
 * Delivery choices for an edit form, as { value, label }. An order saved with
 * the old pickup name keeps that value (nothing changes unless staff pick
 * another), shown once under the new name.
 */
export const deliveryChoicesFor = (current) => {
  const list = DELIVERY_CHOICES.map((v) => ({ value: current && storeNameOf(current) === v ? current : v, label: v }));
  return current && !list.some((c) => c.value === current) ? [...list, { value: current, label: storeNameOf(current) }] : list;
};
