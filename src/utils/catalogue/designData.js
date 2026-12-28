import { supabase } from "../../lib/supabaseClient";
import { fetchAllRows, fetchAllRowsFast } from "../fetchAllRows";
import { UNLIMITED_SENTINEL } from "../../screens/StockRoom/stockRoomModel";
import { colourRowsToAdd, comboKey, realOptions, rowsForSave } from "./designModel";
import { loadCustomPieces, isFreePiece } from "./customPieces";
import { withoutPaused } from "./salePause";
import { loadCelebrities, saveCelebrities } from "./celebrities";
import { saveCategoryNames } from "./productTagsData";

// ============================================================
// Catalogue upgrade (Release 40), step 3: reading and saving new-style designs.
//
// A design is a products row with is_design = true plus its colours,
// variations and price rules (r40_01). It is saved as a DRAFT (is_draft =
// true), which the order form never shows, until new-style designs go on sale
// (steps 4 and 5). Old products are never read or written here.
// ============================================================

const must = async (what, promise) => {
  const { data, error } = await promise;
  if (error) throw new Error(`Could not load ${what}: ${error.message}`);
  return data || [];
};
const isUnique = (e) => e?.code === "23505";

// Why the last read of the designs failed ("" when it worked). The order form shows
// it: before 16 Dec 2026 a failed read was only written to the console, and every
// design then quietly looked like an old product (no Dupatta field).
let lastLoadProblem = "";
export const designLoadProblem = () => lastLoadProblem;
const isMissingTable = (e) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message || ""));

/** Whether r40_01 has been run on this database. */
export async function catalogueTablesReady() {
  const { error } = await supabase.from("design_variations").select("id").limit(1);
  return !isMissingTable(error);
}

/** Every new-style design, newest first, with its colour count. */
export async function listDesigns() {
  const products = await must("designs", fetchAllRows("products", (q) => q
    .select("id, sku_id, name, store_category, base_price, image_url, is_draft, is_archived, created_at")
    .eq("is_design", true).order("created_at", { ascending: false })));
  if (!products.length) return [];
  const colours = await must("colours", fetchAllRows("design_colours", (q) => q.select("product_id").eq("active", true).in("product_id", products.map((p) => p.id)).order("id")));
  const count = {};
  colours.forEach((c) => { count[c.product_id] = (count[c.product_id] || 0) + 1; });
  return products.map((p) => ({ ...p, colourCount: count[p.id] || 0 }));
}

/** One design with everything the editor needs. */
export async function loadDesign(productId) {
  const { data: product, error } = await supabase.from("products").select("*").eq("id", productId).single();
  if (error) throw new Error(`Could not open this design: ${error.message}`);
  const [colours, variations, rules, celebs] = await Promise.all([
    must("colours", supabase.from("design_colours").select("*").eq("product_id", productId)),
    must("combinations", supabase.from("design_variations").select("*").eq("product_id", productId)),
    must("price rules", supabase.from("design_price_rules").select("*").eq("product_id", productId)),
    loadCelebrities([productId]),
  ]);
  return { product, colours, variations, rules, celebs: celebs[productId] || [] };
}

/** Pick-lists: managed values first, then values already used by old products. */
export async function loadDesignOptions() {
  const [values, extras, prods, colors, designNames] = await Promise.all([
    must("option lists", supabase.from("option_values").select("kind, value, sort_order").eq("active", true).order("sort_order").order("value")),
    must("extras", supabase.from("extras").select("name").order("sort_order")),
    must("product options", fetchAllRows("products", (q) => q.select("top_options, bottom_options").order("id"))),
    must("colours", supabase.from("colors").select("name, hex").order("name")),
    must("design names", fetchAllRows("products", (q) => q.select("id, name, store_category").eq("is_design", true).order("id"))),
  ]);
  const lists = { fabric: [], top: [], bottom: [], dupatta: [], extra: [] };
  const add = (k, v) => { const n = String(v || "").trim(); if (n && !lists[k].some((x) => x.toLowerCase() === n.toLowerCase())) lists[k].push(n); };
  values.forEach((v) => add(v.kind, v.value));
  extras.forEach((e) => add("extra", e.name));
  prods.forEach((p) => {
    (p.top_options || []).forEach((v) => add("top", v));
    (p.bottom_options || []).forEach((v) => add("bottom", v));
  });
  lists.top.sort((a, b) => a.localeCompare(b));
  lists.bottom.sort((a, b) => a.localeCompare(b));
  return { lists, colors: colors.filter((c) => c.name), designNames };
}

