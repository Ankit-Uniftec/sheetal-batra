import { orderStoreIs, orderStoreName } from "./ambawattaProduction";

test("an Ambawatta stock order without a store name is found under Ambawatta Store", () => {
  const stock = { order_no: "SB-AMBSTOCK-1226-000001", is_stock_order: true, salesperson_store: null };
  expect(orderStoreName(stock)).toBe("Ambawatta Store");
  expect(orderStoreIs(stock, "Ambawatta Store")).toBe(true);
  expect(orderStoreIs(stock, "GK Delhi Store")).toBe(false);
});
test("every other order keeps its own store", () => {
  const delhi = { order_no: "SB-DLC-1226-000001", salesperson_store: "Delhi Store" };
  expect(orderStoreName(delhi)).toBe("GK Delhi Store");
  expect(orderStoreIs(delhi, "GK Delhi Store")).toBe(true);
  expect(orderStoreIs(delhi, "Ambawatta Store")).toBe(false);
  expect(orderStoreName({ order_no: "SB-B2B-1226-1", salesperson_store: null })).toBe("");
});
