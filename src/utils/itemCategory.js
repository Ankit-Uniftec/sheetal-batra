// ============================================================
// Item category (Women / Men / Kids) — single source of truth.
//
// An order item records its category in two ways: `category`
// ("Women" / "Kids", newer items) and `isKids` (true / false, all
// items; the only field on older and Shopify items). Read it ONLY
// through getItemCategory() so every screen and PDF agrees, and so
// a new category shows correctly everywhere at once.
//
// "Men" can be chosen on the store order form. For now it is a label
// only: a men's piece uses the women's sizes, chart and measurements.
// Men's own sizes / chart / measurements come later (Release 21).
// ============================================================
import { B2B_SIZE_OPTIONS } from "./b2bSizeChart";

export const CATEGORY_WOMEN = "Women";
export const CATEGORY_MEN = "Men";
export const CATEGORY_KIDS = "Kids";

// Every category an item can carry.
export const ALL_CATEGORIES = [CATEGORY_WOMEN, CATEGORY_MEN, CATEGORY_KIDS];

// The categories staff can choose on the store order form.
export const ORDER_CATEGORIES = [CATEGORY_WOMEN, CATEGORY_MEN, CATEGORY_KIDS];

// Adult (women's) letter sizes — the same list as the B2B / house size chart.
export const WOMEN_SIZE_OPTIONS = B2B_SIZE_OPTIONS;

// Kids sizes are ages.
export const KIDS_SIZE_OPTIONS = [
  "1-2 yrs", "2-3 yrs", "3-4 yrs", "4-5 yrs", "5-6 yrs", "6-7 yrs", "7-8 yrs", "8-9 yrs",
  "9-10 yrs", "10-11 yrs", "11-12 yrs", "12-13 yrs", "13-14 yrs", "14-15 yrs", "15-16 yrs",
];

/**
 * The category of an order item: "Women", "Men" or "Kids".
 * Uses `category` when it is a known one (any letter case), otherwise
 * falls back to `isKids`. Anything missing or unknown → "Women", so a
 * bad value can never break a screen or block an order.
 */
export function getItemCategory(item) {
  const raw = String(item?.category ?? "").trim().toLowerCase();
  const known = ALL_CATEGORIES.find((c) => c.toLowerCase() === raw);
  if (known) return known;
  return item?.isKids ? CATEGORY_KIDS : CATEGORY_WOMEN;
}

// Boys / Girls of a kids piece (client, 31 Dec 2026): kids_gender on the line.
// Older kids pieces have none; it is never guessed.
export const KIDS_GENDERS = [{ value: "Boys", label: "Boy" }, { value: "Girls", label: "Girl" }];
export const kidsGenderOf = (item) => (isKidsItem(item) ? KIDS_GENDERS.find((g) => g.value === item?.kids_gender)?.value || "" : "");
/** The category as shown on screen: "Women", "Men", "Kids", "Kids (Girls)". */
export const categoryText = (item) => [getItemCategory(item), kidsGenderOf(item) && `(${kidsGenderOf(item)})`].filter(Boolean).join(" ");

export const isKidsItem = (item) => getItemCategory(item) === CATEGORY_KIDS;

// "Custom Men's Product" — the one catalogue product used to take men's
// orders while there is no men's catalogue. Recognised by its SKU (row added
// by db/meeting_points/custom_mens_product.sql). On the store order form it
// is listed only under Men, its Top / Bottom are typed in, and its price is
// typed per order (saved on the item as custom_price).
export const CUSTOM_MENS_SKU = "SB-MEN-CUSTOM";

/** Is this product (or order item — both carry sku_id) the Custom Men's Product? */
export const isCustomMensProduct = (productOrItem) =>
  String(productOrItem?.sku_id ?? "").trim().toUpperCase() === CUSTOM_MENS_SKU;

/** The standard size list for a category (Men use the Women's list until men's sizes exist). */
export function sizeOptionsFor(category) {
  return category === CATEGORY_KIDS ? KIDS_SIZE_OPTIONS : WOMEN_SIZE_OPTIONS;
}
