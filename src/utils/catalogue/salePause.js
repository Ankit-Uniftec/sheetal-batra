import { supabase } from "../../lib/supabaseClient";
import { choiceOfLine, designColour } from "./designOrderLine";
import { hasDupatta } from "./designPrice";

// ============================================================
// Switched off for now, and archived (Stock Room, r48_01).
//
// products.sale_paused           the product is not on the order forms
// design_variations.sale_paused  one combination (or one colour of it) is not
// products.is_archived           the product is put away
//
// Off is not "not listed": a mix the design never had can still be ordered as
// Custom, a switched-off one cannot be ordered at all until it is on again.
// Its stock stays in the Stock Room. Before r48_01 is run nothing is off.
// ============================================================

const norm = (v) => String(v ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const PARTS = ["fabric", "top", "bottom", "dupatta", "extra"];
const part = (k, v) => (k === "dupatta" && !hasDupatta(v) ? "" : norm(v));
const noColumn = (e) => !!e && (e.code === "42703" || e.code === "PGRST204" || /sale_paused/.test(e.message || ""));

/** Ids of the products switched off. Never throws. */
export async function pausedProductIds() {
  try {
    const { data, error } = await supabase.from("products").select("id").eq("sale_paused", true).limit(1000);
    if (error && !noColumn(error)) console.warn("Switched-off products not read:", error.message);
    return new Set((data || []).map((r) => String(r.id)));
  } catch (e) {
    return new Set();
  }
}

/**
 * Designs for an order form: switched-off combinations, and colours with every
 * combination off, leave the lists. They are kept in `paused` / `pausedColours`
 * so that typing one in is refused instead of taken as Custom.
 */
export function withoutPaused(designs) {
  const out = {};
  Object.entries(designs || {}).forEach(([id, d]) => {
    const all = d.variations || [];
    const paused = all.filter((v) => v.sale_paused === true);
    if (!paused.length) { out[id] = d; return; }
    const colourOff = (c) => { const own = all.filter((v) => v.colour_id === c.id); return own.length > 0 && own.every((v) => v.sale_paused === true); };
    out[id] = {
      ...d, variations: all.filter((v) => v.sale_paused !== true), paused,
      colours: (d.colours || []).filter((c) => !colourOff(c)), pausedColours: (d.colours || []).filter(colourOff),
    };
  });
  return out;
}

/** True when this choice is a switched-off combination (in every colour, or in the chosen one). */
export function isPausedChoice(design, choice) {
  if (!design?.paused?.length || !choice) return false;
  const colourId = (designColour(design, choice.colour) || (design.pausedColours || []).find((c) => norm(c.colour) === norm(choice.colour)))?.id;
  return design.paused.some((v) => (!v.colour_id || v.colour_id === colourId) && PARTS.every((k) => part(k, v[k]) === part(k, choice[k])));
}

export const PAUSED_MESSAGE = {
  title: "Not Available Now",
  message: "This combination is switched off in the Stock Room, so it can't be ordered. Choose another top, bottom, dupatta or colour.",
};

/**
 * The lines that can no longer be ordered: their product was archived, taken
 * off sale or switched off, or the combination was. Read fresh just before an
 * order is placed, because an order can wait in the form for days.
 * @returns {Promise<string[]>} product names
 */
export async function linesOffSale(items) {
  const lines = (items || []).filter((l) => l && (l.design_id || l.product_id));
  const ids = [...new Set(lines.map((l) => String(l.design_id || l.product_id)))];
  if (!ids.length) return [];
  const designIds = [...new Set(lines.filter((l) => l.is_design === true).map((l) => String(l.design_id || l.product_id)))];
  const [products, paused, colours] = await Promise.all([
    supabase.from("products").select("*").in("id", ids),
    designIds.length ? supabase.from("design_variations").select("*").in("product_id", designIds).eq("sale_paused", true) : { data: [] },
    designIds.length ? supabase.from("design_colours").select("id, product_id, colour, active").in("product_id", designIds) : { data: [] },
  ]);
  if (products.error) throw new Error(`Could not check the products: ${products.error.message}`);
  if (paused.error && !noColumn(paused.error)) throw new Error(`Could not check the products: ${paused.error.message}`);
  const draftsAllowed = process.env.REACT_APP_CATALOGUE_DRAFT_DESIGNS === "on";
  const byId = new Map((products.data || []).map((p) => [String(p.id), p]));
  const off = lines.filter((l) => {
    const id = String(l.design_id || l.product_id);
    const p = byId.get(id);
    if (p && (p.is_archived === true || p.sale_paused === true || (p.is_draft === true && !draftsAllowed))) return true;
    if (l.is_design !== true || l.custom_piece_id) return false;
    return isPausedChoice({
      paused: (paused.data || []).filter((v) => String(v.product_id) === id),
      colours: (colours.data || []).filter((c) => String(c.product_id) === id),
    }, choiceOfLine(l));
  });
  return [...new Set(off.map((l) => l.product_name || byId.get(String(l.design_id || l.product_id))?.name || "A product"))];
}

/** The sentence shown when an order is stopped by linesOffSale. */
export const offSaleMessage = (names) => `No longer on sale: ${names.join("; ")}. Please go back to the products page and remove or change ${names.length === 1 ? "it" : "them"}. This order was not saved.`;

// ─── Stock Room switches ─────────────────────────────────────

const setUp = (error) => new Error(noColumn(error)
  ? "Switching products on and off is not set up on this database yet: run r48_01 first."
  : error.message || "The change could not be saved.");
// A change refused by the access rules comes back empty, not as an error.
const changed = (data, error) => {
  if (error) throw setUp(error);
  if (!data?.length) throw new Error("Nothing was changed. Sign in with the inventory login and try again.");
};

export async function setProductPaused(id, paused) {
  const { data, error } = await supabase.from("products").update({ sale_paused: paused }).eq("id", id).select("id");
  changed(data, error);
}

/**
 * Which design_variations rows change when a combination and/or a colour is
 * switched. A combination is listed once without a colour (the order form's
 * list) and once per colour (its stock): the colourless row is off only when
 * every colour of it is.
 * @param pick { combo?: {fabric, top, bottom, dupatta, extra}, colourId? }
 * @returns {{ on: string[], off: string[] }} row ids
 */
export function rowsToSwitch(rows, { combo, colourId }, paused) {
  const keyOf = (v) => PARTS.map((k) => part(k, v[k])).join("|");
  const want = combo ? keyOf(combo) : null;
  const after = new Map(rows.map((v) => [v.id, v.sale_paused === true]));
  const touched = new Set();
  rows.forEach((v) => {
    if (want !== null && keyOf(v) !== want) return;
    if (colourId && v.colour_id !== colourId) return;
    after.set(v.id, paused);
    touched.add(keyOf(v));
  });
  rows.filter((v) => !v.colour_id && touched.has(keyOf(v))).forEach((v) => {
    const own = rows.filter((x) => x.colour_id && x.active !== false && keyOf(x) === keyOf(v));
    if (own.length) after.set(v.id, own.every((x) => after.get(x.id)));
  });
  const moved = rows.filter((v) => (v.sale_paused === true) !== after.get(v.id));
  return { on: moved.filter((v) => !after.get(v.id)).map((v) => v.id), off: moved.filter((v) => after.get(v.id)).map((v) => v.id) };
}

export async function setCombinationPaused(designId, pick, paused) {
  const { data: rows, error } = await supabase.from("design_variations").select("*").eq("product_id", designId);
  if (error) throw setUp(error);
  const { on, off } = rowsToSwitch(rows || [], pick, paused);
  for (const [ids, value] of [[off, true], [on, false]]) {
    if (!ids.length) continue;
    const { data, error: e } = await supabase.from("design_variations").update({ sale_paused: value }).in("id", ids).select("id");
    changed(data, e);
  }
}

export async function setProductArchived(id, archived) {
  const { data, error } = await supabase.from("products")
    .update({ is_archived: archived, archived_at: archived ? new Date().toISOString() : null }).eq("id", id).select("id");
  changed(data, error);
}
