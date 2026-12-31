import { itemGroupName } from "../../utils/itemGroupName";
import { canonicalSize, sizeLabel, sortSizes } from "../StockRoom/stockRoomModel";
import { designKey, nicerName, orderItemShares, orderRevenue } from "./ceoInsights";

// ============================================================
// Sales by the client's age, from the date of birth on the client's profile.
// The age is the one on the day of the order, so an old order stays in the
// group the client was in then. B2B orders are left out: a partner has no age.
// ============================================================

export const AGE_GROUPS = [
  { key: "u25", label: "Under 25", min: 0, max: 24 },
  { key: "25", label: "25 to 34", min: 25, max: 34 },
  { key: "35", label: "35 to 44", min: 35, max: 44 },
  { key: "45", label: "45 to 54", min: 45, max: 54 },
  { key: "55", label: "55 to 64", min: 55, max: 64 },
  { key: "65", label: "65 and Over", min: 65, max: 200 },
];
// Staff sometimes save the order day as the date of birth: nobody this young (or old) is a client.
const YOUNGEST = 10;
const OLDEST = 100;

/** Full years on a day, or null when the date of birth is missing or cannot be real. */
export function ageOn(dob, day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dob || ""));
  const d = new Date(day);
  if (!m || Number.isNaN(d.getTime())) return null;
  const before = d.getMonth() + 1 < Number(m[2]) || (d.getMonth() + 1 === Number(m[2]) && d.getDate() < Number(m[3]));
  const age = d.getFullYear() - Number(m[1]) - (before ? 1 : 0);
  return age >= YOUNGEST && age <= OLDEST ? age : null;
}
export const groupOfAge = (age) => (age == null ? null : AGE_GROUPS.find((g) => age >= g.min && age <= g.max)?.key || null);

const qtyOf = (it) => Number(it.quantity) || 1;
const colourName = (c) => { const n = String((typeof c === "string" ? c : c?.name) || "").trim(); return n && n !== "Unknown" ? n : ""; };
/** What a line counts under, for each way of looking: [[name, share of the line]]. */
export const LOOKS = {
  designs: (it) => { const n = itemGroupName(it, ""); return n ? [[n, 1]] : []; },
  sizes: (it) => { const s = String(it.size || "").trim(); return s ? [[sizeLabel(canonicalSize(s) === "CUSTOM" ? "Custom" : s), 1]] : []; },
  // Half the value to the top's colour and half to the bottom's, as on the Designs page.
  colours: (it) => {
    const top = colourName(it.top_color) || colourName(it.color);
    const bottom = colourName(it.bottom_color);
    if (top && bottom && top !== bottom) return [[top, 0.5], [bottom, 0.5]];
    return top || bottom ? [[top || bottom, 1]] : [];
  },
};

const keyIn = (look, name) => (look === "designs" ? designKey(name) : name);
/** Does this line count under that design, size or colour? */
export const lineIs = (look, name) => (it) => !!it && !it.is_charge && LOOKS[look](it).some(([n]) => keyIn(look, n) === keyIn(look, name));

const blank = () => ({ clients: new Set(), orders: [], revenue: 0, qty: 0 });
const pct = (a, b) => (b > 0 ? (a / b) * 100 : 0);

/**
 * @param sales    orders of the period that count as sales
 * @param allSales every sale, for who came back
 * @param profiles [{ id, dob }]
 */
