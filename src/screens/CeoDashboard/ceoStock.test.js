import { isStockOrder, stockHeadOf, stockRows } from "./ceoStock";

const NOW = new Date("2026-12-24T12:00:00").getTime();
const order = (o) => ({ id: o.order_no, status: "order_received", is_stock_order: true, delivery_date: "2027-01-10", items: [{ quantity: 1 }], ...o });
const rowOf = (o, pieces) => stockRows([o], pieces && { [o.id]: pieces }, NOW)[0];

test("every kind of stock is a stock order; sales and alterations are not", () => {
  ["SB-AMBSTOCK-1226-017700", "SB-STOCK-1226-000001", "SB-B2BSTOCK-1226-000002", "SB-SHOPIFYSTOCK-1226-000003", "SB-LDHC-1226-000004"]
    .forEach((n) => expect(isStockOrder(order({ order_no: n }))).toBe(true));
  expect(isStockOrder({ order_no: "SB-LDHC-1226-000005", items: [] })).toBe(false);
  expect(isStockOrder({ order_no: "SB-AMB-1226-000006", items: [] })).toBe(false);
});

test("the status follows the pieces, not only the order row", () => {
  const o = order({ order_no: "SB-AMBSTOCK-1226-017700" });
  expect(rowOf(o, [{ current_stage: "order_received" }]).tab).toBe("received");
  expect(rowOf(o, [{ current_stage: "order_received" }, { current_stage: "cloth_issued" }]).tab).toBe("production");
  expect(rowOf(o, [{ current_stage: "production_complete" }]).tab).toBe("completed");
  expect(rowOf({ ...o, status: "revoked" }).tab).toBe("cancelled");
});

test("overdue and due this week, for unfinished orders only", () => {
  const o = order({ order_no: "SB-STOCK-1226-000001" });
  expect(rowOf(o).due).toBeNull();
  expect(rowOf({ ...o, delivery_date: "2026-12-23" }).due).toBe("overdue");
  expect(rowOf({ ...o, delivery_date: "2026-12-24" }).due).toBe("week");
  expect(rowOf({ ...o, delivery_date: "2026-12-31" }).due).toBe("week");
  expect(rowOf({ ...o, delivery_date: "2027-01-01" }).due).toBeNull();
  expect(rowOf({ ...o, delivery_date: "2026-12-01", status: "delivered" }).due).toBeNull();
});

test("the production head: the one chosen, else the one for that stock", () => {
  expect(stockHeadOf(order({ order_no: "SB-AMBSTOCK-1226-1" })).designation).toBe("Ambawatta Production Head");
  expect(stockHeadOf(order({ order_no: "SB-B2BSTOCK-1226-1" })).designation).toBe("B2B Production Head");
  expect(stockHeadOf(order({ order_no: "SB-STOCK-1226-1", production_head_designation: "B2B Production Head" })).designation).toBe("B2B Production Head");
});
