import { genderBoard, genderKeyOf, ordersOfGender, shownGroups } from "./ceoGenders";
import { favourites, gridRows } from "./ceoAges";

const line = (name, price, over = {}) => ({ product_name: name, price, quantity: 1, size: "M", top_color: { name: "Red" }, ...over });
const order = (id, items, over = {}) => ({ id, user_id: `u${id}`, items, net_total: items.reduce((s, i) => s + i.price * i.quantity, 0), ...over });

const sales = [
  order("1", [line("Raha", 30000), line("Raha", 10000, { category: "Kids", isKids: true, kids_gender: "Girls", size: "3-4 yrs" })], { discount_amount: 4000 }),
  order("2", [line("Azad", 20000, { category: "Men" })]),
  order("3", [line("Raha", 5000, { isKids: true })]), // before Boys / Girls was asked
  order("4", [line("Raha", 5000, { category: "Kids", kids_gender: "Boys" })], { is_b2b: true }),
];

test("the group of a piece", () => {
  expect([{}, { category: "Men" }, { isKids: true }, { category: "Kids", kids_gender: "Boys" }, { category: "Kids", kids_gender: "Girls" }].map(genderKeyOf)).toEqual(["women", "men", "kids", "boys", "girls"]);
});

test("every piece counts once, with its own share of the order; the groups add up to the sales", () => {
  const b = genderBoard(sales);
  const by = Object.fromEntries(b.groups.map((g) => [g.key, g]));
  expect(Math.round(b.revenue)).toBe(70000);
  expect(Math.round(by.women.revenue)).toBe(30000);
  expect(Math.round(by.girls.revenue)).toBe(10000);
  expect(by.women.discount + by.girls.discount).toBeCloseTo(4000);
  expect(by.women.discount).toBeCloseTo(3000);
  expect([by.men.qty, by.boys.qty, by.kids.qty]).toEqual([1, 1, 1]);
  expect(by.boys.clients).toBe(0); // a partner is not a client
  expect(b.kids).toMatchObject({ qty: 3, known: 2 });
});

test("orders and favourites behind a figure", () => {
  const b = genderBoard(sales);
  expect(ordersOfGender(b, "designs", "Raha", "girls").map((o) => o.id)).toEqual(["1"]);
  expect(ordersOfGender(b, "designs", "Raha").map((o) => o.id).sort()).toEqual(["1", "3", "4"]);
  expect(favourites(b, "sizes", "girls")[0]).toMatchObject({ qty: 1, share: 100 });
  const [raha] = gridRows(b, "designs", "qty", b.groups);
  expect(raha).toMatchObject({ value: 4, topGroup: "Women" });
  expect(raha.cells.map((c) => c.value)).toEqual([1, 0, 1, 1, 1]);
});

test("nothing sold", () => {
  const b = genderBoard([]);
  expect(shownGroups(b)).toEqual([]);
  expect(shownGroups(b, true).map((g) => g.key)).toEqual(["women", "men", "boys", "girls"]);
});