async function nextSku() {
  const rows = await must("SKUs", fetchAllRows("products", (q) => q.select("sku_id").like("sku_id", "SKU-%").order("id")));
  let max = 0;
  rows.forEach((r) => { const m = String(r.sku_id || "").match(/^SKU-(\d+)$/); if (m) max = Math.max(max, parseInt(m[1], 10)); });
  return `SKU-${String(max + 1).padStart(4, "0")}`;
}

/** New option values typed in the editor become managed values (ignored if already there). */
async function rememberOptionValues(draft, userEmail) {
  const rows = [];
  // What an accessory is ("Lehenga Lifter") is not a top to offer on other designs.
  ["fabric", ...(draft.accessoryType ? [] : ["top"]), "bottom", "extra"].forEach((kind) => realOptions(kind, [...(draft.options?.[kind] || []), ...(kind === "extra" ? draft.addOns || [] : [])]).forEach((value) => {
    if (String(value || "").trim()) rows.push({ kind, value: String(value).trim(), created_by: userEmail || null });
  }));
  for (const row of rows) {
    const { error } = await supabase.from("option_values").insert(row);
    if (error && !isUnique(error)) throw new Error(`Could not save the option "${row.value}": ${error.message}`);
  }
}

/**
 * Save a draft design. New: a products row (draft, SKU assigned) and its
 * colours, combinations and rules. Edit: the same rows updated; removed
 * colours and combinations are switched off (kept for any order or stock that
 * points at them), removed price rules are deleted (the change log keeps them).
 *
 * Not one transaction (Supabase from the browser): the design stays a draft,
 * so a half-saved design is never offered for sale, and saving again completes it.
 *
 * @returns {Promise<{ id: string, sku: string }>}
 */
