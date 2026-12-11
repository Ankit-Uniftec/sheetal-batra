import { comboId, comboParts, comboName, expandDesignCatalogue, comboLedgerRows } from "./designStockRows";
import { productType, stockFor, buildVariantIndex, TYPE_LXRTS } from "./stockRoomModel";

const raha = { id: "d1", name: "Raha", sku_id: "SKU-1", available_size: ["S", "M"], sync_enabled: false };
const old = { id: "p9", name: "Old LXRTS", sync_enabled: true };
const combos = [
  { id: "v1", product_id: "d1", colour_id: "c1", fabric: "Velvet", top: "Long Kurta", bottom: "Palazzo", dupatta: "Light Dupatta", extra: "", active: true },
  { id: "v2", product_id: "d1", colour_id: "c1", fabric: "Velvet", top: "Long Kurta", bottom: "Palazzo", dupatta: "Heavy Dupatta", extra: "", active: false },
];
const colours = [{ id: "c1", colour: "Emerald Green" }];

test("ids split back into product and combination; old ids have none", () => {
  expect(comboParts(comboId("d1", "v1"))).toEqual({ productId: "d1", variationId: "v1" });
  expect(comboParts("p9")).toEqual({ productId: "p9", variationId: null });
  expect(comboName("Raha", combos[0], "Emerald Green")).toBe("Raha - Emerald Green, Velvet, Long Kurta, Palazzo, Light Dupatta");
});

test("a design becomes one row per active combination, counted per size, never sent to Shopify", () => {
  const variants = [
    { id: "r1", product_id: "d1", variation_id: "v1", size: "M", inventory: 2 },
    { id: "r2", product_id: "d1", variation_id: "v2", size: "M", inventory: 5 },   // switched-off combination
    { id: "r3", product_id: "d1", variation_id: null, size: "M", inventory: 9 },   // no combination
    { id: "r4", product_id: "p9", size: "L", inventory: 3 },
  ];
  const out = expandDesignCatalogue({ products: [raha, old], variants, designIds: ["d1"], designVariations: combos, designColours: colours });
  // the switched-off combination still holds 5, so it stays (marked) until they are gone
  expect(out.products.map((p) => p.id)).toEqual(["d1~v1", "d1~v2", "p9"]);
  expect(out.products[1]).toMatchObject({ switched_off: true });
  expect(out.products[1].name).toMatch(/\(switched off\)$/);
  const row = out.products[0];
  expect(row).toMatchObject({ design_combo: true, sync_enabled: false, shopify_product_id: null, variation_id: "v1" });
  expect(productType(row)).toBe(TYPE_LXRTS);
  const stock = stockFor(row, buildVariantIndex(out.variants));
  expect(stock).toMatchObject({ total: 2, bySize: { S: 0, M: 2 } });
  expect(stockFor(old, buildVariantIndex(out.variants)).total).toBe(3);
});

test("ledger rows of a design point at the combination row", () => {
  expect(comboLedgerRows([{ product_id: "d1", variation_id: "v1", qty: 1 }, { product_id: "p9", qty: 2 }]).map((r) => r.product_id))
    .toEqual(["d1~v1", "p9"]);
});

test("r41: a combination listed per colour is not also a colourless stock row", () => {
  const out = expandDesignCatalogue({
    products: [{ id: "D", name: "Aabisah", available_size: ["M"] }],
    variants: [],
    designIds: ["D"],
    designVariations: [
      { id: "all", product_id: "D", colour_id: null, fabric: "", top: "Kurta", bottom: "Dhoti", dupatta: "", extra: "" },
      { id: "all-dup", product_id: "D", colour_id: null, fabric: "", top: "Kurta", bottom: "Dhoti", dupatta: "Dupatta", extra: "" },
      { id: "red", product_id: "D", colour_id: "c1", fabric: "", top: "Kurta", bottom: "Dhoti", dupatta: "", extra: "" },
    ],
    designColours: [{ id: "c1", colour: "Deep Red" }],
  });
  expect(out.products.map((p) => p.variation_id).sort()).toEqual(["all-dup", "red"]);
});

test("a switched-off combination with nothing left is not a row", () => {
  const out = expandDesignCatalogue({ products: [raha], variants: [{ id: "r2", product_id: "d1", variation_id: "v2", size: "M", inventory: 0 }],
    designIds: ["d1"], designVariations: combos, designColours: colours });
  expect(out.products.map((p) => p.id)).toEqual(["d1~v1"]);
});
