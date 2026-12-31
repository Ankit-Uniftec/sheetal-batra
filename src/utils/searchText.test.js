import { matchesSearch, orderSearchWords, productSearchText } from "./searchText";

test("a SKU is found however it is typed", () => {
  ["SKU-1234", "sku-1234", "sku1234", "sku 1234", "1234"].forEach((q) => expect(matchesSearch("Raha SKU-1234", q)).toBe(true));
  expect(matchesSearch("Raha SKU-1234", "sku1235")).toBe(false);
  expect(matchesSearch(["Raha", "SKU-1234"], "1234 raha")).toBe(true);
  expect(matchesSearch("Raha", "  ")).toBe(true);
  expect(matchesSearch(["Raha", null], "-")).toBe(false);
});

test("a design is found by the SKU of any of its combinations, and by colour", () => {
  const design = {
    colours: [{ colour: "Ivory" }, { colour: "Old Pink", active: false }],
    variations: [{ sku: "SKU-0001" }, { sku: "SKU-0888" }, { sku: "SKU-0999", active: false }, { sku: null }],
  };
  const words = orderSearchWords({ sku_id: "SKU-0001" }, design, ["Alia"]);
  expect(words).toBe("SKU-0001 SKU-0888 Ivory Alia");
  expect(matchesSearch(words, "sku0888")).toBe(true);
  expect(orderSearchWords(null, null)).toBe("");
});

test("a stock row is found by its own and its design's SKU", () => {
  const row = { name: "Raha Ivory", sku_id: "SKU-0888", design_sku: "SKU-0001" };
  expect(matchesSearch(productSearchText(row), "0001")).toBe(true);
  expect(matchesSearch(productSearchText(undefined), "x")).toBe(false);
});