export async function saveDesign(draft, userEmail) {
  const { product, colours, variations, rules } = rowsForSave(draft);
  await rememberOptionValues(draft, userEmail);
  if (draft.genders) await saveCategoryNames(draft.categories);

  // 1. the design row
  let productId = draft.id;
  let sku = draft.sku;
  if (!productId) {
    let inserted = null;
    for (let attempt = 0; attempt < 2 && !inserted; attempt += 1) {
      sku = await nextSku();
      const { data, error } = await supabase.from("products").insert({
        ...product, sku_id: sku, is_draft: true, sync_enabled: false, is_custom_piece: false, inventory: UNLIMITED_SENTINEL,
      }).select("id, sku_id").single();
      if (!error) { inserted = data; break; }
      if (!isUnique(error) || attempt === 1) throw new Error(error.message || "The design could not be saved.");
    }
    productId = inserted.id;
    sku = inserted.sku_id;
  } else {
    const { error } = await supabase.from("products").update(product).eq("id", productId);
    if (error) throw new Error(`The design could not be saved: ${error.message}`);
  }

  // 2. colours
  const { data: oldColours, error: cErr } = await supabase.from("design_colours").select("id, colour, active").eq("product_id", productId);
  if (cErr) throw new Error(cErr.message);
  const keepColour = new Set();
  // Removed earlier and chosen again: the same row is switched back on (a name can be there once).
  const backOn = new Set();
  const sameName = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
  for (const c of colours) {
    const { id: draftId, ...fields } = c;
    const earlier = draftId ? null : (oldColours || []).find((o) => o.active === false && sameName(o.colour, c.colour));
    if (earlier) backOn.add(earlier.id);
    const id = draftId || earlier?.id;
    if (id) {
      keepColour.add(id);
      const { error } = await supabase.from("design_colours").update(fields).eq("id", id);
      if (error) throw new Error(`Colour "${c.colour}": ${error.message}`);
    } else {
      const { data, error } = await supabase.from("design_colours").insert({ ...fields, product_id: productId, created_by: userEmail || null }).select("id").single();
      if (error) throw new Error(`Colour "${c.colour}": ${isUnique(error) ? "listed twice" : error.message}`);
      keepColour.add(data.id);
    }
  }
  const dropColours = (oldColours || []).map((c) => c.id).filter((id) => !keepColour.has(id));
  if (dropColours.length) {
    const { error } = await supabase.from("design_colours").update({ active: false }).in("id", dropColours);
    if (error) throw new Error(error.message);
  }

  // 3. combinations (one row per combination for all colours, and one per colour for its stock)
  const fresh = [];
  const { data: oldVars, error: vErr } = await supabase.from("design_variations").select("id, fabric, top, bottom, dupatta, extra, active").eq("product_id", productId).is("colour_id", null);
  if (vErr) throw new Error(vErr.message);
  const byKey = new Map((oldVars || []).map((v) => [comboKey(v), v]));
  const seen = new Set();
  for (const v of variations) {
    const { key, ...fields } = v;
    seen.add(key);
    const old = byKey.get(key);
    if (old) {
      if (old.active !== fields.active) {
        const { error } = await supabase.from("design_variations").update({ active: fields.active }).eq("id", old.id);
        if (error) throw new Error(error.message);
      }
    } else {
      fresh.push({ ...fields, colour_id: null });
    }
  }
  const dropVars = (oldVars || []).filter((v) => !seen.has(comboKey(v)) && v.active).map((v) => v.id);
  if (dropVars.length) {
    const { error } = await supabase.from("design_variations").update({ active: false }).in("id", dropVars);
    if (error) throw new Error(error.message);
  }
  // 3b. a design moved from the old catalogue (r41) also lists each combination
  // per colour (stock, SKU, Shopify link): those follow the combination's on/off.
  const { data: colourVars, error: cvErr } = await supabase.from("design_variations").select("id, colour_id, fabric, top, bottom, dupatta, extra, active").eq("product_id", productId).not("colour_id", "is", null);
  if (cvErr) throw new Error(cvErr.message);
  const activeByKey = new Map(variations.map((v) => [v.key, v.active !== false]));
  // Only a combination switched on now turns its colours on: one colour switched off on its own stays off.
  const soldBefore = new Set([...(oldVars || []), ...(colourVars || [])].filter((v) => v.active !== false).map((v) => comboKey(v)));
  const turnOn = []; const turnOff = [];
  (colourVars || []).forEach((v) => {
    const want = activeByKey.get(comboKey(v)) === true && keepColour.has(v.colour_id);
    if (want && v.active === false && (backOn.has(v.colour_id) || !soldBefore.has(comboKey(v)))) turnOn.push(v.id);
    if (!want && v.active !== false) turnOff.push(v.id);
  });
  for (const [ids, active] of [[turnOn, true], [turnOff, false]]) {
    if (!ids.length) continue;
    const { error } = await supabase.from("design_variations").update({ active }).in("id", ids);
    if (error) throw new Error(error.message);
  }
  fresh.push(...colourRowsToAdd(variations, [...keepColour], [...(oldVars || []), ...(colourVars || [])]));
  for (let i = 0; i < fresh.length; i += 400) {
    const { error } = await supabase.from("design_variations").insert(fresh.slice(i, i + 400).map((v) => ({ ...v, product_id: productId, created_by: userEmail || null })));
    if (error) throw new Error(`The new combinations could not be saved: ${error.message}`);
  }

  // 4. price rules
  const { data: oldRules, error: rErr } = await supabase.from("design_price_rules").select("id").eq("product_id", productId);
  if (rErr) throw new Error(rErr.message);
  const keepRule = new Set();
  for (const r of rules) {
    const { id, ...fields } = r;
    if (id) {
      keepRule.add(id);
      const { error } = await supabase.from("design_price_rules").update(fields).eq("id", id);
      if (error) throw new Error(`Price rule: ${error.message}`);
    } else {
      const { error } = await supabase.from("design_price_rules").insert({ ...fields, product_id: productId, created_by: userEmail || null });
      if (error) throw new Error(`Price rule: ${error.message}`);
    }
  }
  const dropRules = (oldRules || []).map((r) => r.id).filter((id) => !keepRule.has(id));
  if (dropRules.length) {
    const { error } = await supabase.from("design_price_rules").delete().in("id", dropRules);
    if (error) throw new Error(error.message);
  }

  // 5. "Worn by" names (r49_01); left alone when the form did not load them
  if (Array.isArray(draft.celebs)) await saveCelebrities(productId, draft.celebs, userEmail);

  return { id: productId, sku };
}

