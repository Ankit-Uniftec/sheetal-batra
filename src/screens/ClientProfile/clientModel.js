import { getItemCategory } from "../../utils/itemCategory";
import { isExchangeOrder } from "../../utils/exchange";
import {
  balanceOf, daysToDelivery, isCancelled, isClosed, isRevenue, orderAmount, productsOf, statusLabel,
} from "../SaDashboard/saModel";
import { storeNameOf } from "../../utils/stores";

// ============================================================
// The client profile's figures and filters, worked out from the client's
// orders, payments and store credit. No reading and no screens here.
// Sales, balances and statuses use the SA dashboard's rules (saModel), so a
// client shows the same figure everywhere.
// ============================================================
const DAY = 86400000;
const num = (v) => Number(v) || 0;
export const pieces = (o) => (o.items || []).filter((i) => !i.is_charge);
export const orderType = (o) => (o.is_alteration ? "Alteration" : isExchangeOrder(o) ? "Exchange" : o.is_gifting ? "Gift" : "Order");
export const cardStatus = (o) => (statusLabel(o) === "Delivered" ? "delivered" : o.status);
/** Alterations made at the warehouse are the warehouse's work, not something the client ordered. */
export const listed = (orders) => orders.filter((o) => !(o.is_alteration && o.alteration_location !== "In-Store"));

// ---------- orders: search, filters, sort ----------
export const DELIVERY_FILTERS = [
  { value: "late", label: "Late" }, { value: "week", label: "Due in 7 days" },
  { value: "later", label: "Due later" }, { value: "done", label: "Delivered" },
];
export const PAY_FILTERS = [{ value: "due", label: "Balance due" }, { value: "paid", label: "Fully paid" }];
export const ORDER_SORTS = [
  { value: "new", label: "Newest first" }, { value: "old", label: "Oldest first" }, { value: "big", label: "Highest amount first" },
  { value: "due", label: "Biggest balance first" }, { value: "delivery", label: "Next delivery first" },
];

export function deliveryState(o) {
  if (statusLabel(o) === "Delivered") return "done";
  if (isClosed(o)) return "";
  const d = daysToDelivery(o);
  return d == null ? "" : d < 0 ? "late" : d <= 7 ? "week" : "later";
}
const owes = (o) => (isCancelled(o) ? 0 : balanceOf(o));

const uniq = (list) => [...new Set(list.filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b)));
/** Only the choices this client's orders really have. */
export const orderChoices = (orders) => ({
  status: uniq(orders.map(statusLabel)),
  type: uniq(orders.map(orderType)),
  category: uniq(orders.flatMap((o) => pieces(o).map(getItemCategory))),
  size: uniq(orders.flatMap((o) => pieces(o).map((i) => i.size))),
  mode: uniq(orders.map((o) => storeNameOf(o.mode_of_delivery))),
  store: uniq(orders.map((o) => storeNameOf(o.salesperson_store))),
  sa: uniq(orders.map((o) => o.salesperson)),
});

export function filterOrders(orders, f, inPeriod = () => true) {
  const t = String(f.q || "").trim().toLowerCase();
  const list = orders.filter((o) => {
    if (f.status && statusLabel(o) !== f.status) return false;
    if (f.type && orderType(o) !== f.type) return false;
    if (f.delivery && deliveryState(o) !== f.delivery) return false;
    if (f.pay && (isCancelled(o) || (f.pay === "due") !== (owes(o) > 0))) return false;
    if (f.category && !pieces(o).some((i) => getItemCategory(i) === f.category)) return false;
    if (f.size && !pieces(o).some((i) => i.size === f.size)) return false;
    if (f.mode && storeNameOf(o.mode_of_delivery) !== f.mode) return false;
    if (f.store && storeNameOf(o.salesperson_store) !== f.store) return false;
    if (f.sa && o.salesperson !== f.sa) return false;
    if (!inPeriod(o.created_at)) return false;
    return !t || [o.order_no, productsOf(o), statusLabel(o), o.delivery_address, o.salesperson, ...pieces(o).map((i) => i.sku_id)]
      .some((v) => String(v || "").toLowerCase().includes(t));
  });
  const at = (o) => new Date(o.created_at).getTime();
  const next = (o) => (isClosed(o) || !o.delivery_date ? Infinity : new Date(o.delivery_date).getTime());
  const by = {
    new: (a, b) => at(b) - at(a), old: (a, b) => at(a) - at(b), big: (a, b) => orderAmount(b) - orderAmount(a),
    due: (a, b) => owes(b) - owes(a) || at(b) - at(a),
    delivery: (a, b) => (next(a) === next(b) ? at(b) - at(a) : next(a) - next(b)),
  };
  return list.sort(by[f.sort] || by.new);
}

