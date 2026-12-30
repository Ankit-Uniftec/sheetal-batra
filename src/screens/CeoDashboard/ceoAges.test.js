import { ageBoard, ageOn, favourites, gridRows, groupOfAge, ordersWith, standsOut } from "./ceoAges";

jest.mock("../../lib/supabaseClient", () => ({ supabase: {} }));

const item = (name, size, top, bottom, quantity = 1, more = {}) => ({ product_name: name, size, top_color: { name: top }, bottom_color: bottom ? { name: bottom } : undefined, quantity, price: 100, ...more });
const order = (id, user_id, items, more = {}) => ({ id, user_id, items, created_at: "2026-06-15T10:00:00", net_total: items.reduce((s, i) => s + 100 * i.quantity, 0), grand_total: 100, ...more });
const profiles = [{ id: "a", dob: "1996-06-16" }, { id: "b", dob: "1985-01-01" }, { id: "wrong", dob: "2026-06-01" }];
const sales = [
  order("1", "a", [item("Raha", "XXL", "Red", "Ivory", 2)]),
  order("2", "b", [item("Zoya", "M", "Red", "Red")]),
  order("3", "b", [item("Raha", "2XL", "Green"), item("Shipping", "", "", null, 1, { is_charge: true })]),
  order("4", "none", [item("Raha", "S", "Red")]),
  order("5", "wrong", [item("Raha", "S", "Red")]),
  order("6", "b", [item("Raha", "S", "Red")], { is_b2b: true }),
];

test("the age is the one on the day of the order", () => {
  expect(ageOn("1996-06-16", "2026-06-15T10:00:00")).toBe(29);
  expect(ageOn("1996-06-16", "2026-06-16T10:00:00")).toBe(30);
  expect(ageOn("2026-06-01", "2026-06-15")).toBeNull();
  expect(ageOn("1900-01-01", "2026-06-15")).toBeNull();
  expect(ageOn(null, "2026-06-15")).toBeNull();
  expect([24, 25, 34, 35, 65, null].map(groupOfAge)).toEqual(["u25", "25", "25", "35", "65", null]);
});

test("sales by age: unknown ages, impossible dates and B2B are left out and said so", () => {
  const b = ageBoard(sales, sales, profiles);
  expect(b.coverage).toMatchObject({ orders: 3, allOrders: 5 });
  const g = Object.fromEntries(b.groups.map((x) => [x.key, x]));
  expect(g["25"]).toMatchObject({ count: 1, clients: 1, qty: 2, repeatRate: 0 });
  expect(g["45"]).toMatchObject({ count: 0, revenue: 0, aov: 0 });
  const forties = b.groups.find((x) => x.count === 2);
  expect(forties).toMatchObject({ clients: 1, qty: 2, repeatRate: 100 });
  expect(b.groups.reduce((s, x) => s + x.share, 0)).toBeCloseTo(100);
});

test("designs, sizes and colours by age", () => {
  const b = ageBoard(sales, sales, profiles);
  const key = b.groups.find((x) => x.count === 2).key;
  expect(b.rows.designs.map((r) => r.name).sort()).toEqual(["Raha", "Zoya"]);
  // XXL and 2XL are one size
  expect(gridRows(b, "sizes").map((r) => [r.name, r.value])).toEqual([["M", 1], ["2XL", 3]]);
  // the same colour on top and bottom is one piece, not two
  expect(favourites(b, "colours", key).find((r) => r.name === "Red").qty).toBe(1);
  expect(gridRows(b, "designs")[0]).toMatchObject({ name: "Raha", value: 3, topGroup: "25 to 34" });
  expect(ordersWith(b, "designs", "Raha", key).map((o) => o.id)).toEqual(["3"]);
  expect(ordersWith(b, "designs", "Raha").map((o) => o.id)).toEqual(["1", "3"]);
});

test("a favourite needs enough pieces to stand out", () => {
  expect(standsOut([{ qty: 2, lift: 5 }, { qty: 3, lift: 1.2 }, { name: "x", qty: 3, lift: 1.4 }])).toEqual([{ name: "x", qty: 3, lift: 1.4 }]);
});
