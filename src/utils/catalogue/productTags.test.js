import { NOT_SET, categoryOptions, cleanGenders, cleanTags, listedFor, matchesTags, tagText } from "./productTags";
import { draftFromRows, rowsForSave } from "./designModel";
import { CUSTOM_MENS_SKU } from "../itemCategory";

const on = (p) => ["women", "men", "kids"].filter((a) => listedFor(p, a));

test("a product with no gender is listed on the order form exactly as before", () => {
  expect(on({ sku_id: "SKU-0001" })).toEqual(["women", "kids"]);
  expect(on({ sku_id: "SKU-0001", genders: [], categories: ["Suits"] })).toEqual(["women", "kids"]);
  expect(on({ sku_id: CUSTOM_MENS_SKU })).toEqual(["men"]);
  expect(on({ sku_id: CUSTOM_MENS_SKU, genders: ["Women"] })).toEqual(["men"]);
});

test("a product with a gender is listed only there", () => {
  expect(on({ genders: ["Men"] })).toEqual(["men"]);
  expect(on({ genders: ["Women", "Men"] })).toEqual(["women", "men"]);
  expect(on({ genders: ["Kids"] })).toEqual(["kids"]);
});

test("filters: any of the chosen, or missing", () => {
  expect(matchesTags(["Suits"], "")).toBe(true);
  expect(matchesTags(undefined, [])).toBe(true);
  expect(matchesTags(["Suits", "Gowns"], "gowns")).toBe(true);
  expect(matchesTags(["Suits"], ["Gowns", NOT_SET])).toBe(false);
  expect(matchesTags(undefined, NOT_SET)).toBe(true);
});

test("names are kept once, and the filter list includes names only on products", () => {
  expect(cleanTags([" Suit  Sets ", "suit sets", "", null, "Gowns"])).toEqual(["Suit Sets", "Gowns"]);
  expect(cleanGenders(["kids", "Women", "Ladies"])).toEqual(["Women", "Kids"]);
  expect(categoryOptions(["Suits"], [{ categories: ["Gowns", "suits"] }, {}]).map((o) => o.label)).toEqual(["Gowns", "Suits", "Category missing"]);
  expect(tagText({ genders: ["Women", "Kids"], categories: ["Suits"] })).toBe("Women, Kids · Suits");
  expect(tagText({})).toBe("");
});

test("a design saves its gender and category, and leaves them out where the database has no such fields", () => {
  const row = { id: "p", name: "Raha", base_price: 100, available_size: ["S"] };
  const old = rowsForSave(draftFromRows(row, [{ id: "c", colour: "Red" }], [], [])).product;
  expect("genders" in old || "categories" in old).toBe(false);
  const d = draftFromRows({ ...row, genders: ["Women"], categories: ["Suits"] }, [{ id: "c", colour: "Red" }], [], []);
  expect(rowsForSave(d).product).toMatchObject({ genders: ["Women"], categories: ["Suits"] });
  expect(rowsForSave({ ...d, genders: [], categories: [] }).product).toMatchObject({ genders: [], categories: [] });
});
