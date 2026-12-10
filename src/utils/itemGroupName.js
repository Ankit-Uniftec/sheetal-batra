/**
 * Release 40 (catalogue plan §8): the name a dashboard groups an order line
 * under. A new-style design line is one entry per design ("Raha"), whatever
 * colour, fabric or dupatta was chosen ("Raha - Emerald Green, Velvet, ...").
 * Old products keep their own name, so their totals do not move.
 */
export function itemGroupName(item, fallback = "Unknown") {
  if (!item) return fallback;
  if (item.is_design === true && String(item.design_name || "").trim()) return String(item.design_name).trim();
  return item.product_name || fallback;
}
