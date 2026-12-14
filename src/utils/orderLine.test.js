import { lineTotalOf, extrasTotalOf, patchB2bLine, placedLineExtras } from "./orderLine";
import { itemAmounts } from "./itemNetAmount";

const bag = { name: "Potli Bag", price: 2500 };
const line = (x = {}) => ({ price: 20000, quantity: 3, extras: [bag], ...x });

describe("extras", () => {
  test("are charged for every piece", () => expect(lineTotalOf(line({ extras_per_piece: true }))).toBe(67500));
  test("stay as agreed on an order placed before the rule", () => expect(lineTotalOf(line())).toBe(62500));
  test("no extras, no quantity", () => expect([extrasTotalOf({}), lineTotalOf({ price: 100 })]).toEqual([0, 100]));
});

describe("a change in the cart", () => {
  test("a new quantity or a new extra charges extras per piece", () => {
    expect(lineTotalOf(patchB2bLine(line(), { quantity: 2 }))).toBe(45000);
    expect(lineTotalOf(patchB2bLine(line(), { extras: [bag, bag] }))).toBe(75000);
  });
  test("a colour, a note or a date does not change the amount", () => {
    expect(lineTotalOf(patchB2bLine(line(), { extras: [{ ...bag, color: { name: "Gold" } }] }))).toBe(62500);
    expect(lineTotalOf(patchB2bLine(line(), { notes: "x", size: "L" }))).toBe(62500);
  });
  test("the price follows a customisation added, changed or removed", () => {
    const a = patchB2bLine(line({ additionals: [] }), { additionals: [{ name: "Longer sleeves", price: "1500" }] });
    expect(a.price).toBe(21500);
    expect(patchB2bLine(a, { additionals: [{ name: "Longer sleeves", price: 1000 }] }).price).toBe(21000);
    expect(patchB2bLine(a, { additionals: [] }).price).toBe(20000);
  });
  test("a kids line follows its size's discount", () => {
    const kidsPctFor = (s) => ({ "1-2 yrs": 60, "5-6 yrs": 40 }[s] || 0);
    expect(patchB2bLine({ price: 4500, quantity: 1, isKids: true, size: "1-2 yrs", additionals: [{ price: 500 }] }, { size: "5-6 yrs" }, { kidsPctFor }).price).toBe(6500);
  });
  test("stock stays free, and a catalogue design is left to its own rules", () => {
    expect(patchB2bLine(line({ price: 0 }), { additionals: [{ price: 900 }] }, { isStock: true }).price).toBe(0);
    expect(patchB2bLine(line(), { additionals: [{ price: 900 }] }, { isDesign: true }).price).toBe(20000);
  });
});

describe("a placed order", () => {
  test("a line that had extras keeps the way they were charged", () => {
    expect(placedLineExtras(line(), [bag, bag])).toEqual({ extras: [bag, bag] });
    expect(placedLineExtras(line({ extras: [] }), [bag])).toEqual({ extras: [bag], extras_per_piece: true });
    expect(placedLineExtras(line({ extras: [] }), [])).toEqual({ extras: [] });
  });
});

describe("a B2B order's value by product", () => {
  test("adds up to what the partner pays, after markdown and code", () => {
    const order = { is_b2b: true, items: [line({ extras_per_piece: true }), { price: 32500, quantity: 1, additionals: [{ price: 1000 }] }], grand_total: 100000, markdown_amount: 30000, discount_amount: 7000, grand_total_after_discount: 63000 };
    const finals = order.items.map((i) => itemAmounts(order, i).final);
    expect(finals[0]).toBeCloseTo(42525);
    expect(finals[0] + finals[1]).toBeCloseTo(63000);
  });
  test("a gift is worth nothing in sales", () => {
    const order = { is_b2b: true, items: [line()], grand_total: 0, grand_total_after_discount: 0, net_total: 0 };
    expect(itemAmounts(order, order.items[0]).final).toBe(0);
  });
  test("a store order is worked out as before", () => {
    const order = { items: [{ price: 10000, quantity: 1, extras: [bag] }], discount_amount: 1000 };
    expect(itemAmounts(order, order.items[0])).toEqual({ gross: 12500, discount: 1000, final: 11500 });
  });
  test("a store order with extras for each piece", () => {
    const order = { items: [line({ extras_per_piece: true })], discount_amount: 6000 };
    expect(itemAmounts(order, order.items[0])).toEqual({ gross: 67500, discount: 6000, final: 61500 });
  });
});
