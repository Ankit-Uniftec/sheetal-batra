import { supabase } from "../../lib/supabaseClient";
import { fetchAllRows } from "../fetchAllRows";
import { cleanTags, norm, same } from "./productTags";

// Reading and saving Gender and Category (r60_01). The rules are in productTags.js.

const notSetUp = (e) => !!e && (["42703", "42P01", "PGRST202", "PGRST204", "PGRST205"].includes(e.code) || /does not exist|schema cache/i.test(e.message || ""));

/**
 * The genders and categories in use and the category list. Never throws:
 * { ready: false } when r60_01 is not on this database.
 * @returns {Promise<{ ready: boolean, categories: string[], byId: Object }>}
 */
export async function loadProductTags() {
  const accessories = await loadAccessoryTypes();
  const none = { ready: false, categories: [], byId: accessories.byId, accessories: accessories.ready };
  try {
    const [list, rows] = await Promise.all([
      supabase.from("product_categories").select("name").order("name"),
      fetchAllRows("products", (q) => q.select("id, genders, categories").or("genders.neq.{},categories.neq.{}").order("id")),
    ]);
    const error = list.error || rows.error;
    if (error) {
      if (!notSetUp(error)) console.warn("Gender and category not read:", error.message);
      return none;
    }
    const byId = { ...accessories.byId };
    (rows.data || []).forEach((r) => { byId[String(r.id)] = { ...byId[String(r.id)], genders: r.genders || [], categories: r.categories || [] }; });
    return { ready: true, accessories: accessories.ready, categories: cleanTags((list.data || []).map((r) => r.name)), byId };
  } catch (e) {
    console.warn("Gender and category not read:", e.message);
    return none;
  }
}

/** The accessory types in use (r62_01); { ready: false } when it is not on this database. */
async function loadAccessoryTypes() {
  const { data, error } = await supabase.from("products").select("id, accessory_type").not("accessory_type", "is", null).order("id");
  if (error) {
    if (!notSetUp(error)) console.warn("Accessories not read:", error.message);
    return { ready: false, byId: {} };
  }
  return { ready: true, byId: Object.fromEntries((data || []).map((r) => [String(r.id), { accessory_type: r.accessory_type }])) };
}

/** Only the category list, for the product forms. Never throws: a failed read must not stop a form opening. */
export async function loadCategoryList() {
  try {
    const { data, error } = await supabase.from("product_categories").select("name").order("name");
    if (!error) return { ready: true, categories: cleanTags((data || []).map((r) => r.name)) };
    if (!notSetUp(error)) console.warn("Categories not read:", error.message);
  } catch (e) {
    console.warn("Categories not read:", e.message);
  }
  return { ready: false, categories: [] };
}

/** Add names that are not in the list yet (a name already there is left alone). */
export async function saveCategoryNames(names) {
  const wanted = cleanTags(names);
  if (!wanted.length) return;
  const { categories } = await loadCategoryList();
  for (const name of wanted.filter((n) => !categories.some((c) => same(c, n)))) {
    const { error } = await supabase.from("product_categories").insert({ name });
    if (error && error.code !== "23505") throw new Error(`The category "${name}" could not be saved: ${error.message}`);
  }
}

/** Rename a category on every product that has it. Returns how many products. */
export async function renameCategory(from, to) {
  const { data, error } = await supabase.rpc("product_category_rename", { p_old: from, p_new: norm(to) });
  if (error) throw new Error(error.message);
  return Number(data) || 0;
}
