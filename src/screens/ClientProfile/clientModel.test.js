import { addresses, creditNow, creditRows, designsBought, filterOrders, listed, orderChoices, paymentRows, summary, tastes } from "./clientModel";

import { statusLabel, statusTone } from "../SaDashboard/saModel";
import { dmy, withOrderDates } from "../../utils/loyalty";

jest.mock("../../lib/supabaseClient", () => ({ supabase: {} }));
const item = (o = {}) => ({ product_name: "Mehak", size: "M", top: "Kurta", top_color: { name: "Red" }, quantity: 1, ...o });
const order = (o = {}) => ({ id: "1", order_no: "SB-1", created_at: "2026-12-01T10:00:00Z", status: "order_received", net_total: 1000, advance_payment: 400, total_paid: 400, payment_mode: "UPI", items: [item()], ...o });

describe("client profile figures", () => {
  const orders = [
    order(),
    order({ id: "2", order_no: "SB-2", created_at: "2026-12-05T10:00:00Z", net_total: 5000, advance_payment: 5000, total_paid: 5000, items: [item({ product_name: "Zaryab", size: "L", quantity: 3 })] }),
    order({ id: "3", order_no: "SB-3", status: "revoked", net_total: 900 }),
    order({ id: "4", order_no: "SB-4", status: "refund_requested", net_total: 700, total_paid: 700 }),
  ];
  test("returned and cancelled orders are not sales, and a cancelled order owes nothing", () => {
    expect(summary(orders)).toMatchObject({ orders: 4, cancelled: 1, sales: 2, spend: 6000, average: 3000, due: 600, dueOrders: 1 });
    expect(summary([])).toMatchObject({ orders: 0, spend: 0, average: 0, first: null });
  });
  test("filters work together and offer only what is there", () => {
    expect(orderChoices(orders).size).toEqual(["L", "M"]);
    expect(filterOrders(orders, { pay: "due" }).map((o) => o.id)).toEqual(["1"]);
    expect(filterOrders(orders, { size: "M", status: "Cancelled" }).length + filterOrders(orders, { q: "zaryab" }).length).toBeGreaterThan(0);
    expect(filterOrders(orders, { sort: "big" })[0].id).toBe("2");
    expect(filterOrders(orders, {}, (d) => d > "2026-12-04").map((o) => o.id)).toEqual(["2"]);
    expect(orders[0].id).toBe("1"); // the list handed in is not reordered
  });
  test("warehouse alterations are left out", () => {
    expect(listed([order({ is_alteration: true, alteration_location: "Warehouse" }), order({ is_alteration: true, alteration_location: "In-Store" })])).toHaveLength(1);
  });
  test("tastes count pieces, designs keep the latest order", () => {
    expect(tastes(orders).sizes[0]).toEqual({ name: "L", count: 3 });
    expect(designsBought(orders).map((d) => d.name)).toEqual(["Zaryab", "Mehak"]);
  });
  test("one address written two ways is one address", () => {
    const at = (a, d) => order({ mode_of_delivery: "Home Delivery", delivery_address: a, created_at: d });
    expect(addresses([at("12 Park St.", "2026-01-01"), at("12 park st", "2026-02-01")])).toEqual([expect.objectContaining({ count: 2, text: "12 park st" })]);
  });
});

describe("payments", () => {
  test("rows always add up to what the order says was paid", () => {
    const o = order({ advance_payment: 400, total_paid: 1000 });
    const rows = paymentRows([o], [{ id: "p", order_id: "1", amount: 500, payment_mode: "Cash", paid_at: "2026-12-09" }]);
    expect(rows.reduce((s, r) => s + r.amount, 0)).toBe(1000);
    expect(rows.map((r) => r.mode)).toEqual(["Cash", "UPI", "Not recorded"]);
  });
  test("a split payment is shown part by part", () => {
    const o = order({ payment_mode: JSON.stringify([{ mode: "UPI", amount: 100 }, { mode: "Cash", amount: 300 }]) });
    expect(paymentRows([o], []).map((r) => [r.mode, r.amount])).toEqual([["UPI", 100], ["Cash", 300]]);
  });
  test("when later payments could not be read, nothing is guessed", () => {
    expect(paymentRows([order({ total_paid: 1000 })], null)).toHaveLength(1);
  });
});

describe("store credit", () => {
  test("credit used before the history was kept is added once", () => {
    const o = order({ store_credit_used: 200 });
    const old = order({ id: "9", order_no: "SB-9", store_credit_used: 50, created_at: "2026-01-01" });
    const rows = creditRows([{ id: "l", order_id: "1", order_no: "SB-1", kind: "use", amount: -200, balance_after: 0, created_at: "2026-12-01" }], [o, old]);
    expect(rows.map((r) => [r.orderNo, r.amount, r.after])).toEqual([["SB-1", -200, 0], ["SB-9", -50, null]]);
  });
  test("expired credit cannot be used", () => {
    const now = new Date(2026, 11, 28);
    expect(creditNow({ store_credit: 500, store_credit_expiry: "2026-12-27" }, now)).toMatchObject({ usable: 0, expired: true });
    expect(creditNow({ store_credit: 500, store_credit_expiry: "2026-12-28" }, now)).toMatchObject({ usable: 500, expired: false, daysLeft: 0 });
    expect(creditNow(null, now)).toMatchObject({ usable: 0, expired: false });
  });
});

test("a revoked order says so even when it had been delivered", () => {
  const o = order({ status: "revoked", delivered_at: "2026-09-01T17:21:19" });
  expect([statusLabel(o), statusTone(o)]).toEqual(["Revoked", "problem"]);
  expect(statusLabel(order({ delivered_at: "2026-09-01T17:21:19" }))).toBe("Delivered");
});

test("Collectors Circle shows an evening order on the day it was placed", () => {
  const at = "2026-12-05T23:15:37+00:00";
  const d = withOrderDates({ orders: [{ order_date: at, delivered_at: at }], wallet: { last_activity: at } });
  expect([dmy(d.orders[0].order_date), dmy(d.wallet.last_activity)]).toEqual(["05 - 12 - 2026", "05 - 12 - 2026"]);
  expect(d.orders[0].delivered_at).toBe(at);
  expect(withOrderDates(null)).toBeNull();
});
