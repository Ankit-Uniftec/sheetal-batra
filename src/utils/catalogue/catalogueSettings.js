import { supabase } from "../../lib/supabaseClient";
import { DEFAULT_ADVANCE } from "./designPrice";

// ============================================================
// Catalogue settings (Release 40): the default minimum advance percentages.
// One row in catalogue_settings (r40_01). Each design may override them
// (products.advance_standard_pct / advance_custom_pct).
// ============================================================

const FALLBACK = { advance_standard_pct: DEFAULT_ADVANCE.standard, advance_custom_pct: DEFAULT_ADVANCE.custom };

/**
 * The settings row, or the 25 / 50 defaults when it cannot be read (table not
 * created yet, or offline). Never throws.
 */
export async function loadCatalogueSettings() {
  try {
    const { data, error } = await supabase.from("catalogue_settings")
      .select("advance_standard_pct, advance_custom_pct, updated_by, updated_at").eq("id", 1).maybeSingle();
    if (error || !data) return { ...FALLBACK, fallback: true };
    return {
      advance_standard_pct: Number(data.advance_standard_pct),
      advance_custom_pct: Number(data.advance_custom_pct),
      updated_by: data.updated_by || null,
      updated_at: data.updated_at || null,
    };
  } catch {
    return { ...FALLBACK, fallback: true };
  }
}

/** Save new default percentages (admin, GM, COO, CEO; enforced by RLS). */
export async function saveCatalogueSettings({ standard, custom }, userEmail) {
  const s = Number(standard);
  const c = Number(custom);
  const ok = (v) => Number.isFinite(v) && v >= 0 && v <= 100;
  if (!ok(s) || !ok(c)) return { ok: false, error: "Each percentage must be a number from 0 to 100." };
  const { error } = await supabase.from("catalogue_settings")
    .update({ advance_standard_pct: s, advance_custom_pct: c, updated_by: userEmail || null, updated_at: new Date().toISOString() })
    .eq("id", 1);
  return error ? { ok: false, error: error.message } : { ok: true };
}
