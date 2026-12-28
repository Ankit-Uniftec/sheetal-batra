import { b2bState, isB2bSale } from "../B2b/b2bModel";
import { byColour, byOrderType, cancelBlock, creditOf, daysLate, lateDeliveries, owedBy, partnerGrowth, paymentProblem, productShares, stopChoice } from "./merchModel";

const NOW = new Date("2026-12-27T12:00:00").getTime();
const ago = (h) => new Date(NOW - h * 36e5).toISOString();
const order = (o) => ({ id: "1", order_no: "SB-B2B-1", is_b2b: true, status: "order_received", approval_status: "approved", b2b_order_type: "Buyout", vendor_id: "v", created_at: ago(5), net_total: 1000, items: [], ...o });

test("cancel: 48 hours, any time for those on the list, never once dispatched", () => {
  expect(cancelBlock(order(), [], false, NOW)).toBe(null);
  expect(cancelBlock(order({ created_at: ago(49) }), [], false, NOW).kind).toBe("window");
  expect(cancelBlock(order({ created_at: ago(49) }), [], true, NOW)).toBe(null);
  expect(cancelBlock(order({ warehouse_stage: "dispatched" }), [], true, NOW).kind).toBe("shipped");
  expect(cancelBlock(order({ status: "revoked" }), [], true, NOW).message).toMatch(/already revoked/);
});

test("after 48 hours the choice is revoke, and nothing once it has left", () => {
  expect(stopChoice(order(), [], false, NOW)).toEqual({ can: "cancel", note: "43h left to cancel" });
  expect(stopChoice(order({ created_at: ago(60) }), [], false, NOW).can).toBe("revoke");
  expect(stopChoice(order({ status: "delivered", created_at: ago(60) }), [], false, NOW).can).toBe("no");
  expect(stopChoice(order({ status: "cancelled" }), [], false, NOW).can).toBe("done");
});

test("late: only approved orders still being made", () => {
  const late = { delivery_date: "2026-12-20" };
  expect(daysLate(order(late), [], NOW)).toBe(7);
  expect(daysLate(order({ ...late, approval_status: "rejected" }), [], NOW)).toBe(0);
  expect(daysLate(order({ ...late, status: "delivered" }), [], NOW)).toBe(0);
  // Every piece finished: the order is done even if its status was never changed.
  expect(daysLate(order(late), [{ current_stage: "dispatched" }], NOW)).toBe(0);
  expect(daysLate(order({ delivery_date: "2026-12-28" }), [], NOW)).toBe(0);
});

test("delivered late, and finished orders without a date", () => {
  const r = lateDeliveries([
    order({ status: "delivered", delivery_date: "2026-12-10", delivered_at: "2026-12-13T10:00:00" }),
    order({ id: "2", status: "delivered", delivery_date: "2026-12-10", delivered_at: "2026-12-09T10:00:00" }),
    order({ id: "3", status: "completed", delivery_date: "2026-12-10" }),
  ], () => true);
  expect(r.rows[0]).toMatchObject({ done: 2, late: 1, days: 3 });
  expect(r.noDate).toBe(1);
});

test("order types: stock and gifts have no value, cancelled orders are left out", () => {
  const r = byOrderType([order(), order({ id: "2", b2b_order_type: "Partner Gifting" }), order({ id: "3", status: "cancelled" })]);
  expect(r.map((x) => [x.name, x.orders, x.value])).toEqual([["Buyout", 1, 1000], ["Partner Gifting", 1, 0]]);
});

test("a product's share of the order adds up to what the partner pays", () => {
  const o = order({ net_total: 600, items: [{ price: 750, quantity: 1, top_color: { name: "Red" }, bottom_color: "Red" }, { price: 125, quantity: 2, top_color: "Gold" }, { is_charge: true, price: 50 }] });
  expect(productShares(o).map((s) => s.value)).toEqual([450, 150]);
  expect(byColour([o]).map((c) => [c.name, c.pieces, c.value])).toEqual([["Gold", 2, 150], ["Red", 1, 450]]);
});

test("growth compares with the period before, and says nothing when there was none", () => {
  const period = { inP: (t) => t === "now", prev: { inP: (t) => t === "before" } };
  const r = partnerGrowth([order({ created_at: "now", net_total: 300 }), order({ created_at: "before", net_total: 200 }), order({ vendor_id: "w", created_at: "now" })], period);
  expect(r.map((x) => [x.id, x.growth])).toEqual([["w", null], ["v", 50]]);
});

test("owed: consignment apart, returned pieces off, only approved orders", () => {
  const r = owedBy([order({ total_paid: 400 }), order({ id: "2", b2b_order_type: "Consignment" }), order({ id: "3", returned_amount: 250 }), order({ id: "4", approval_status: "pending" })]);
  expect([r.outstanding, r.consignmentDue, r.due.length]).toEqual([1350, 1000, 2]);
});

test("a payment can't be more than the order owes, or in the future", () => {
  const due = [order({ total_paid: 400 })];
  const check = (picked, on = "2026-12-27") => paymentProblem(due, picked, on, "2026-12-27");
  expect(check({})).toMatch(/Tick/);
  expect(check({ 1: "700" })).toBe("SB-B2B-1 owes only ₹600.");
  expect(check({ 1: "" })).toMatch(/Enter an amount/);
  expect(check({ 1: "600" }, "2026-12-28")).toMatch(/future/);
  expect(check({ 1: "600" })).toBe(null);
});

test("credit: no limit is not a division by zero", () => {
  expect(creditOf({ credit_limit: 0, current_credit_used: 500 })).toEqual({ limit: 0, used: 500, left: -500, pct: 0 });
  expect(creditOf({ credit_limit: 1000, current_credit_used: 250 }).pct).toBe(25);
});

test("a rejected order is not a sale and not in the order value", () => {
  const no = order({ id: "2", approval_status: "rejected" });
  expect(b2bState(no)).toBe("Rejected");
  expect([order(), no].filter(isB2bSale)).toHaveLength(1);
  expect(byOrderType([order(), no])).toMatchObject([{ name: "Buyout", orders: 1, value: 1000 }]);
});
