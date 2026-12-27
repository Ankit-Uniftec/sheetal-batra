import { retailCodeSplit, b2bCodeSplit, withCodeLines, skipFromLines, b2bStartSkip, tidySkip, codeReach } from "./codeScope";
import { b2bPricing } from "./b2bPricing";

const lehenga = { product_name: "Lehenga", price: 50000, quantity: 1, extras: [{ name: "Belt", price: 2000 }] };
const kurta = { product_name: "Kurta", price: 20000, quantity: 1 };
const withDupatta = { product_name: "Fadiya", price: 45000, quantity: 1, discount_exempt: 12500 };

test("retail: nothing unticked = the whole order, as before", () => {
  const s = retailCodeSplit([lehenga, kurta], { percents: [{ code: "SB10", pct: 10 }] });
  expect(s.percentAmount).toBe(7000); // 10% of 70,000, extras left out
  expect(s.lines.map((l) => l.discount)).toEqual([5000, 2000]);
  expect(s.lines[0].codes).toEqual(["SB10"]);
});

test("retail: a % code on one product only", () => {
  const s = retailCodeSplit([lehenga, kurta], { percents: [{ code: "SB10", pct: 10 }], skip: { SB10: [0] } });
  expect(s.total).toBe(2000);
  expect(s.lines).toMatchObject([{ discount: 0, codes: [] }, { discount: 2000, codes: ["SB10"], byCode: { SB10: 2000 } }]);
});

test("retail: two codes on different products", () => {
  const s = retailCodeSplit([lehenga, kurta], {
    percents: [{ code: "SB10", pct: 10 }, { code: "SBBIRTHDAY", pct: 5 }],
    skip: { SB10: [0], SBBIRTHDAY: [1] },
  });
  expect(s.lines.map((l) => l.discount)).toEqual([2500, 2000]);
  expect(s.lines.map((l) => l.codes)).toEqual([["SBBIRTHDAY"], ["SB10"]]);
});

test("retail: the dupatta part of a price takes no discount", () => {
  const s = retailCodeSplit([withDupatta], { percents: [{ code: "SB10", pct: 10 }] });
  expect(s.total).toBe(3250); // 10% of 32,500
});

test("retail: flat code minimum counts only its products, and is shared over them", () => {
  const flat = { code: "SHOPMORE28K", amount: 2200, minSpend: 28000 };
  const onKurta = retailCodeSplit([lehenga, kurta], { flat, skip: { SHOPMORE28K: [0] } });
  expect(onKurta.flatBase).toBe(20000);
  expect(onKurta.flatAmount).toBe(0); // kurta alone is below 28,000
  const both = retailCodeSplit([lehenga, kurta], { flat });
  expect(both.flatAmount).toBe(2200);
  expect(both.lines[0].discount + both.lines[1].discount).toBe(2200);
  expect(both.lines[1].codes).toEqual(["SHOPMORE28K"]);
});

test("retail: flat after % on the same line, never below zero", () => {
  const cheap = { product_name: "Potli", price: 1000, quantity: 1 };
  const s = retailCodeSplit([cheap], { percents: [{ code: "SB50", pct: 50 }], flat: { code: "SBFIRST", amount: 1000, minSpend: 0 } });
  expect(s.total).toBe(1000);
});

test("retail: parts always add up to the total, to the paisa", () => {
  const a = { price: 3333, quantity: 1 }, b = { price: 3333, quantity: 2 }, c = { price: 1111, quantity: 1 };
  const s = retailCodeSplit([a, b, c], { percents: [{ code: "X7", pct: 7 }], flat: { code: "SBFIRST", amount: 1000, minSpend: 0 } });
  expect(Math.round(s.lines.reduce((t, l) => t + l.discount, 0) * 100)).toBe(Math.round(s.total * 100));
});

test("b2b: nothing unticked matches b2bPricing", () => {
  const s = b2bCodeSplit([lehenga, kurta], 35, { code: "COL5", pct: 5 });
  const old = b2bPricing(72000, 35, 5);
  expect(s.markdownAmount).toBeCloseTo(old.markdownAmount);
  expect(s.collectorAmount).toBeCloseTo(old.collectorDiscountAmount, 1);
  expect(s.finalTotal).toBeCloseTo(old.finalTotal, 1);
});