/** Price changes of a design, newest first (from the change log). */
export async function loadPriceHistory(productId) {
  return must("price history", supabase.from("design_price_rule_log")
    .select("id, action, old_row, new_row, changed_by, changed_at").eq("product_id", productId).order("changed_at", { ascending: false }).limit(50));
}

// ─── order form (step 4) ─────────────────────────────────────

/**
 * Local testing only: REACT_APP_CATALOGUE_DRAFT_DESIGNS=on also offers draft
 * designs in the order form. Never set in the live build, where only designs
 * that are not drafts are sold (steps 4 and 5 must both be live first).
 */
export const showDraftDesigns = () => process.env.REACT_APP_CATALOGUE_DRAFT_DESIGNS === "on";

/**
 * Designs the order form can sell, keyed by product id:
 *   { [id]: { product, colours, variations, rules, stock } }
 * Only active colours, combinations and rules. stock = the design's
 * product_variants rows tied to a combination (ready pieces).
 * Returns {} (never throws) when the catalogue tables are not there, so the
 * old order form keeps working on a database without r40_01.
 */
export async function loadSellableDesigns() {
  if (process.env.REACT_APP_CATALOGUE_SAMPLE_DESIGN === "on") return sampleDesigns();
  try {
    let q = supabase.from("products").select("*").eq("is_design", true).not("is_archived", "is", true);
    if (!showDraftDesigns()) q = q.not("is_draft", "is", true);
    const { data: products, error } = await q;
    if (error) {
      if (!isMissingTable(error) && !/is_design/.test(error.message || "")) { console.warn("Designs not loaded:", error.message); lastLoadProblem = error.message || "unknown error"; }
      return {};
    }
    const out = withoutPaused(await assembleDesigns((products || []).filter((p) => p.sale_paused !== true)));
    lastLoadProblem = "";
    return out;
  } catch (e) {
    console.warn("Designs not loaded:", e.message);
    lastLoadProblem = e.message || "unknown error";
    return {};
  }
}

/**
 * One design, read on its own straight away (a few rows) while the full list is
 * still loading: the order form needs it the moment the design is picked.
 * Same shape as one entry of loadSellableDesigns(); {} when it can't be read.
 */
export async function loadOneSellableDesign(id) {
  if (!id) return {};
  return withoutPaused(await loadDesignsByIds([id]));
}

/**
 * Designs by product id, drafts and archived included (an order already
 * placed must still open its design). Same shape as loadSellableDesigns().
 */
export async function loadDesignsByIds(ids) {
  const want = [...new Set((ids || []).filter(Boolean).map(String))];
  if (!want.length) return {};
  if (process.env.REACT_APP_CATALOGUE_SAMPLE_DESIGN === "on") {
    const sample = sampleDesigns();
    return Object.fromEntries(Object.entries(sample).filter(([id]) => want.includes(id)));
  }
  try {
    const { data: products, error } = await supabase.from("products").select("*").in("id", want).eq("is_design", true);
    if (error) { console.warn("Designs not loaded:", error.message); return {}; }
    return await assembleDesigns(products || []);
  } catch (e) {
    console.warn("Designs not loaded:", e.message);
    return {};
  }
}

