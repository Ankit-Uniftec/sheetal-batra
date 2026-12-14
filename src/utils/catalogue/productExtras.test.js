import { combinationExtra, extraStillNeeded, extrasOnOffer, startingExtras } from "./productExtras";
import { designLineFields, repriceDesignLine } from "./designOrderLine";

const all = [{ name: "Potli ", price: 4500 }, { name: "Lining", price: 2500 }, { name: "Slip", price: 0 }];
const v = (id, o) => ({ id, fabric: "", top: "Kurta", bottom: "Palazzo", dupatta: "", extra: "", active: true, ...o });
const design = {
  product: { id: "p", name: "Daneen", base_price: 40000, discount_exempt_amount: 0 },
  colours: [], rules: [{ id: "r", kind: "add", match: { extra: "Potli" }, amount: 5000, active: true }],
  variations: [v("a"), v("b", { extra: "Potli" }), v("c", { top: "Dress", bottom: "", extra: "Slip" }), v("d", { extra: "Belt", active: false })],
  stock: [{ variation_id: "a", size: "M", inventory: 1 }],
};
const kurta = { top: "Kurta", bottom: "Palazzo", dupatta: "", fabric: "", size: "M" };
const dress = { ...kurta, top: "Dress", bottom: "" };
const total = (line, extras) => line.price + extras.reduce((n, x) => n + x.price, 0);

test("only the product's own extras, with their price", () => {
  expect(extrasOnOffer({ product: { extra_options: ["slip", "Potli"] }, all })).toEqual([{ name: "Potli ", price: 4500 }, { name: "Slip", price: 0 }]);
  expect(extrasOnOffer({ product: { extra_options: null }, all })).toEqual([]);
  expect(extrasOnOffer({ product: design.product, design, all, choice: kurta })).toEqual([{ name: "Potli ", price: 5000 }, { name: "Slip", price: 0 }]);
  expect(extrasOnOffer({ product: design.product, design, all, choice: kurta, noPrice: true })[0].price).toBe(0);
});

test("an extra with its own price rule is charged once", () => {
  const extras = [{ name: "Potli", price: 5000 }];
  const extra = combinationExtra(design, kurta, extras);
  expect(extra).toBe("Potli");
  const line = designLineFields(design, { ...kurta, extra }, null, { extras });
  expect([line.price, total(line, extras), line.payment_order_type]).toEqual([40000, 45000, "Standard"]);
  expect(line.price_parts.reduce((n, p) => n + p.amount, 0)).toBe(40000);
  // another price in the line (saved earlier): the total still follows the rule
  const old = [{ name: "Potli", price: 4500 }];
  expect(total(designLineFields(design, { ...kurta, extra }, null, { extras: old }), old)).toBe(45000);
});

test("an extra never makes a listed outfit Custom, and an extra it is sold with is asked for", () => {
  expect(combinationExtra(design, kurta, [{ name: "Slip" }])).toBe("");
  expect(combinationExtra(design, dress, [{ name: "Slip" }])).toBe("Slip");
  expect(extraStillNeeded(design, dress, [])).toBe("Slip");
  expect(extraStillNeeded(design, dress, [{ name: "Slip" }])).toBe("");
  expect(extraStillNeeded(design, kurta, [])).toBe("");
});

test("a ready piece stays ready when an extra is added to it", () => {
  expect(combinationExtra(design, kurta, [{ name: "Potli" }], true)).toBe("");
  expect(combinationExtra(design, { ...kurta, size: "L" }, [{ name: "Potli" }], true)).toBe("Potli");
});

test("a product opens with an extra only when it is always sold with it", () => {
  expect(startingExtras(design, design.variations[1], [], null)).toEqual([]);
  expect(startingExtras(design, design.variations[2], [{ name: "Slip", price: 0 }], { name: "Ivory", hex: "#fff" })).toEqual([{ name: "Slip", color: { name: "Ivory", hex: "#fff" }, price: 0 }]);
});

test("changing a line in the order follows its extras", () => {
  const line = { ...kurta, is_design: true, design_id: "p", extras: [{ name: "Potli", price: 5000 }], additionals: [], fulfilment: "make", price: 1 };
  expect(repriceDesignLine(line, design, null)).toMatchObject({ design_extra: "Potli", price: 40000, variation_id: "b" });
  expect(repriceDesignLine({ ...line, extras: [], design_extra: "" }, design, null)).toMatchObject({ design_extra: null, price: 40000, variation_id: "a" });
  // a line from before this rule keeps the extra inside its price
  expect(repriceDesignLine({ ...line, extras: [], design_extra: "Potli" }, design, null)).toMatchObject({ design_extra: "Potli", price: 45000 });
});
