import formatDate from "../../utils/formatDate";
import formatIndianNumber from "../../utils/formatIndianNumber";
import { itemGroupName } from "../../utils/itemGroupName";
import { storeByName, storeByPickup, storeNameOf } from "../../utils/stores";
import { getOrderChannelLabel, getOrderStatusLabel } from "../../utils/barcodeService";
import { cleanMerchandiserName } from "../../utils/merchandiserName";
import { designKey, orderItemShares, orderRevenue } from "./ceoInsights";

// ============================================================
// The full list behind a card: what "View Details" shows and what CSV saves.
// One description of the columns serves both, so they can never differ.
//
// A list is { title, sub, note, name, columns, rows, layerOf }. `layerOf(row)`
// says which panel a row opens. No screen code here.
// ============================================================

const make = (type) => (key, label, more = {}) => ({ key, label, type, right: type !== "text", ...more });
export const text = make("text");
export const money = make("money");
export const count = make("count");
export const rate = make("rate");
export const day = make("day");

export const rawOf = (c, r) => (c.value ? c.value(r) : r[c.key]);
/** As read on screen. */
export function shownOf(c, r) {
  const v = rawOf(c, r);
  if (v == null || v === "") return "–";
  if (c.type === "money") return `₹${formatIndianNumber(Math.round(Number(v) || 0))}`;
  if (c.type === "count") return (Number(v) || 0).toLocaleString("en-IN");
  if (c.type === "rate") return `${(Number(v) || 0).toFixed(1)}%`;
  if (c.type === "day") return formatDate(v);
  return String(v);
}
/** As saved in the file: plain numbers, so a sheet can add them up. */
export function savedOf(c, r) {
  const v = rawOf(c, r);
  if (v == null || v === "") return "";
  if (c.type === "money") return Math.round(Number(v) || 0);
  if (c.type === "rate") return Number((Number(v) || 0).toFixed(1));
  if (c.type === "day") return formatDate(v);
  return v;
}
export const fileOf = (list, rows = list.rows) => ({
  filename: String(list.name || list.title || "list").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""),
  headers: list.columns.map((c) => c.label),
  rows: rows.map((r) => list.columns.map((c) => savedOf(c, r))),
});
/** Rows with the words typed, in any column. */
export function findRows(list, words) {
  const q = String(words || "").trim().toLowerCase();
  if (!q) return list.rows;
  return list.rows.filter((r) => list.columns.some((c) => c.type === "text" && String(rawOf(c, r) ?? "").toLowerCase().includes(q)));
}

// ---- Orders ----------------------------------------------------------------

const garments = (o) => (o.items || []).filter((it) => it && !it.is_charge);
const qtyOf = (it) => Number(it.quantity) || 1;
const unique = (list) => [...new Set(list.filter(Boolean))];

/** Is this line that design? A design with options is one design, and capitals do not make another. */
export const isDesign = (name) => {
  const key = designKey(name);
  return (it) => !!it && [itemGroupName(it, ""), it.product_name].some((n) => n && designKey(n) === key);
};

/**
 * What an order line-up shows. Without `focus`, the first design and how many
 * more. With it (a list opened from a design, size or colour), only the lines
 * it was opened for, with their own pieces and their own share of the order.
 */
export function orderLook(o, focus) {
  const all = garments(o);
  const picked = focus ? all.filter(focus) : [];
  const names = unique(all.map((it) => it.product_name));
  if (!picked.length) {
    return { image: all[0]?.image_url || null, name: names[0] || "–", more: Math.max(0, all.length - 1), title: names.join(", "), focused: false, pieces: all.reduce((s, it) => s + qtyOf(it), 0), value: orderRevenue(o) };
  }
  const shares = orderItemShares(o);
  const mine = unique(picked.map((it) => it.product_name));
  return {
    image: picked.find((it) => it.image_url)?.image_url || null, name: mine.join(", "), title: mine.join(", "),
    more: all.length - picked.length, focused: true,
    pieces: picked.reduce((s, it) => s + qtyOf(it), 0),
    value: (o.items || []).reduce((s, it, i) => (picked.includes(it) ? s + shares[i] : s), 0),
  };
}

