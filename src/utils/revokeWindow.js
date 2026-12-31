// ============================================================
// Until when an order can be revoked (client, 31 Dec 2026): up to 15 days after
// its delivery date. Delivery date 1 Jan = the last day is 16 Jan.
// Store and B2B orders use the same limit. An order without a delivery date has
// no last day.
// ============================================================

export const REVOKE_DAYS_AFTER_DELIVERY = 15;

const dayOf = (v) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ""));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};

/** The order's delivery date: its own, else the latest of its products, else the day it was marked delivered. */
export function deliveryDateOf(order) {
  const own = dayOf(order?.delivery_date);
  if (own) return own;
  const dates = (order?.items || []).map((i) => dayOf(i?.delivery_date)).filter(Boolean);
  return dates.length ? new Date(Math.max(...dates.map((d) => d.getTime()))) : dayOf(order?.delivered_at);
}

/** The last day an order can be revoked, or null when it has no delivery date. */
export function revokeLastDay(order) {
  const d = deliveryDateOf(order);
  return d ? new Date(d.getFullYear(), d.getMonth(), d.getDate() + REVOKE_DAYS_AFTER_DELIVERY) : null;
}

/** Has the last day passed? */
export function revokeWindowOver(order, now = Date.now()) {
  const last = revokeLastDay(order);
  return !!last && now >= new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1).getTime();
}

export const revokeDay = (d) => (d ? d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "");
