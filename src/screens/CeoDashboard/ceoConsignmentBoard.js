import { isB2bDispatched } from "../../utils/postDispatch";
import { orderRevenue, productBoard } from "./ceoInsights";
import { monthlySeries } from "./ceoOwner";

// ============================================================
// Consignment: B2B orders a partner holds and pays for later. Worked out from
// the orders themselves. What a partner has sold on is not recorded in the
// app, so nothing here claims it. No screen code here.
// ============================================================

export const isConsignment = (o) => o?.b2b_order_type === "Consignment";
const DAY = 864e5;
const pieces = (o) => (o.items || []).reduce((s, it) => s + (!it || it.is_charge ? 0 : Number(it.quantity) || 1), 0);
export const receivedOf = (o) => Number(o.total_paid ?? o.advance_payment) || 0;
/** Still to collect, worked out as on the B2B Partners page. */
export const toCollectOf = (o) => Math.max(0, Number(o.net_total ?? o.grand_total_after_discount ?? o.grand_total ?? 0) - receivedOf(o));

const AGES = [
  { name: "Up to 30 Days", max: 30 }, { name: "31 to 60 Days", max: 60 }, { name: "61 to 90 Days", max: 90 },
  { name: "91 to 180 Days", max: 180 }, { name: "Over 180 Days", max: Infinity },
];

/** `returns`: Return records ({ order_id, returned_items, returned_amount }) of every B2B order. */
export function consignmentBoard(orders, { returns = [], partnerOf, products = [], allSales = [], now = new Date() }) {
  const list = (orders || []).filter(isConsignment);
  const back = {};
  returns.forEach((r) => {
    const g = back[r.order_id] || (back[r.order_id] = { pieces: 0, value: 0 });
    g.pieces += (r.returned_items || []).reduce((s, it) => s + (Number(it?.quantity) || 0), 0);
    g.value += Number(r.returned_amount) || 0;
  });
  const partners = {};
  const totals = { value: 0, pieces: 0, sent: 0, sentValue: 0, received: 0, toCollect: 0, returnedPieces: 0, returnedValue: 0 };
  const ages = AGES.map((a) => ({ ...a, value: 0, orders: [] }));
  list.forEach((o) => {
    const name = partnerOf(o);
    const p = partners[o.vendor_id || name.toLowerCase()] || (partners[o.vendor_id || name.toLowerCase()] = {
      key: o.vendor_id || name.toLowerCase(), name, orders: 0, pieces: 0, sent: 0, sales: 0, received: 0, toCollect: 0, returned: 0, list: [], last: null,
    });
    const gone = isB2bDispatched(o);
    const n = pieces(o);
    const value = orderRevenue(o);
    const due = o.approval_status === "rejected" ? 0 : toCollectOf(o);
    p.orders += 1; p.pieces += n; p.sales += value; p.received += receivedOf(o); p.toCollect += due; p.returned += back[o.id]?.pieces || 0;
    if (gone) p.sent += n;
    if (!p.last || o.created_at > p.last) p.last = o.created_at;
    p.list.push(o);
    totals.value += value; totals.pieces += n; totals.received += receivedOf(o); totals.toCollect += due;
    totals.returnedPieces += back[o.id]?.pieces || 0; totals.returnedValue += back[o.id]?.value || 0;
    if (gone) { totals.sent += n; totals.sentValue += value; }
    if (gone && due > 0) {
      const days = Math.floor((now - new Date(o.created_at)) / DAY);
      const a = ages.find((x) => days <= x.max);
      a.value += due; a.orders.push(o);
    }
  });
  return {
    ...totals, list, ages, sentOrders: list.filter(isB2bDispatched), waitingOrders: list.filter((o) => !isB2bDispatched(o) && o.approval_status !== "rejected"),
    owing: list.filter((o) => o.approval_status !== "rejected" && toCollectOf(o) > 0),
    partners: Object.values(partners).sort((a, b) => b.sales - a.sales),
    designs: productBoard(list, [], products).rows,
    months: monthlySeries((allSales || []).filter(isConsignment), now),
  };
}