export function ageBoard(sales, allSales, profiles) {
  const dobOf = Object.fromEntries((profiles || []).filter((p) => p.dob).map((p) => [p.id, p.dob]));
  const isClient = (o) => o.is_b2b !== true;
  const ordersOf = {};
  (allSales || []).filter(isClient).forEach((o) => { if (o.user_id) ordersOf[o.user_id] = (ordersOf[o.user_id] || 0) + 1; });

  const map = Object.fromEntries(AGE_GROUPS.map((g) => [g.key, blank()]));
  const looks = { designs: {}, sizes: {}, colours: {} };
  const all = { orders: 0, revenue: 0 };
  const known = { orders: 0, revenue: 0, ages: {} };
  const keyOf = {};
  (sales || []).filter(isClient).forEach((o) => {
    const amount = orderRevenue(o);
    all.orders += 1; all.revenue += amount;
    const age = ageOn(dobOf[o.user_id], o.created_at);
    const key = groupOfAge(age);
    if (!key) return;
    keyOf[o.id] = key;
    known.orders += 1; known.revenue += amount; known.ages[o.user_id] = age;
    const g = map[key];
    g.orders.push(o); g.revenue += amount; g.clients.add(o.user_id);
    const shares = orderItemShares(o);
    (o.items || []).forEach((it, i) => {
      if (!it || it.is_charge) return; // delivery and other website charges are not garments
      const qty = qtyOf(it);
      g.qty += qty;
      Object.entries(LOOKS).forEach(([look, namesOf]) => namesOf(it).forEach(([name, part]) => {
        const id = keyIn(look, name);
        const row = looks[look][id] || (looks[look][id] = { name, qty: 0, revenue: 0, image: null, groups: {} });
        row.name = nicerName(row.name, name);
        const cell = row.groups[key] || (row.groups[key] = { qty: 0, revenue: 0 });
        row.qty += qty; cell.qty += qty;
        row.revenue += (shares[i] || 0) * part; cell.revenue += (shares[i] || 0) * part;
        if (look === "designs" && !row.image) row.image = it.image_url || null;
      }));
    });
  });

  const groups = AGE_GROUPS.map((d) => {
    const g = map[d.key];
    const ids = [...g.clients];
    return {
      key: d.key, label: d.label, orders: g.orders, count: g.orders.length, clients: ids.length, revenue: g.revenue, qty: g.qty,
      share: pct(g.revenue, known.revenue), aov: g.orders.length ? g.revenue / g.orders.length : 0,
      perOrder: g.orders.length ? g.qty / g.orders.length : 0,
      repeatRate: pct(ids.filter((id) => ordersOf[id] > 1).length, ids.length),
    };
  });
  const ages = Object.values(known.ages);
  const rows = Object.fromEntries(Object.entries(looks).map(([k, m]) => [k, Object.values(m)]));
  return {
    groups, rows, keyOf,
    coverage: { orders: known.orders, allOrders: all.orders, revenue: known.revenue, allRevenue: all.revenue, share: pct(known.orders, all.orders) },
    averageAge: ages.length ? ages.reduce((a, b) => a + b, 0) / ages.length : null,
  };
}

/** One group's favourites, best first. `lift`: how many times more often than clients of all ages (1 = the same). */
export function favourites(board, look, groupKey, measure = "qty") {
  const rows = board.rows[look];
  const groupTotal = rows.reduce((s, r) => s + (r.groups[groupKey]?.[measure] || 0), 0);
  const allTotal = rows.reduce((s, r) => s + r[measure], 0);
  return rows.filter((r) => r.groups[groupKey]).map((r) => {
    const value = r.groups[groupKey][measure];
    const share = pct(value, groupTotal);
    const usual = pct(r[measure], allTotal);
    return { name: r.name, image: r.image, qty: r.groups[groupKey].qty, revenue: r.groups[groupKey].revenue, value, share, lift: usual > 0 ? share / usual : 0 };
  }).sort((a, b) => b.value - a.value || b.revenue - a.revenue || a.name.localeCompare(b.name));
}

/** What a group picks clearly more than others do: enough pieces to mean something, and at least 1.3 times the usual share. */
export const standsOut = (list) => list.filter((r) => r.qty >= 3 && r.lift >= 1.3).sort((a, b) => b.lift - a.lift);

/** Rows for the grid: name against group (age groups unless given). Sizes keep size order; the rest go by the measure. */
export function gridRows(board, look, measure = "qty", groups = AGE_GROUPS) {
  const rows = board.rows[look].map((r) => {
    const cells = groups.map((g) => ({ key: g.key, value: r.groups[g.key]?.[measure] || 0 }));
    const top = cells.reduce((a, b) => (b.value > a.value ? b : a), cells[0]);
    return { ...r, value: r[measure], cells, topGroup: top.value > 0 ? groups.find((g) => g.key === top.key).label : "", max: top.value };
  });
  if (look === "sizes") {
    const order = sortSizes(rows.map((r) => r.name));
    return rows.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  }
  return rows.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
}

/** The orders of an age group (or every known age) with a design, size or colour in them. */
export const ordersWith = (board, look, name, groupKey) => board.groups.filter((g) => !groupKey || g.key === groupKey)
  .flatMap((g) => g.orders).filter((o) => (o.items || []).some(lineIs(look, name)));