const codesOf = (o) => unique([...(o.items || []).flatMap((it) => it?.codes || []), o.discount_code].map((c) => String(c || "").trim().toUpperCase())).join(", ");
const soldBy = (o) => (o.is_b2b ? cleanMerchandiserName(o.merchandiser_name || o.salesperson) : o.salesperson) || "";

/** A list of orders. `more` adds columns of its own. */
export function orderList(orders, { focus, more = [], worth = orderRevenue, ...rest } = {}) {
  return {
    name: "orders", title: "Orders", ...rest, rows: orders || [],
    layerOf: (o) => ({ type: "order", order: o, focus }),
    columns: [
      text("order_no", "Order Number"),
      text("client", "Client", { value: (o) => o.delivery_name || "" }),
      text("phone", "Phone Number", { fileOnly: true, value: (o) => o.delivery_phone || "" }),
      text("email", "Email", { fileOnly: true, value: (o) => o.delivery_email || "" }),
      ...(focus ? [
        text("chosen", "Design", { value: (o) => orderLook(o, focus).name }),
        count("chosenPieces", "Pieces of This", { value: (o) => orderLook(o, focus).pieces }),
        money("chosenValue", "Value of This", { value: (o) => orderLook(o, focus).value, sum: true }),
        text("designs", "All Designs in the Order", { fileOnly: true, value: (o) => orderLook(o).title }),
      ] : [
        text("designs", "Designs", { value: (o) => orderLook(o).title }),
        count("pieces", "Pieces", { fileOnly: true, value: (o) => orderLook(o).pieces }),
      ]),
      ...more,
      money("value", "Order Value", { value: worth, sum: !focus }),
      money("discount", "Discount", { fileOnly: true, value: (o) => Number(o.discount_amount) || 0 }),
      text("codes", "Discount Code", { fileOnly: true, value: codesOf }),
      money("paid", "Amount Received", { fileOnly: true, value: (o) => Number(o.total_paid ?? o.advance_payment) || 0 }),
      money("balance", "Balance Due", { fileOnly: true, value: (o) => Math.max(0, Number(o.remaining_payment) || 0) }),
      text("status", "Status", { value: (o) => getOrderStatusLabel(o.status) }),
      day("created_at", "Order Date"),
      day("delivery_date", "Promised Date", { fileOnly: true }),
      day("delivered_at", "Delivered On", { fileOnly: true }),
      text("soldBy", "Sold By", { fileOnly: true, value: soldBy }),
      text("store", "Store", { fileOnly: true, value: (o) => storeNameOf(o.salesperson_store) }),
      text("channel", "Sales Channel", { fileOnly: true, value: getOrderChannelLabel }),
      text("city", "City", { fileOnly: true, value: cityOf }),
    ],
  };
}
export const discountColumn = money("given", "Discount Given", { value: (o) => Number(o.discount_amount) || 0, sum: true });

// ---- Where an order goes ---------------------------------------------------

const DELHI_PARTS = /^((north|south|east|west|central|new|old)\s*)+(delhi)?$|^delhi$|^shahdara$|^(greater kailash|gk)\b/i;
const CITY_NAMES = {
  gurgaon: "Gurugram", bangalore: "Bengaluru", "bengaluru urban": "Bengaluru", "bangalore urban": "Bengaluru", bombay: "Mumbai", "mumbai suburban": "Mumbai",
  calcutta: "Kolkata", "gautam buddha nagar": "Noida",
};
const titleCase = (s) => s.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
/**
 * The city an order was handed over in. Collected at a store: that store's city.
 * Otherwise the delivery city, with one name per city ("WEST", Delhi is Delhi).
 * "" when nothing is recorded.
 */
