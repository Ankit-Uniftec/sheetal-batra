import { lineTotalOf } from "../../utils/orderLine";
import { itemGroupName } from "../../utils/itemGroupName";
import { designKey, nicerName } from "./ceoInsights";
import { count, day, money, text } from "./ceoLists";
import formatDate from "../../utils/formatDate";

// ============================================================
// Comms (barter, gifting, sourcing, personal orders) for the CEO's own page.
// The same rules as the Comms dashboard, so both show the same numbers. These
// orders are never part of any sales figure. No screen code here.
// ============================================================

export const ENGAGEMENTS = ["Barter", "Gifting", "Sourcing", "Personal order"];
export const NO_ENGAGEMENT = "Not Recorded";
const tidy = (v) => String(v || "").trim().replace(/\s+/g, " ");
const dateOnly = (v) => String(v || "").slice(0, 10);
const two = (n) => String(n).padStart(2, "0");
const dayOf = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

/** What the outfits would sell for: price times quantity, plus extras. */
export const notionalOf = (o) => (o.items || []).reduce((s, it) => s + lineTotalOf(it), 0);
export const isLiveComms = (o) => o.approval_status !== "rejected" && String(o.status || "").toLowerCase() !== "cancelled";
const engagementOf = (o) => (ENGAGEMENTS.includes(o.comms_engagement_type) ? o.comms_engagement_type : NO_ENGAGEMENT);
const isOut = (o) => o.comms_engagement_type === "Sourcing" && isLiveComms(o) && o.comms_return_status !== "Returned";
const isPrOrder = (o) => o.comms_engagement_type && o.comms_engagement_type !== "Personal order" && !["pending_approval", "rejected"].includes(o.approval_status);

/** Group by a typed-in field; spellings that differ only in capitals or spaces are one. */
export function groupComms(orders, valueOf) {
  const map = {};
  (orders || []).forEach((o) => {
    const raw = tidy(valueOf(o));
    if (!raw) return;
    const k = raw.toLowerCase();
    const g = map[k] || (map[k] = { key: k, spellings: {}, value: 0, notional: 0, orders: [] });
    g.spellings[raw] = (g.spellings[raw] || 0) + 1;
    g.value += 1;
    g.notional += notionalOf(o);
    g.orders.push(o);
  });
  return Object.values(map).map((g) => ({ ...g, name: Object.entries(g.spellings).sort((a, b) => b[1] - a[1])[0][0] }))
    .sort((a, b) => b.value - a.value || b.notional - a.notional);
}

/** Designs sent out, with only the design's own pieces and value. */
export function commsDesigns(orders) {
  const map = {};
  (orders || []).forEach((o) => (o.items || []).forEach((it) => {
    if (!it || it.is_charge) return;
    const name = itemGroupName(it, "") || it.product_name;
    if (!name) return;
    const k = designKey(name);
    const g = map[k] || (map[k] = { key: k, name, value: 0, notional: 0, orders: [], image: null });
    g.name = nicerName(g.name, name);
    g.value += Number(it.quantity) || 1;
    g.notional += lineTotalOf(it);
    g.image = g.image || it.image_url || null;
    if (!g.orders.includes(o)) g.orders.push(o);
  }));
  return Object.values(map).sort((a, b) => b.value - a.value || b.notional - a.notional);
}

/** Orders each month, split by engagement, for the last `months` months. */
export function commsMonths(orders, now = new Date(), months = 12) {
  const rows = [];
  for (let i = months - 1; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    rows.push({ key: `${d.getFullYear()}-${d.getMonth()}`, name: `${d.toLocaleString("en-IN", { month: "short" })} ${String(d.getFullYear()).slice(2)}`, total: 0, notional: 0, orders: [], [NO_ENGAGEMENT]: 0, ...Object.fromEntries(ENGAGEMENTS.map((e) => [e, 0])) });
  }
  const by = Object.fromEntries(rows.map((r) => [r.key, r]));
  (orders || []).filter(isLiveComms).forEach((o) => {
    const d = new Date(o.created_at);
    const r = by[`${d.getFullYear()}-${d.getMonth()}`];
    if (!r) return;
    r.total += 1;
    r.notional += notionalOf(o);
    r.orders.push(o);
    r[engagementOf(o)] += 1;
  });
  return rows;
}

