import { buildMarketing, channelOf, orderRows } from "./marketingModel";
import { fileOf } from "../CeoDashboard/ceoLists";
import { pmPeriod } from "../ProductionManager/pmPeriod";

jest.mock("../../lib/supabaseClient", () => ({ supabase: {} }));

const at = (d) => `2026-12-${String(d).padStart(2, "0")}T12:00:00`;
const order = (no, d, value, items, more = {}) => ({ id: no, order_no: no, created_at: at(d), status: "order_received", net_total: value, items, ...more });
const it1 = (name, quantity, price) => ({ product_name: name, quantity, price });
const rows = [
  order("SB-B2B-1226-1", 20, 100000, [it1("Raha", 1, 100000)], { is_b2b: true }),
  order("SB-LDHC-1226-2", 21, 50000, [it1("Raha", 1, 50000)]),
  order("SB-AMB-1226-3", 21, 40000, [it1("Meher", 4, 10000)]),
  order("SB-GK2-1226-4", 22, 30000, [it1("Meher", 1, 30000)]),
  order("SB-DLC-1226-5", 22, 10000, [it1("Meher", 1, 10000)], { status: "delivered" }),
  order("SB-SHOPIFY-1226-6", 23, 20000, [it1("Gul", 1, 22000)], { shopify_order_id: "yes", returning: true, discount_amount: 2000, delivery_city: "mumbai" }),
  order("SB-SHOPIFY-1226-7", 23, 15000, [it1("Gul", 1, 15000)], { shopify_order_id: "yes", returning: false }),
  order("SB-SHOPIFY-1226-8", 23, 9000, [it1("Gul", 1, 9000)], { shopify_order_id: "yes", status: "cancelled" }),
  order("SB-PVT-1226-9", 23, 5000, [it1("Raha", 1, 5000)]),
  order("SB-LDHC-1226-10", 12, 25000, [it1("Raha", 1, 25000)]),
];
let m;
beforeAll(() => {
  jest.useFakeTimers().setSystemTime(new Date("2026-12-28T15:00:00"));
  m = buildMarketing(rows, pmPeriod("custom", "2026-12-19", "2026-12-28"), []);
});
afterAll(() => jest.useRealTimers());

test("each store and B2B has its own total, and the parts add up to all sales", () => {
  const by = Object.fromEntries(m.channels.map((c) => [c.name, c.revenue]));
  expect(by).toEqual({ B2B: 100000, "GK Delhi Store": 40000, "Ambawatta Store": 40000, "Ludhiana Store": 50000, Website: 35000, "Private and Exhibitions": 5000 });
  expect(m.head.revenue).toBe(270000);
  expect(m.channels.reduce((s, c) => s + c.revenue, 0)).toBe(m.head.revenue);
  expect(m.channels.find((c) => c.name === "Ludhiana Store").growth).toBe(100);
});

test("top selling counts pieces, best performing counts value", () => {
  expect(m.products.byPieces[0]).toMatchObject({ name: "Meher", qty: 6 });
  expect(m.products.bySales[0]).toMatchObject({ name: "Raha", revenue: 155000 });
});

test("website figures leave cancelled orders out of sales and count them on their own", () => {
  const w = m.website;
  expect([w.head.orders, w.head.revenue, w.placed, w.cancelled.length, w.returned.length]).toEqual([2, 35000, 3, 1, 0]);
  expect([w.newOrders, w.returningOrders, w.returningShare]).toEqual([1, 1, 50]);
  expect(w.discount).toBe(2000);
  expect(w.cities.map((c) => c.name)).toEqual(["Mumbai", "City Not Given"]);
  expect(w.week.find((d) => d.name === "Wed").orders).toBe(2);
});

test("the order list and its file carry no client column", () => {
  const file = fileOf(orderRows([{ ...rows[1], delivery_name: "Someone", delivery_phone: "999" }]));
  expect(file.headers.join(" ")).not.toMatch(/client|phone|email|address/i);
  expect(JSON.stringify(file.rows)).not.toMatch(/Someone|999/);
  expect(channelOf(rows[5])).toBe("Website");
});

test("a period without sales still builds", () => {
  const empty = buildMarketing([], pmPeriod("today"), []);
  expect(empty.findings).toEqual(["No sales in this period."]);
  expect(empty.channels).toHaveLength(5);
});