// ---------- summary ----------
export function summary(orders) {
  const sales = orders.filter(isRevenue);
  const spend = sales.reduce((s, o) => s + orderAmount(o), 0);
  const dates = orders.map((o) => o.created_at).filter(Boolean).sort();
  return {
    orders: orders.length, cancelled: orders.filter(isCancelled).length, sales: sales.length, spend,
    average: sales.length ? spend / sales.length : 0,
    due: orders.reduce((s, o) => s + owes(o), 0), dueOrders: orders.filter((o) => owes(o) > 0).length,
    first: dates[0] || null, last: dates[dates.length - 1] || null,
  };
}

/** Sales by year, newest first. */
export function byYear(orders) {
  const m = new Map();
  orders.filter(isRevenue).forEach((o) => {
    const y = String(new Date(o.created_at).getFullYear());
    const r = m.get(y) || { year: y, value: 0, count: 0 };
    r.value += orderAmount(o); r.count += 1; m.set(y, r);
  });
  return [...m.values()].sort((a, b) => b.year - a.year);
}

const colour = (c) => (typeof c === "string" ? c : c?.name || "");
function top(list, n = 3) {
  const m = new Map();
  list.filter(([k]) => k).forEach(([k, q]) => m.set(k, (m.get(k) || 0) + q));
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, count]) => ({ name, count }));
}
/** What the client keeps choosing, from the orders that were not cancelled. */
export function tastes(orders) {
  const good = orders.filter((o) => !isCancelled(o) && !o.is_alteration);
  const items = good.flatMap((o) => pieces(o).map((i) => [i, num(i.quantity) || 1]));
  return {
    sizes: top(items.map(([i, q]) => [i.size, q])),
    tops: top(items.map(([i, q]) => [i.top, q])),
    bottoms: top(items.map(([i, q]) => [i.bottom, q])),
    colours: top(items.map(([i, q]) => [colour(i.top_color) || colour(i.color), q])),
    categories: top(items.map(([i, q]) => [getItemCategory(i), q])),
    extras: top(items.flatMap(([i, q]) => (i.extras || []).map((x) => [x.name, q]))),
    delivery: top(good.map((o) => [storeNameOf(o.mode_of_delivery), 1]), 1),
  };
}

/** Every design the client has bought, latest first, with the order it was last on. */
export function designsBought(orders) {
  const m = new Map();
  orders.filter(isRevenue).forEach((o) => pieces(o).forEach((i) => {
    if (!i.product_name) return;
    const r = m.get(i.product_name);
    if (!r) m.set(i.product_name, { name: i.product_name, image: i.image_url, count: num(i.quantity) || 1, order: o });
    else { r.count += num(i.quantity) || 1; if (new Date(o.created_at) > new Date(r.order.created_at)) { r.order = o; r.image = i.image_url || r.image; } }
  }));
  return [...m.values()].sort((a, b) => new Date(b.order.created_at) - new Date(a.order.created_at));
}

