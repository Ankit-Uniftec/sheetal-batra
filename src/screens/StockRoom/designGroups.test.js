import { groupDesignRows, stockStatus, isDesignRow, designIdOf, comboLabel, TYPE_LXRTS } from "./stockRoomModel";

const combo = (id, design, total, bySize, extra = {}) => ({
  id: `${design}~${id}`, type: TYPE_LXRTS, price: 1000, sold90: 1, value: total * 1000,
  product: { id: `${design}~${id}`, name: `Raha - Green, ${id}`, design_combo: true, design_product_id: design, design_name: "Raha", design_sku: "SKU-1" },
  stock: { type: TYPE_LXRTS, tracked: true, unlimited: false, total, bySize, sizes: Object.keys(bySize), invalidSizes: [] },
  status: stockStatus({ tracked: true, total }, { design: true }),
  ...extra,
});
const old = { id: "p9", type: TYPE_LXRTS, product: { id: "p9", name: "Old" }, stock: { total: 3 }, status: "low" };

test("a design with no ready piece is made to order, not out of stock", () => {
  expect(stockStatus({ tracked: true, unlimited: false, total: 0 }, { design: true })).toBe("mto");
  expect(stockStatus({ tracked: true, unlimited: false, total: 0 })).toBe("out");
  expect(stockStatus({ tracked: true, unlimited: false, total: 3 }, { design: true })).toBe("low");
});

test("combinations add up to one design row; other rows are untouched", () => {
  const rows = [combo("a", "d1", 2, { S: 1, M: 1 }), old, combo("b", "d1", 5, { M: 3, L: 2 }), combo("c", "d2", 0, { M: 0 })];
  const out = groupDesignRows(rows);
  expect(out.map((r) => r.id)).toEqual(["d1", "p9", "d2"]);
  const d1 = out[0];
  expect(d1).toMatchObject({ isDesignGroup: true, sold90: 2, value: 7000, withStock: 2, status: "ok" });
  expect(d1.product).toMatchObject({ id: "d1", name: "Raha", sku_id: "SKU-1" });
  expect(d1.stock).toMatchObject({ total: 7, bySize: { S: 1, M: 4, L: 2 }, sizes: ["S", "M", "L"] });
  expect(d1.combos.map((c) => c.id)).toEqual(["d1~b", "d1~a"]); // most stock first
  expect(out[2]).toMatchObject({ status: "mto", withStock: 0 });
  expect(out[1]).toBe(old);
});

test("helpers", () => {
  const c = combo("a", "d1", 0, {});
  expect(isDesignRow(c)).toBe(true);
  expect(isDesignRow(old)).toBe(false);
  expect(designIdOf(c)).toBe("d1");
  expect(designIdOf(old)).toBe("p9");
  expect(comboLabel(c)).toBe("Green, a");
});

test("Integrity: a design combination is not an LXRTS product missing its Shopify ID", () => {
  // eslint-disable-next-line global-require
  const { integrityFindings, buildVariantIndex } = require("./stockRoomModel");
  const products = [
    { id: "d1~v1", name: "Raha - Green", design_combo: true, sync_enabled: false, shopify_product_id: null },
    { id: "p1", name: "Old", sync_enabled: true, shopify_product_id: null },
  ];
  const variants = [{ product_id: "d1~v1", size: "M", inventory: 0 }, { product_id: "p1", size: "M", inventory: 1 }];
  const f = integrityFindings(products, buildVariantIndex(variants), variants);
  expect(f.malformedShopifyIds.map((p) => p.id)).toEqual(["p1"]);
  expect(f.lxrtsWithoutVariants).toEqual([]);
});
