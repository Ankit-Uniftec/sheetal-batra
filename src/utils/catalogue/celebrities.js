import { supabase } from "../../lib/supabaseClient";
import { fetchAllRows } from "../fetchAllRows";
import { comboKey, comboLabel } from "./designModel";

// ============================================================
// "Worn by": celebrity names on a design (r49_01, table design_celebrities).
//
// A name is on the whole design, on one colour, on one combination (every
// colour), or on one combination in one colour. The order forms show a Celeb
// badge on the design, find it by the name, and say who wore the chosen look.
// Before r49_01 is run there are no names and nothing changes.
// ============================================================

const norm = (v) => String(v ?? "").trim().replace(/\s+/g, " ");
const low = (v) => norm(v).toLowerCase();
// Once each, case ignored, the first spelling kept.
const once = (names) => { const seen = new Set(); return names.filter((n) => n && !seen.has(n.toLowerCase()) && seen.add(n.toLowerCase())); };
const noTable = (e) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /design_celebrities/.test(e.message || ""));

/** A look as one value for a pick-list: "" = whole design, else colour and combination. */
export const lookValue = (colour, key) => (colour || key ? JSON.stringify([norm(colour), key || ""]) : "");
export function lookOf(value) {
  if (!value) return { colour: null, combo_key: null };
  const [colour, key] = JSON.parse(value);
  return { colour: colour || null, combo_key: key || null };
}

/** Names that apply to a choice ({ colour, fabric, top, bottom, dupatta, extra }), in order, once each. */
export function celebsFor(design, choice = {}) {
  const rows = design?.celebs || [];
  if (!rows.length) return [];
  const key = comboKey(choice);
  const names = rows.filter((r) => (!r.colour || low(r.colour) === low(choice.colour)) && (!r.combo_key || r.combo_key === key)).map((r) => norm(r.name));
  return once(names);
}

/** Every name on a design, once each. */
export function allCelebs(design) {
  return once((design?.celebs || []).map((r) => norm(r.name)));
}

/** "Worn by Aakriti Ahuja, Alisha Pekha and 2 more". */
export function wornByText(names, max = 2) {
  if (!names?.length) return "";
  const shown = names.slice(0, max).join(", ");
  return `Worn by ${shown}${names.length > max ? ` and ${names.length - max} more` : ""}`;
}

/** What a saved look covers, in words. */
export function lookLabel(row, combos = []) {
  const combo = row.combo_key ? combos.find((c) => (c.key || comboKey(c)) === row.combo_key) : null;
  const comboText = row.combo_key ? (combo ? comboLabel(combo) : "a combination no longer listed") : "";
  if (!row.colour && !row.combo_key) return "Whole design";
  if (!row.colour) return `${comboText}, any colour`;
  if (!row.combo_key) return `${norm(row.colour)}, every combination`;
  return `${norm(row.colour)} · ${comboText}`;
}

/** Names of these designs: { [productId]: rows }. Empty before r49_01. */
export async function loadCelebrities(productIds) {
  const ids = [...new Set((productIds || []).filter(Boolean).map(String))];
  if (!ids.length) return {};
  const out = {};
  for (let i = 0; i < ids.length; i += 300) {
    const { data, error } = await fetchAllRows("design_celebrities", (q) => q
      .select("id, product_id, name, colour, combo_key, sort_order").in("product_id", ids.slice(i, i + 300)).order("sort_order").order("id"));
    if (error) {
      if (!noTable(error)) console.warn("Celebrity names not read:", error.message);
      return {};
    }
    (data || []).forEach((r) => { (out[r.product_id] || (out[r.product_id] = [])).push(r); });
  }
  return out;
}

/** Designs whose names match a search, for the product search box: { [productId]: names }. */
export function celebSearchIndex(designs) {
  const out = {};
  Object.entries(designs || {}).forEach(([id, d]) => { const n = allCelebs(d); if (n.length) out[id] = n; });
  return out;
}

/**
 * Save the names of one design: the list in the form replaces the saved one.
 * @param rows [{ name, look }] where look is lookValue()
 */
export async function saveCelebrities(productId, rows, userEmail) {
  const clean = (rows || []).map((r, i) => ({ name: norm(r.name), ...lookOf(r.look), sort_order: i })).filter((r) => r.name);
  const seen = new Set();
  const unique = clean.filter((r) => { const k = `${r.name.toLowerCase()}|${low(r.colour)}|${r.combo_key || "~"}`; if (seen.has(k)) return false; seen.add(k); return true; });
  const { error: delError } = await supabase.from("design_celebrities").delete().eq("product_id", productId);
  if (delError) {
    if (noTable(delError)) {
      if (unique.length) throw new Error("Celebrity names are not set up on this database yet: run r49_01 first. Everything else was saved.");
      return;
    }
    throw new Error(`Celebrity names: ${delError.message}`);
  }
  if (!unique.length) return;
  const { error } = await supabase.from("design_celebrities").insert(unique.map((r) => ({ ...r, product_id: productId, created_by: userEmail || null })));
  if (error) throw new Error(`Celebrity names: ${error.message}`);
}
