// ============================================================
// Custom pieces: what must be written down before a Custom line is added
// (client decision, 9 Dec 2026).
//
// Any Custom line, client or stock order, must say:
//   - what is customised (custom_details, short text for production),
//   - the customisation price (customisation_price, 0 allowed; added to the
//     line price after the kids %, like a customisation row),
//   - the body measurements when the size is Custom.
//
// A line is Custom when ANY of these is true: Non-standard SKU, a design
// combination that is not listed, a colour the design does not have, a
// changed top or bottom (old products), a customisation row, Custom size, or
// measurements that differ from the size chart.
// ============================================================

export const CUSTOM_SIZE = "Custom";

/** Measurements that must be filled for a Custom size: the size-chart fields of each garment. */
export const CORE_MEASUREMENTS = ["Bust", "Waist", "Hip", "Length"];

const filled = (v) => v !== null && v !== undefined && String(v).trim() !== "";
const hasAdditionals = (adds) => (adds || []).some((a) => a && String(a.name || "").trim() !== "");

/**
 * Why a line is Custom, in words staff understand. Empty = not Custom.
 *
 * @param f {
 *   customPiece        Non-standard SKU
 *   design             line is a new-style design
 *   listed             design: the combination is listed
 *   designColourMissing design: a colour the design does not have
 *   garmentsChanged    old product: top or bottom differs from its default
 *   additionals        customisation rows
 *   size               chosen size
 *   measurementsCustom measurements differ from the size chart
 * }
 */
export function customReasons(f = {}) {
  const out = [];
  if (f.customPiece) out.push("Non-standard SKU");
  if (f.design && f.listed === false) out.push("Combination not listed for this design");
  if (f.design && f.designColourMissing) out.push("Colour not in this design");
  if (!f.design && f.garmentsChanged) out.push("Top or bottom changed");
  if (hasAdditionals(f.additionals)) out.push("Customisation added");
  if (f.size === CUSTOM_SIZE) out.push("Custom size");
  if (f.measurementsCustom) out.push("Measurements differ from the size chart");
  return out;
}

/**
 * The same reasons for a line already in the cart, from its saved fields.
 * Old lines do not keep "garments changed" apart from a customisation, so a
 * Custom old line without customisation rows is read as garments changed.
 */
export function lineCustomReasons(item = {}) {
  const design = item.is_design === true;
  const adds = hasAdditionals(item.additionals);
  return customReasons({
    customPiece: item.is_custom_piece === true,
    design,
    listed: design ? item.listed_combination !== false : undefined,
    designColourMissing: design && item.design_colour_listed === false,
    garmentsChanged: !design && item.payment_order_type === "Custom" && !adds,
    additionals: item.additionals,
    size: item.size,
    measurementsCustom: item.order_type === "Custom" && item.payment_order_type !== "Custom" && item.size !== CUSTOM_SIZE,
  });
}

/**
 * Measurement fields still empty for a Custom size, per garment.
 *
 * @param measurements { [categoryKey]: { field: value } }
 * @param categoryKeys garment categories of the line (Height is not checked)
 * @param fieldsByCategory { [categoryKey]: [field names] }
 * @returns {string[]} e.g. ["Bust", "Waist"] (no duplicates)
 */
export function missingMeasurements(measurements, categoryKeys, fieldsByCategory) {
  const missing = [];
  (categoryKeys || []).filter((k) => k && k !== "Height").forEach((k) => {
    const wanted = (fieldsByCategory?.[k] || []).filter((f) => CORE_MEASUREMENTS.includes(f));
    wanted.forEach((f) => { if (!filled(measurements?.[k]?.[f]) && !missing.includes(f)) missing.push(f); });
  });
  return missing;
}

/**
 * What is still missing on a Custom line, or [] when it can be added.
 *
 * @param line { custom_details, customisation_price, size, measurements }
 * @param opts { categoryKeys, fieldsByCategory } for the Custom size check
 */
export function customDetailsProblems(line = {}, { categoryKeys = [], fieldsByCategory = {} } = {}) {
  const problems = [];
  if (String(line.custom_details || "").trim().length < 3) problems.push("what is customised");
  const price = line.customisation_price;
  if (!filled(price) || !Number.isFinite(Number(price)) || Number(price) < 0) problems.push("the customisation price (0 if free)");
  if (line.size === CUSTOM_SIZE) {
    const miss = missingMeasurements(line.measurements, categoryKeys, fieldsByCategory);
    if (miss.length) problems.push(`measurements: ${miss.join(", ")}`);
  }
  return problems;
}

/** Customisation price as a number (blank = 0). */
export const customisationAmount = (v) => (filled(v) && Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0);