/** Everything on the CEO's Comms page. */
export function commsBoard(orders, prRecords, inPeriod, now = new Date()) {
  const all = orders || [];
  const pr = Object.fromEntries((prRecords || []).map((r) => [r.order_id, r]));
  const placed = all.filter((o) => inPeriod(o.created_at) && isLiveComms(o));
  const today = dayOf(now);
  const out = all.filter(isOut);
  const overdue = out.filter((o) => o.comms_outfit_return_date && dateOnly(o.comms_outfit_return_date) < today);
  const eligible = all.filter(isPrOrder);
  const captured = eligible.filter((o) => pr[o.id]);
  const engagements = [...ENGAGEMENTS, NO_ENGAGEMENT].map((name) => {
    const list = placed.filter((o) => engagementOf(o) === name);
    return { name, value: list.length, notional: list.reduce((s, o) => s + notionalOf(o), 0), orders: list };
  }).filter((e) => e.value > 0);
  return {
    placed, notional: placed.reduce((s, o) => s + notionalOf(o), 0),
    pieces: placed.reduce((s, o) => s + (o.items || []).reduce((q, it) => q + (it?.is_charge ? 0 : Number(it?.quantity) || 1), 0), 0),
    engagements, months: commsMonths(all, now), designs: commsDesigns(placed),
    recipients: groupComms(placed, (o) => o.delivery_name || o.comms_agency_name),
    occasions: groupComms(placed, (o) => o.comms_purpose),
    agencies: groupComms(placed, (o) => o.comms_agency_name),
    sources: groupComms(placed, (o) => o.comms_request_source),
    conditions: groupComms(all.filter((o) => o.comms_return_status === "Returned"), (o) => o.comms_return_condition),
    waiting: all.filter((o) => o.approval_status === "pending_approval" && isLiveComms(o)), out, overdue,
    pr, eligible, captured, missing: eligible.filter((o) => !pr[o.id]), capturedRate: eligible.length ? (captured.length / eligible.length) * 100 : 0,
    used: captured.filter((o) => pr[o.id].outfit_used === true), highImpact: captured.filter((o) => pr[o.id].outcome_impact === "High"),
  };
}

/** The list behind a Comms figure. */
export const commsList = (orders, pr = {}, more = {}) => ({
  name: "comms_orders", ...more, rows: orders || [], layerOf: (o) => ({ type: "order", order: o }),
  columns: [
    text("order_no", "Order Number"), text("who", "Recipient", { value: (o) => tidy(o.delivery_name) }),
    text("eng", "Engagement", { value: engagementOf }), text("purpose", "Occasion", { hide: true, value: (o) => tidy(o.comms_purpose) }),
    text("designs", "Designs", { hide: true, value: (o) => [...new Set((o.items || []).filter((it) => it && !it.is_charge).map((it) => it.product_name).filter(Boolean))].join(", ") }),
    money("notional", "Notional Value", { value: notionalOf, sum: true }), day("created_at", "Order Date"),
    text("agency", "Agency", { fileOnly: true, value: (o) => tidy(o.comms_agency_name) }), text("source", "Request Source", { fileOnly: true, value: (o) => tidy(o.comms_request_source) }),
    day("comms_outfit_return_date", "Return Date", { fileOnly: true }), text("back", "Return Status", { fileOnly: true, value: (o) => o.comms_return_status || "" }),
    text("pr", "PR Record", { fileOnly: true, value: (o) => (isPrOrder(o) ? (pr[o.id] ? "Captured" : "Not Captured") : "") }),
  ],
});
export const returnNote = (o, now = new Date()) => {
  const due = dateOnly(o.comms_outfit_return_date);
  if (!due) return "No return date saved";
  const late = Math.round((new Date(`${dayOf(now)}T00:00:00`) - new Date(`${due}T00:00:00`)) / 864e5);
  return late > 0 ? `${late} ${late === 1 ? "day" : "days"} late` : `Due ${formatDate(due)}`;
};
export const commsGroups = (name, label, rows, pr, more = []) => ({
  name, rows, layerOf: (r) => ({ type: "list", title: r.name, sub: label, ...commsList(r.orders, pr, { name: `comms_${r.name}` }) }),
  columns: [text("name", label), count("value", "Orders", { sum: true }), money("notional", "Notional Value", { sum: true }), ...more],
});
