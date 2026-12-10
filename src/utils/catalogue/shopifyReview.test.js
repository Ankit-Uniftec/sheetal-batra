import { gid, reviewShopify } from "./shopifyReview";

const sp = (id, title, status, variants = []) => ({
  id: `gid://shopify/Product/${id}`, title, status,
  sizes: variants.map(([v, size, style = ""]) => ({ size, style, variant_id: `gid://shopify/ProductVariant/${v}` })),
});

test("gid accepts GIDs and numbers only", () => {
  expect(gid("12", "Product")).toBe("gid://shopify/Product/12");
  expect(gid("gid://shopify/Product/12", "Product")).toBe("gid://shopify/Product/12");
  expect(gid("abc", "Product")).toBe("");
  expect(gid(null, "Product")).toBe("");
});

test("lists new Shopify products, missing design colours and unlinked sizes", () => {
  const r = reviewShopify({
    shopify: [
      sp(1, "Raha - Emerald (LXRTS)", "ACTIVE", [[11, "S"], [12, "M"], [13, "L", "With Dupatta"]]),
      sp(2, "Brand new kurta", "ACTIVE"),
      sp(3, "Old accessory", "ACTIVE"),
      sp(4, "Gone colour", "ARCHIVED"),
      sp(5, "Archived and unlinked", "ARCHIVED"),
    ],
    colourLinks: [
      { shopify_product_id: "1", design: "Raha", colour: "Emerald" },
      { shopify_product_id: "gid://shopify/Product/4", design: "Raha", colour: "Rose" },
      { shopify_product_id: "9", design: "Aabisah", colour: "Mint" },
    ],
    sizeLinks: [{ shopify_variant_id: "11" }, { shopify_variant_id: "gid://shopify/ProductVariant/12" }],
    products: [{ shopify_product_id: "3" }, { shopify_product_id: null }],
  });
  expect(r.new.map((p) => p.title)).toEqual(["Brand new kurta"]);
  expect(r.missing).toEqual([
    { id: "gid://shopify/Product/9", design: "Aabisah", colour: "Mint", why: "Not on Shopify any more" },
    { id: "gid://shopify/Product/4", design: "Raha", colour: "Rose", why: "Archived on Shopify" },
  ]);
  expect(r.sizes).toEqual([{ id: "gid://shopify/Product/1", design: "Raha", colour: "Emerald", title: "Raha - Emerald (LXRTS)", sizes: ["L (With Dupatta)"] }]);
});
