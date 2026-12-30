import { codeBoard, fileOf, findRows, isDesign, orderList, orderLook, shownOf, splitCodes } from "./ceoLists";
import { productBoard } from "./ceoInsights";

const line = (name, price, more = {}) => ({ product_name: name, price, quantity: 1, ...more });
const order = (id, items, more = {}) => ({ id, order_no: id, status: "delivered", created_at: "2026-12-01T10:00:00", net_total: items.reduce((s, i) => s + i.price * i.quantity, 0), items, ...more });

test("a list opened from a design shows that design, its pieces and its share", () => {
  const o = order("1", [line("Zoya", 30000, { image_url: "z" }), line("HAAYAT - KAFTAN", 10000, { image_url: "h", quantity: 2 })]);
  expect(orderLook(o)).toMatchObject({ name: "Zoya", more: 1, value: 50000 });
  const look = orderLook(o, isDesign("Haayat - Kaftan"));
  expect(look).toMatchObject({ name: "HAAYAT - KAFTAN", image: "h", pieces: 2, more: 1, focused: true });
  expect(look.value).toBeCloseTo(20000);
});

test("two spellings of a design are one row, and each design keeps only its share", () => {
  const b = productBoard([
    order("1", [line("HAAYAT", 10000), line("Zoya", 30000)]),
    order("2", [line("Haayat", 10000)]),
  ], [order("0", [line("haayat", 5000)])], []);
  expect(b.rows.map((r) => [r.name, r.revenue, r.qty, r.orders])).toEqual([["Zoya", 30000, 1, 1], ["Haayat", 20000, 2, 2]]);
  expect(b.rows[1].previous).toBe(5000);
});

test("codes: one, two on a line, older orders by percentage, and the website", () => {
  expect(splitCodes({ price: 20000, quantity: 1, code_discount: 3000, codes: ["SB10", "SHOPMORE"] })).toEqual([["SB10", 2000], ["SHOPMORE", 1000]]);
  const b = codeBoard([
    order("1", [line("A", 20000, { code_discount: 2000, codes: ["SB10"] })], { discount_amount: 2000 }),
    order("2", [line("A", 20000)], { discount_amount: 2000, discount_percent: 10 }),
    order("3", [line("A", 20000)], { discount_amount: 1000, shopify_order_id: "9" }),
    order("4", [line("A", 20000)], { discount_amount: 500, is_b2b: true, discount_code: "sb5" }),
    order("5", [line("A", 20000)], { discount_amount: 0 }),
  ]);
  expect(b.rows.map((r) => [r.name, r.discount, r.count])).toEqual([["SB10", 2000, 1], ["SB5", 500, 1], ["10% Off, Code Not Saved", 2000, 1], ["Website, Code Not Sent", 1000, 1]]);
  expect(b.rows.reduce((s, r) => s + r.discount, 0)).toBe(b.total);
});

test("a list reads well on screen, saves plain numbers, and can be searched", () => {
  const list = orderList([order("SB-1", [line("Zoya", 125000)], { delivery_name: "Asha" }), order("SB-2", [line("Raha", 5000)], { delivery_name: "Meera" })], { name: "Orders: Test" });
  const value = list.columns.find((c) => c.key === "value");
  expect(shownOf(value, list.rows[0])).toBe("₹1,25,000");
  const file = fileOf(list);
  expect(file.filename).toBe("orders_test");
  expect(file.rows[0][file.headers.indexOf("Order Value")]).toBe(125000);
  expect(findRows(list, "raha").map((o) => o.id)).toEqual(["SB-2"]);
});
