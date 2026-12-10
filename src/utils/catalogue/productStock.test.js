import { usesVariantStock, stockTypeLabel, variantStockMap, soldKeys, wasSold } from "./productStock";

const raha = { id: "D1", name: "Raha", is_design: true };
const lx = { id: "L1", name: "Mohsina (LXRTS)", sync_enabled: true };
const reg = { id: "R1", name: "Aabish Kurta", inventory: 3 };

test("design stock adds up every combination of a size; LXRTS keeps one row per size", () => {
  const variants = [
    { product_id: "D1", size: "M", inventory: 2, variation_id: "v1" },
    { product_id: "D1", size: "M", inventory: 1, variation_id: "v2" },
    { product_id: "D1", size: "L", inventory: 4, variation_id: "v1" },
    { product_id: "L1", size: "M", inventory: 5 },
    { product_id: "X9", size: "M", inventory: 7 },
  ];
  expect(variantStockMap(variants, [raha, lx])).toEqual({ D1: { M: 3, L: 4 }, L1: { M: 5 } });
  expect([raha, lx, reg].map(usesVariantStock)).toEqual([true, true, false]);
  expect([raha, lx, reg, { inventory: 9999 }].map(stockTypeLabel)).toEqual(["Design", "LXRTS", "Regular", "MTO"]);
});

test("a design is sold when a line points at it, whatever the line's long name", () => {
  const sold = soldKeys([{ items: [
    { is_design: true, design_id: "D1", product_id: "D1", product_name: "Raha - Emerald Green, Velvet, Kurta" },
    { product_id: null, product_name: "Aabish Kurta" },
  ] }]);
  expect(wasSold(raha, sold)).toBe(true);
  expect(wasSold(reg, sold)).toBe(true);   // old line matched by name, as before
  expect(wasSold(lx, sold)).toBe(false);
});
