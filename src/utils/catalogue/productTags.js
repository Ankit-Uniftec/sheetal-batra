import { isCustomMensProduct } from "../itemCategory";
import { isAccessory } from "./accessories";

// ============================================================
// Gender and Category of a product (client point 13, r60_01).
//
// products.genders      any of Women, Men, Kids. Empty = not set.
// products.categories   names from product_categories. Empty = not set.
//
// Both are optional and nothing sets them by itself. Before r60_01 is run on a
// database the fields are simply not shown. Pure functions; reading and saving
// are in productTagsData.js.
// ============================================================

export const GENDERS = ["Women", "Men", "Kids"];
/** The filter value for "nothing chosen yet". */
export const NOT_SET = "__none";

export const norm = (v) => String(v ?? "").trim().replace(/\s+/g, " ");
export const same = (a, b) => norm(a).toLowerCase() === norm(b).toLowerCase();

export const genderOptions = GENDERS.map((g) => ({ value: g, label: g }));

/** Names once each (case ignored), in the order given. */
export const cleanTags = (list) => (list || []).map(norm).filter((v, i, all) => v && all.findIndex((x) => same(x, v)) === i);
/** Genders in their fixed order. */
export const cleanGenders = (list) => GENDERS.filter((g) => (list || []).some((x) => same(x, g)));

/** Does a product match the chosen filter values? Nothing chosen = every product. */
export function matchesTags(values, chosen) {
  const want = [].concat(chosen || []).filter(Boolean);
  if (!want.length) return true;
  const have = values || [];
  return want.some((w) => (w === NOT_SET ? !have.length : have.some((h) => same(h, w))));
}

/** Filter choices for categories: the list, any other name still on a product, then "Category missing". */
export function categoryOptions(listed, products = []) {
  const names = cleanTags([...(listed || []), ...products.flatMap((p) => p?.categories || [])]).sort((a, b) => a.localeCompare(b));
  return [...names.map((n) => ({ value: n, label: n })), { value: NOT_SET, label: "Category missing" }];
}
export const genderFilterOptions = [...genderOptions, { value: NOT_SET, label: "Gender missing" }];
export const tagLabel = (value, what) => (value === NOT_SET ? `${what} missing` : value);

/** "Women, Kids · Suits", or "" when neither is set. */
export const tagText = (p) => [p?.genders, p?.categories].map((l) => (l || []).join(", ")).filter(Boolean).join(" · ");

/**
 * Whether the order form lists a product under Women, Men or Kids.
 * A product with no gender is listed as it always was: under Women and Kids,
 * and the Custom Men's Product under Men only.
 * An accessory (r62_01) is never listed here: it is added with "+ Add accessory".
 * @param audience "women" | "men" | "kids"
 */
export function listedFor(product, audience) {
  if (isAccessory(product)) return false;
  if (isCustomMensProduct(product)) return audience === "men";
  const genders = product?.genders || [];
  if (!genders.length) return audience !== "men";
  return genders.some((g) => g.toLowerCase() === audience);
}