export function cityOf(o) {
  const mode = String(o?.mode_of_delivery || "").trim();
  const store = storeByPickup(mode) || (/^store pickup$/i.test(mode) ? storeByName(o.salesperson_store) : null);
  if (store) return store.city;
  const city = String(o?.delivery_city || "").replace(/[\s,.-]+$/, "").replace(/\s+/g, " ").trim();
  if (!city) return /^wh delhi$/i.test(mode) ? "Delhi" : "";
  const inDelhi = /delhi/i.test(o.delivery_state || "") || /delhi/i.test(city);
  if (inDelhi && DELHI_PARTS.test(city)) return "Delhi";
  return CITY_NAMES[city.toLowerCase()] || titleCase(city);
}

// ---- Discount codes --------------------------------------------------------

/** Two codes on one product: the percent codes take their percent, a flat code the rest, scaled to what was saved. */
export function splitCodes(item, percents = {}) {
  const codes = unique((item?.codes || []).map((c) => String(c || "").trim().toUpperCase()));
  const total = Number(item?.code_discount) || 0;
  if (!codes.length || total <= 0) return [];
  if (codes.length === 1) return [[codes[0], total]];
  const line = (Number(item.price) || 0) * qtyOf(item);
  const pctOf = (c) => percents[c] ?? (/^SB(\d+(\.\d+)?)$/.exec(c)?.[1] || null);
  const known = codes.map((c) => (pctOf(c) == null ? null : (line * Number(pctOf(c))) / 100));
  const flat = known.filter((v) => v == null).length;
  const left = Math.max(0, total - known.reduce((s, v) => s + (v || 0), 0));
  const parts = known.map((v) => (v == null ? left / flat : v));
  const sum = parts.reduce((s, v) => s + v, 0);
  return codes.map((c, i) => [c, sum > 0 ? (parts[i] / sum) * total : total / codes.length]);
}

/**
 * Discount given under each code. Store orders kept only the percentage until
 * codes were saved on each product, and the website sends no code at all:
 * those are named for what is known, never guessed.
 */
export function codeBoard(orders, percents) {
  const map = {};
  let total = 0;
  let coded = 0;
  const add = (o, name, saved, amount) => {
    if (!(amount > 0)) return;
    const row = map[name] || (map[name] = { name, saved, discount: 0, orders: [], amounts: {}, revenue: 0 });
    row.discount += amount;
    if (saved) coded += amount;
    if (!row.amounts[o.id]) { row.orders.push(o); row.revenue += orderRevenue(o); row.amounts[o.id] = 0; }
    row.amounts[o.id] += amount;
  };
  (orders || []).forEach((o) => {
    const given = Number(o.discount_amount) || 0;
    if (given <= 0) return;
    total += given;
    const lines = (o.items || []).flatMap((it) => splitCodes(it, percents));
    const onLines = lines.reduce((s, [, v]) => s + v, 0);
    const fit = onLines > given ? given / onLines : 1;
    lines.forEach(([c, v]) => add(o, c, true, v * fit));
    const rest = given - onLines * fit;
    if (rest <= 1) return;
    const own = String(o.discount_code || "").trim().toUpperCase();
    const pct = Number(o.discount_percent) || 0;
    if (lines.length) add(o, "Other Discount, No Code", false, rest);
    else if (own) add(o, own, true, rest);
    else if (o.shopify_order_id) add(o, "Website, Code Not Sent", false, rest);
    else if (o.is_b2b) add(o, "B2B, No Code", false, rest);
    else add(o, pct > 0 ? `${pct}% Off, Code Not Saved` : "Store, Code Not Saved", false, rest);
  });
  const rows = Object.values(map).map((r) => ({ ...r, count: r.orders.length, share: total ? (r.discount / total) * 100 : 0 }))
    .sort((a, b) => Number(b.saved) - Number(a.saved) || b.discount - a.discount);
  return { rows, total, coded, codedShare: total ? (coded / total) * 100 : 0 };
}