test("b2b: collector code on one product only, markdown still on all", () => {
  const s = b2bCodeSplit([lehenga, kurta], 35, { code: "COL5", pct: 5 }, { COL5: [0] });
  expect(s.collectorAmount).toBe(650); // 5% of 20,000 x 65%
  expect(s.lines[0]).toEqual({ discount: 0, codes: [], byCode: {} });
  expect(s.finalTotal).toBeCloseTo(72000 * 0.65 - 650);
});

test("saving and reading back the ticks", () => {
  const split = retailCodeSplit([lehenga, kurta], { percents: [{ code: "SB10", pct: 10 }], skip: { SB10: [0] } });
  const saved = withCodeLines([lehenga, kurta], split);
  expect(saved[1]).toMatchObject({ code_discount: 2000, codes: ["SB10"] });
  expect(skipFromLines(saved, ["SB10"])).toEqual({ SB10: [0] });
  expect(skipFromLines([lehenga, kurta], ["SB10"])).toBeNull();
  // no code at all: the fields are left off
  const none = withCodeLines(saved, retailCodeSplit(saved, {}));
  expect(none[1].code_discount).toBeUndefined();
  expect(none[1].codes).toBeUndefined();
});

test("tidySkip and codeReach", () => {
  expect(tidySkip({ SB10: [0, 5], OLD: [1] }, [lehenga, kurta], ["SB10"])).toEqual({ SB10: [0] });
  expect(codeReach([lehenga, kurta, { is_charge: true, price: 500 }], { SB10: [0] }, "SB10")).toEqual({ on: 1, of: 2 });
});

// ---- the saved lines in returns, exchanges and reports ----
const { itemAmounts } = require("./itemNetAmount");
const { returnedValue } = require("./exchange");

test("per-product amounts use each line's own code discount", () => {
  const split = retailCodeSplit([lehenga, kurta], { percents: [{ code: "SB10", pct: 10 }], skip: { SB10: [0] } });
  const items = withCodeLines([lehenga, kurta], split);
  const order = { items, discount_amount: 2000, grand_total: 72000, net_total: 70000 };
  expect(itemAmounts(order, items[0])).toEqual({ gross: 52000, discount: 0, final: 52000 });
  expect(itemAmounts(order, items[1])).toEqual({ gross: 20000, discount: 2000, final: 18000 });
  // exchange of the kurta alone gives back what was paid for it
  expect(returnedValue(order, [1])).toBe(18000);
});

test("older orders without per-line codes share out by price, as before", () => {
  const order = { items: [lehenga, kurta], discount_amount: 7000, grand_total: 72000, net_total: 65000 };
  expect(itemAmounts(order, kurta).discount).toBe(2000);
});

test("b2b per-product amounts follow the ticked lines", () => {
  const split = b2bCodeSplit([lehenga, kurta], 35, { code: "COL5", pct: 5 }, { COL5: [0] });
  const items = withCodeLines([lehenga, kurta], split);
  const order = { is_b2b: true, items, markdown_percent: 35, net_total: split.finalTotal };
  expect(itemAmounts(order, items[0]).final).toBeCloseTo(52000 * 0.65);
  expect(itemAmounts(order, items[1]).final).toBeCloseTo(20000 * 0.65 - 650);
});

test("what each code takes off a line adds up to the line's discount", () => {
  const s = retailCodeSplit([lehenga, kurta], { percents: [{ code: "SB10", pct: 10 }, { code: "SB5", pct: 5 }], flat: { code: "SBFIRST", amount: 1000, minSpend: 0 } });
  s.lines.forEach((l) => expect(Object.values(l.byCode).reduce((a, v) => a + v, 0)).toBeCloseTo(l.discount, 2));
  expect(Object.keys(s.lines[0].byCode)).toEqual(["SB10", "SB5", "SBFIRST"]);
});

test("b2b: where the code starts on the review page", () => {
  expect(b2bStartSkip([lehenga, kurta], "COL5")).toEqual({ COL5: [0, 1] });            // new order: staff choose
  expect(b2bStartSkip([lehenga, kurta], "COL5", "col5")).toEqual({});                  // older order with this code: all, as placed
  expect(b2bStartSkip([lehenga, kurta], "NEW10", "COL5")).toEqual({ NEW10: [0, 1] });  // the code was changed: staff choose
  const saved = withCodeLines([lehenga, kurta], b2bCodeSplit([lehenga, kurta], 35, { code: "COL5", pct: 5 }, { COL5: [0] }));
  expect(b2bStartSkip(saved, "COL5", "COL5")).toEqual({ COL5: [0] });                  // saved choice kept
});
