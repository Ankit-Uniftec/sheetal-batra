import { getItemCategory, kidsGenderOf } from "../../utils/itemCategory";
import { designKey, nicerName, orderItemShares } from "./ceoInsights";
import { LOOKS, lineIs } from "./ceoAges";

// ============================================================
// Sales by who the piece is made for: women, men, boys, girls. Counted per
// piece, not per client, so B2B orders count too and an order with a kurta for
// a mother and one for a son is in both groups with its own share of the value.
// Boys / Girls is recorded on kids pieces since January 2027; older kids pieces
// stay under "Kids, Not Recorded" and are never guessed.
// ============================================================

export const GENDER_GROUPS = [
  { key: "women", label: "Women" },
  { key: "men", label: "Men" },
  { key: "boys", label: "Boys" },
  { key: "girls", label: "Girls" },
  { key: "kids", label: "Kids, Not Recorded" },
];
export const KIDS_KEYS = ["boys", "girls", "kids"];

/** The group of an order line. */
export function genderKeyOf(item) {
  const category = getItemCategory(item);
  if (category !== "Kids") return category.toLowerCase();
  return kidsGenderOf(item).toLowerCase() || "kids";
}
/** Does this line belong to that group? "allkids" = any kids piece. */
export const lineOfGender = (key) => (it) => !!it && !it.is_charge && (key === "allkids" ? KIDS_KEYS.includes(genderKeyOf(it)) : genderKeyOf(it) === key);

const qtyOf = (it) => Number(it.quantity) || 1;
const pct = (a, b) => (b > 0 ? (a / b) * 100 : 0);
const keyIn = (look, name) => (look === "designs" ? designKey(name) : name);
const clientOf = (o) => (o.is_b2b ? null : o.user_id || o.delivery_phone || null);

/** @param sales orders that count as sales */
export function genderBoard(sales) {
  const map = Object.fromEntries(GENDER_GROUPS.map((g) => [g.key, { orders: new Map(), clients: new Set(), revenue: 0, qty: 0, discount: 0 }]));
  const looks = { designs: {}, sizes: {}, colours: {} };
  const amountOf = {}; // order id -> { group: value }
  (sales || []).forEach((o) => {
    const shares = orderItemShares(o);
    const total = shares.reduce((s, v) => s + (v || 0), 0);
    (o.items || []).forEach((it, i) => {
      if (!it || it.is_charge) return;
      const key = genderKeyOf(it);
      const g = map[key];
      const qty = qtyOf(it);
      const value = shares[i] || 0;
      g.orders.set(o.id, o); g.qty += qty; g.revenue += value;
      if (total > 0) g.discount += (Number(o.discount_amount) || 0) * (value / total);
      const client = clientOf(o);
      if (client) g.clients.add(client);
      const amounts = amountOf[o.id] || (amountOf[o.id] = {});
      amounts[key] = (amounts[key] || 0) + value;
      Object.entries(LOOKS).forEach(([look, namesOf]) => namesOf(it).forEach(([name, part]) => {
        const id = keyIn(look, name);
        const row = looks[look][id] || (looks[look][id] = { name, qty: 0, revenue: 0, image: null, groups: {} });
        row.name = nicerName(row.name, name);
        const cell = row.groups[key] || (row.groups[key] = { qty: 0, revenue: 0 });
        row.qty += qty; cell.qty += qty;
        row.revenue += value * part; cell.revenue += value * part;
        if (look === "designs" && !row.image) row.image = it.image_url || null;
      }));
    });
  });
  const revenue = Object.values(map).reduce((s, g) => s + g.revenue, 0);
  const groups = GENDER_GROUPS.map((d) => {
    const g = map[d.key];
    const orders = [...g.orders.values()];
    return {
      ...d, orders, count: orders.length, clients: g.clients.size, revenue: g.revenue, qty: g.qty, discount: g.discount,
      share: pct(g.revenue, revenue), perPiece: g.qty ? g.revenue / g.qty : 0, perOrder: orders.length ? g.qty / orders.length : 0,
      discountRate: pct(g.discount, g.discount + g.revenue),
    };
  });
  const kids = groups.filter((g) => KIDS_KEYS.includes(g.key));
  const kidsQty = kids.reduce((s, g) => s + g.qty, 0);
  return {
    groups, amountOf, revenue,
    rows: Object.fromEntries(Object.entries(looks).map(([k, m]) => [k, Object.values(m)])),
    kids: { qty: kidsQty, revenue: kids.reduce((s, g) => s + g.revenue, 0), known: kidsQty - groups.find((g) => g.key === "kids").qty },
  };
}

/** The groups worth showing: those with sales; Women, Men, Boys and Girls also at zero when `all`. */
export const shownGroups = (board, all = false) => board.groups.filter((g) => g.qty > 0 || (all && g.key !== "kids"));

/** The orders with a piece for that group (or anyone) in that design, size or colour. */
export const ordersOfGender = (board, look, name, key) => {
  const isIt = lineIs(look, name);
  const seen = new Map();
  board.groups.filter((g) => !key || g.key === key).forEach((g) => g.orders.forEach((o) => {
    if ((o.items || []).some((it) => isIt(it) && (!key || genderKeyOf(it) === key))) seen.set(o.id, o);
  }));
  return [...seen.values()];
};
