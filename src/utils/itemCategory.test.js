import {
  getItemCategory, isKidsItem, sizeOptionsFor, ORDER_CATEGORIES, isCustomMensProduct,
  KIDS_SIZE_OPTIONS, WOMEN_SIZE_OPTIONS, categoryText, kidsGenderOf,
} from "./itemCategory";

test("old and Shopify items: category comes from isKids", () => {
  expect(getItemCategory({ isKids: true })).toBe("Kids");
  expect(getItemCategory({ isKids: false })).toBe("Women");
  expect(getItemCategory({})).toBe("Women");
  expect(getItemCategory(null)).toBe("Women");
});

test("a known category wins, in any letter case", () => {
  expect(getItemCategory({ category: "Kids", isKids: true })).toBe("Kids");
  expect(getItemCategory({ category: "Women", isKids: false })).toBe("Women");
  expect(getItemCategory({ category: " kids " })).toBe("Kids");
  expect(getItemCategory({ category: "Men" })).toBe("Men");
  expect(getItemCategory({ category: "MEN", isKids: false })).toBe("Men");
});

test("unknown category falls back to isKids, never breaks", () => {
  expect(getItemCategory({ category: "Unisex", isKids: true })).toBe("Kids");
  expect(getItemCategory({ category: "", isKids: false })).toBe("Women");
  expect(getItemCategory({ category: 42 })).toBe("Women");
});

test("isKidsItem and size lists", () => {
  expect(isKidsItem({ isKids: true })).toBe(true);
  expect(isKidsItem({ category: "Men" })).toBe(false);
  expect(sizeOptionsFor("Kids")).toBe(KIDS_SIZE_OPTIONS);
  expect(sizeOptionsFor("Women")).toBe(WOMEN_SIZE_OPTIONS);
  expect(WOMEN_SIZE_OPTIONS).toEqual(["XXS", "XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL", "5XL", "6XL"]);
  expect(KIDS_SIZE_OPTIONS).toHaveLength(15);
});

test("Men is choosable and uses the women's sizes for now", () => {
  expect(ORDER_CATEGORIES).toEqual(["Women", "Men", "Kids"]);
  expect(sizeOptionsFor("Men")).toBe(WOMEN_SIZE_OPTIONS);
});

test("Custom Men's Product is recognised by its SKU, on products and items", () => {
  expect(isCustomMensProduct({ sku_id: "SB-MEN-CUSTOM" })).toBe(true);
  expect(isCustomMensProduct({ sku_id: " sb-men-custom " })).toBe(true);
  expect(isCustomMensProduct({ sku_id: "SKU-0472" })).toBe(false);
  expect(isCustomMensProduct({})).toBe(false);
  expect(isCustomMensProduct(null)).toBe(false);
});

test("Boys / Girls is shown only when it was recorded on a kids piece", () => {
  expect(categoryText({ category: "Kids", kids_gender: "Girls" })).toBe("Kids (Girls)");
  expect(categoryText({ isKids: true })).toBe("Kids");
  expect(categoryText({ category: "Women", kids_gender: "Girls" })).toBe("Women");
  expect(kidsGenderOf({ category: "Kids", kids_gender: "x" })).toBe("");
});