async function assembleDesigns(products) {
  if (!products?.length) return {};
  const ids = products.map((p) => p.id);
  // Paged (fetchAllRows): every design together has more than 1000 combinations and size rows, and an
  // unpaged read stops at 1000 (before 11 Dec 2026 half the designs lost their combinations and ready stock here).
  const [colours, variations, rules, stock, celebs] = await Promise.all([
    // Several pages at once, by id (16 Dec 2026: every design has every colour, ~26,000 rows;
    // one page after another took minutes). Colours are put in their order below.
    must("colours", fetchAllRowsFast("design_colours", (q) => q.select("*").in("product_id", ids).eq("active", true).order("id"))),
    must("combinations", fetchAllRowsFast("design_variations", (q) => q.select("*").in("product_id", ids).eq("active", true).order("id"))),
    must("price rules", fetchAllRowsFast("design_price_rules", (q) => q.select("*").in("product_id", ids).eq("active", true).order("id"))),
    must("stock", fetchAllRowsFast("product_variants", (q) => q.select("id, product_id, variation_id, size, inventory, price").in("product_id", ids).not("variation_id", "is", null).order("id"))),
    loadCelebrities(ids),
  ]);
  const out = {};
  products.forEach((p) => { out[p.id] = { product: p, colours: [], variations: [], rules: [], stock: [], celebs: celebs[p.id] || [] }; });
  const bySort = (a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  [...colours].sort(bySort).forEach((r) => out[r.product_id]?.colours.push(r));
  variations.forEach((r) => out[r.product_id]?.variations.push(r));
  rules.forEach((r) => out[r.product_id]?.rules.push(r));
  stock.forEach((r) => out[r.product_id]?.stock.push(r));
  return out;
}

/**
 * Ready pieces still in stock for the order's ready design lines, checked
 * again just before the order is placed (two people can sell the last piece).
 *
 * @param lines order items
 * @returns {Promise<Array<{ line, have:number, need:number }>>} lines short of stock
 */
export async function shortReadyLines(lines) {
  const ready = (lines || []).filter((l) => l?.is_design === true && l.fulfilment === "ready" && l.variation_id);
  if (!ready.length) return [];
  const { data, error } = await supabase.from("product_variants").select("variation_id, size, inventory").in("variation_id", [...new Set(ready.map((l) => l.variation_id))]);
  if (error) throw new Error(`Could not check stock: ${error.message}`);
  const have = {};
  (data || []).forEach((r) => { const k = `${r.variation_id}|${String(r.size).toLowerCase()}`; have[k] = (have[k] || 0) + Math.max(0, Number(r.inventory) || 0); });
  const need = {};
  ready.forEach((l) => { const k = `${l.variation_id}|${String(l.size).toLowerCase()}`; need[k] = (need[k] || 0) + (Number(l.quantity) || 1); });
  return ready.filter((l) => { const k = `${l.variation_id}|${String(l.size).toLowerCase()}`; return need[k] > (have[k] || 0); })
    .map((line) => { const k = `${line.variation_id}|${String(line.size).toLowerCase()}`; return { line, have: have[k] || 0, need: need[k] }; });
}

/**
 * Local testing only (REACT_APP_CATALOGUE_SAMPLE_DESIGN=on): one in-memory
 * design, Raha, with the real catalogue prices, for trying the order form on a
 * database that has no designs yet. Nothing is read or written. Never set in
 * the live build.
 */
function sampleDesigns() {
  const id = "sample-raha";
  const product = {
    id, sku_id: "SKU-SAMPLE", name: "Raha", is_design: true, is_draft: true, base_price: 37500, discount_exempt_amount: 0,
    store_category: "All Stores", available_size: ["XS", "S", "M", "L", "XL"], top_options: ["Long Kurta"], bottom_options: ["Palazzo"],
    default_top: "Long Kurta", default_bottom: "Palazzo", default_color: "Antique Mustard", has_dupatta: true,
    advance_standard_pct: null, advance_custom_pct: null, image_url: null, sync_enabled: false, is_custom_piece: false,
  };
  const colour = (cid, name, hex) => ({ id: cid, product_id: id, colour: name, top_color: { name, hex }, bottom_color: { name, hex }, dupatta_color: { name, hex }, active: true });
  const v = (vid, dupatta) => ({ id: vid, product_id: id, fabric: "Velvet", top: "Long Kurta", bottom: "Palazzo", dupatta, extra: "", active: true });
  return {
    [id]: {
      product,
      colours: [colour("sc1", "Antique Mustard", "#c9a227"), colour("sc2", "Emerald Green", "#1B4930")],
      variations: [v("sv1", "Without Dupatta"), v("sv2", "Light Dupatta"), v("sv3", "Heavy Dupatta")],
      rules: [
        { id: "sr1", product_id: id, kind: "add", match: { dupatta: "Light Dupatta" }, amount: 5500, discount_exempt_amount: null, active: true },
        { id: "sr2", product_id: id, kind: "add", match: { dupatta: "Heavy Dupatta" }, amount: 15500, discount_exempt_amount: 2000, active: true },
        { id: "sr3", product_id: id, kind: "fixed", match: { colour: "Antique Mustard", dupatta: "Heavy Dupatta" }, amount: 54000, discount_exempt_amount: null, active: true },
      ],
      stock: [{ id: "ss1", product_id: id, variation_id: "sv2", size: "M", inventory: 2 }],
    },
  };
}

/**
 * Release 40 (plan 14.4): what one design has in stock RIGHT NOW, read fresh
 * each time a design is picked in the order form, so stock recorded in the
 * Stock Room a minute ago shows up.
 * @returns {{ stock: Object[], pieces: Object[] }} standard rows with stock > 0, free custom pieces
 */
export async function loadDesignStockNow(productId) {
  if (!productId) return { stock: [], pieces: [] };
  if (process.env.REACT_APP_CATALOGUE_SAMPLE_DESIGN === "on" && String(productId).startsWith("sample-")) {
    const d = sampleDesigns()[productId];
    return { stock: (d?.stock || []).filter((r) => r.inventory > 0), pieces: samplePieces(productId) };
  }
  const [stock, pieces] = await Promise.all([
    supabase.from("product_variants").select("id, product_id, variation_id, size, inventory, price")
      .eq("product_id", productId).not("variation_id", "is", null).gt("inventory", 0).lt("inventory", UNLIMITED_SENTINEL),
    loadCustomPieces([productId]),
  ]);
  if (stock.error) console.warn("Design stock not loaded:", stock.error.message);
  return { stock: stock.data || [], pieces: (pieces.pieces || []).filter((p) => isFreePiece(p)) };
}

function samplePieces(productId) {
  return [{
    id: "sample-cp1", product_id: productId, code: "RAH-CP-M-001", colour: "Emerald Green", fabric: "Velvet", top: "Long Kurta",
    bottom: "Palazzo", dupatta: "Light Dupatta", extra: "", size: "M", customised: "Sleeves 2 inches longer, no lining",
    measurements: { Bust: 38, Waist: 31 }, photo_url: null, price: 48000, status: "available", location_id: null,
  }];
}

/**
 * Release 40: the custom piece a scanned label (RAH-CP-M-001) belongs to, or
 * null. Read only: holding it is a separate step.
 */
export async function findCustomPieceByCode(code) {
  const c = String(code || "").trim().toUpperCase();
  if (process.env.REACT_APP_CATALOGUE_SAMPLE_DESIGN === "on") {
    const hit = samplePieces("sample-raha").find((p) => p.code === c);
    if (hit) return hit;
  }
  const { data, error } = await supabase.from("design_custom_pieces").select("*").eq("code", c).maybeSingle();
  if (error) throw new Error(/does not exist|schema cache|42P01/i.test(error.message) ? "Custom pieces are not set up yet." : error.message);
  return data || null;
}

/** Put a design on sale (shown on the order form) or back to draft (11 Dec 2026). */
export async function setDesignOnSale(productId, onSale) {
  const { error } = await supabase.from("products").update({ is_draft: !onSale }).eq("id", productId);
  if (error) throw new Error(`Could not ${onSale ? "put the design on sale" : "set the design back to draft"}: ${error.message}`);
}

/** Designs with their colours, combinations and price rules, for the designs export (100 at a time). */
export async function loadDesignsForExport(ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 100) {
    const part = ids.slice(i, i + 100);
    const [products, colours, variations, rules] = await Promise.all([
      must("designs", supabase.from("products").select("*").in("id", part)),
      must("colours", fetchAllRows("design_colours", (q) => q.select("*").in("product_id", part).order("id"))),
      must("combinations", fetchAllRows("design_variations", (q) => q.select("*").in("product_id", part).order("id"))),
      must("price rules", fetchAllRows("design_price_rules", (q) => q.select("*").in("product_id", part).order("id"))),
    ]);
    const by = (list) => list.reduce((m, r) => { (m[r.product_id] || (m[r.product_id] = [])).push(r); return m; }, {});
    const c = by(colours); const v = by(variations); const r = by(rules);
    products.forEach((p) => out.push({ product: p, colours: c[p.id] || [], variations: v[p.id] || [], rules: r[p.id] || [] }));
  }
  return out;
}

/** Option values with their old spellings (aliases), for the designs import. */
export async function loadOptionValuesWithAliases() {
  const { data, error } = await supabase.from("option_values").select("kind, value, aliases, active");
  if (!error) return data || [];
  // before the aliases column existed
  return must("option lists", supabase.from("option_values").select("kind, value, active"));
}
