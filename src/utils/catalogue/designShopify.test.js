import { dupattaKind, styleFits, sizeKey, suggestLinks, duplicatePicks, productNumberFrom } from "./designShopify";

jest.mock("../../lib/supabaseClient", () => ({ supabase: {} }));

const v = (id, size, style = "") => ({ variant_id: `gid://shopify/ProductVariant/${id}`, size, style });

test("dupatta kinds and Shopify styles", () => {
  expect(dupattaKind("")).toBe("without");
  expect(dupattaKind("Without Dupatta")).toBe("without");
  expect(dupattaKind("Light Dupatta")).toBe("light");
  expect(dupattaKind("Heavy Organza Dupatta")).toBe("heavy");
  expect(dupattaKind("Dupatta")).toBe("with");
  expect(styleFits("without", "Without Dupatta")).toBe(true);
  expect(styleFits("with", "Without Dupatta")).toBe(false);
  expect(styleFits("with", "With Dupatta")).toBe(true);
  expect(styleFits("light", "Heavy Dupatta")).toBe(false);
  expect(styleFits("heavy", "")).toBe(true);
  expect(sizeKey("XXL")).toBe("2xl");
  expect(sizeKey(" 2XL ")).toBe("2xl");
});

test("one combination: each size takes its Shopify size", () => {
  const rows = suggestLinks([{ id: "c1", dupatta: "" }], ["S", "M", "2XL", "7XL"], [v(1, "S"), v(2, "M"), v(3, "XXL")]);
  expect(rows.map((r) => [r.size, r.variantId.split("/").pop(), r.why])).toEqual([
    ["S", "1", ""], ["M", "2", ""], ["2XL", "3", ""], ["7XL", "", "No Shopify variant in this size"],
  ]);
});

test("with and without dupatta: the style decides", () => {
  const combos = [{ id: "plain", dupatta: "Without Dupatta" }, { id: "dup", dupatta: "Dupatta" }];
  const rows = suggestLinks(combos, ["M"], [v(1, "M", "With Dupatta"), v(2, "M", "Without Dupatta")]);
  expect(rows).toEqual([
    { variationId: "plain", size: "M", variantId: "gid://shopify/ProductVariant/2", why: "" },
    { variationId: "dup", size: "M", variantId: "gid://shopify/ProductVariant/1", why: "" },
  ]);
});

test("light and heavy, and a missing style", () => {
  const combos = [{ id: "l", dupatta: "Light Dupatta" }, { id: "h", dupatta: "Heavy Dupatta" }, { id: "n", dupatta: "Without Dupatta" }];
  const rows = suggestLinks(combos, ["L"], [v(1, "L", "Heavy Dupatta"), v(2, "L", "Light Dupatta")]);
  const by = Object.fromEntries(rows.map((r) => [r.variationId, r]));
  expect(by.l.variantId).toMatch(/\/2$/);
  expect(by.h.variantId).toMatch(/\/1$/);
  expect(by.n).toMatchObject({ variantId: "", why: "No Shopify variant in this size" });
});

test("two combinations with the same dupatta are left to choose; duplicates are found", () => {
  const combos = [{ id: "a", dupatta: "" }, { id: "b", dupatta: "" }];
  const rows = suggestLinks(combos, ["M"], [v(1, "M")]);
  expect(rows.every((r) => r.variantId === "" && /choose/.test(r.why))).toBe(true);
  expect([...duplicatePicks([{ variantId: "x" }, { variantId: "x" }, { variantId: "" }])]).toEqual(["x"]);
});

test("product number from what staff paste", () => {
  expect(productNumberFrom("8093434970301")).toBe("8093434970301");
  expect(productNumberFrom("gid://shopify/Product/8093434970301")).toBe("8093434970301");
  expect(productNumberFrom("https://admin.shopify.com/store/sb/products/8093434970301?variant=1")).toBe("8093434970301");
  expect(productNumberFrom("aabish-green")).toBe("");
});