/** Every address orders were sent to, latest first. */
export function addresses(orders) {
  const m = new Map();
  [...orders].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).forEach((o) => {
    if (!o.delivery_address || o.mode_of_delivery !== "Home Delivery") return;
    const text = [o.delivery_address, o.delivery_city, o.delivery_state, o.delivery_pincode, o.delivery_country].filter(Boolean).join(", ");
    const key = text.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (!m.has(key)) m.set(key, { text, last: o.created_at, count: 0 });
    m.get(key).count += 1;
  });
  return [...m.values()];
}

// ---------- payments ----------
function orderTimeParts(o) {
  const raw = String(o.payment_mode || "").trim();
  if (raw.startsWith("[")) {
    try {
      const parts = JSON.parse(raw).filter((p) => p?.mode && num(p.amount) > 0);
      if (Math.abs(parts.reduce((s, p) => s + num(p.amount), 0) - num(o.advance_payment)) < 1) return parts.map((p) => ({ mode: p.mode, amount: num(p.amount) }));
      return [{ mode: "Split payment", amount: num(o.advance_payment) }];
    } catch { /* not a list: shown as written */ }
  }
  return [{ mode: raw || "Not recorded", amount: num(o.advance_payment) }];
}
/** Every payment on the orders, newest first: with the order, then each later one. */
export function paymentRows(orders, later) {
  const rows = [];
  orders.forEach((o) => {
    const mine = (later || []).filter((p) => p.order_id === o.id);
    if (num(o.advance_payment) > 0) orderTimeParts(o).forEach((p, i) => rows.push({ id: `${o.id}-a${i}`, order: o, at: o.created_at, what: "With the order", ...p }));
    mine.forEach((p) => rows.push({ id: p.id, order: o, at: p.paid_at, what: "Later payment", mode: p.payment_mode || "Not recorded", amount: num(p.amount) }));
    // The order's own total is the truth: anything the two lists above miss is shown, never dropped.
    const known = num(o.advance_payment) + mine.reduce((s, p) => s + num(p.amount), 0);
    const rest = later && o.total_paid != null ? num(o.total_paid) - known : 0;
    if (rest >= 1) rows.push({ id: `${o.id}-r`, order: o, at: null, what: "On the order, date not recorded", mode: "Not recorded", amount: rest });
  });
  return rows.sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));
}

// ---------- store credit ----------
export const CREDIT_KIND = {
  opening: "Opening balance", return: "Given for a return", exchange: "Given for an exchange", use: "Used on an order", adjustment: "Adjustment",
};
/**
 * The credit history, newest first. Credit used on orders placed before the
 * history was kept is added from the orders themselves, without a balance.
 */
export function creditRows(ledger, orders) {
  const byId = Object.fromEntries(orders.map((o) => [o.id, o]));
  const byNo = Object.fromEntries(orders.map((o) => [o.order_no, o]));
  const rows = (ledger || []).map((r) => ({
    id: r.id, at: r.created_at, kind: r.kind, amount: num(r.amount), after: r.balance_after == null ? null : num(r.balance_after),
    orderNo: r.order_no || byId[r.order_id]?.order_no || "", order: byId[r.order_id] || byNo[r.order_no] || null,
  }));
  const used = new Set(rows.filter((r) => r.kind === "use").map((r) => r.orderNo));
  orders.forEach((o) => {
    if (num(o.store_credit_used) > 0 && !used.has(o.order_no)) {
      rows.push({ id: `${o.id}-u`, at: o.created_at, kind: "use", amount: -num(o.store_credit_used), after: null, orderNo: o.order_no, order: o });
    }
  });
  return rows.sort((a, b) => new Date(b.at) - new Date(a.at));
}
/** What the client can spend today, and what the expiry date says. */
export function creditNow(profile, now = new Date()) {
  const balance = num(profile?.store_credit);
  const until = profile?.store_credit_expiry ? String(profile.store_credit_expiry).slice(0, 10) : null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const daysLeft = until ? Math.round((new Date(`${until}T00:00:00`) - today) / DAY) : null;
  const expired = balance > 0 && daysLeft !== null && daysLeft < 0;
  return { usable: expired ? 0 : balance, balance, until, daysLeft, expired };
}
