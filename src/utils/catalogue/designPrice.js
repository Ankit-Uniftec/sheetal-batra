// ============================================================
// Catalogue upgrade (Release 40): name, price and advance of one choice.
//
// One copy of each rule, used by the product form, the order form and the
// stock screens. The database has the same price and advance calculation
// (catalogue_price_from / catalogue_advance_pct in r40_01); both are checked
// against priceExamples.json.
//
// A "choice" is { colour, fabric, top, bottom, dupatta, extra, size }.
// ============================================================

export const CHOICE_KEYS = ["colour", "fabric", "top", "bottom", "dupatta", "extra", "size"];

/** Values that mean "no dupatta" (stored as the managed value "Without Dupatta"). */
const NO_DUPATTA = new Set(["", "without dupatta", "no dupatta", "none", "na", "n/a"]);

const norm = (v) => String(v ?? "").trim().replace(/\s+/g, " ");
const key = (v) => norm(v).toLowerCase();

export const hasDupatta = (dupatta) => !NO_DUPATTA.has(key(dupatta));

/**
 * The product name, built from the choice (confirmed 4 Dec 2026):
 *   {Design} - {Colour} {Fabric or work} {Top} with {Bottom} and {Dupatta}
 *   "Raha - Antique Mustard Velvet Long Kurta with Palazzo and Light Dupatta"
 * Parts that are empty are left out; no dupatta drops "and …".
 */
export function buildDesignName(designName, choice = {}) {
  const design = norm(designName);
  const head = [choice.colour, choice.fabric, choice.top].map(norm).filter(Boolean).join(" ");
  const bottom = norm(choice.bottom);
  const dupatta = hasDupatta(choice.dupatta) ? norm(choice.dupatta) : "";
  let body = head;
  if (bottom) body = body ? `${body} with ${bottom}` : bottom;
  if (dupatta) body = body ? `${body} and ${dupatta}` : dupatta;
  return body ? `${design} - ${body}` : design;
}

/** Whether a rule's values all equal the choice (case and spaces ignored). */
export function ruleMatches(match, choice = {}) {
  return Object.entries(match || {}).every(([k, v]) => key(choice[k]) === key(v));
}

const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v));

/**
 * Price of one choice.
 *   1. Starting price (base) plus every matching "add" rule.
 *   2. A matching "fixed" rule replaces all of that; the one with the most
 *      values wins. Two equally specific fixed rules with different amounts
 *      both matching = clash (refused when saving; see findClashes).
 * The no-discount amount (discount_exempt) follows the same rules: an add rule
 * adds its amount, a fixed rule replaces it (null keeps the design's).
 *
 * @returns {{ price:number, discountExempt:number, fixedRule:string|null, addRules:string[], clash:boolean, parts:Array<{label:string, amount:number}> }}
 */
export function priceOf({ basePrice, baseExempt = 0, rules = [] }, choice = {}) {
  let price = Number(basePrice) || 0;
  let exempt = Number(baseExempt) || 0;
  const addRules = [];
  const parts = [{ label: "Starting price", amount: price }];
  let fixed = null;
  let fixedN = -1;
  let clash = false;
  for (const r of rules || []) {
    if (r.active === false || !ruleMatches(r.match, choice)) continue;
    if (r.kind === "add") {
      const amt = Number(r.amount) || 0;
      price += amt;
      exempt += Number(r.discount_exempt_amount) || 0;
      addRules.push(r.id);
      parts.push({ label: describeMatch(r.match), amount: amt });
    } else if (r.kind === "fixed") {
      const n = Object.keys(r.match || {}).length;
      if (n > fixedN) { fixed = r; fixedN = n; clash = false; }
      else if (n === fixedN && Number(r.amount) !== Number(fixed.amount)) clash = true;
    }
  }
  if (fixed) {
    const fe = num(fixed.discount_exempt_amount);
    return {
      price: Number(fixed.amount) || 0,
      discountExempt: fe === null ? (Number(baseExempt) || 0) : fe,
      fixedRule: fixed.id, addRules: [], clash,
      parts: [{ label: `Fixed price: ${describeMatch(fixed.match)}`, amount: Number(fixed.amount) || 0 }],
    };
  }
  return { price, discountExempt: exempt, fixedRule: null, addRules, clash: false, parts };
}

/** "Light Dupatta", "Antique Mustard + Heavy Dupatta", "Any". */
export function describeMatch(match) {
  const vals = CHOICE_KEYS.filter((k) => match && norm(match[k])).map((k) => (k === "size" ? `Size ${norm(match[k])}` : norm(match[k])));
  return vals.length ? vals.join(" + ") : "Any";
}

/**
 * Fixed rules that clash: equally specific, different amounts, and some
 * combination matches both. Checked when saving a design's rules.
 *
 * @param rules  the design's rules
 * @param combos every combination the design sells (choices)
 * @returns {Array<{ a:string, b:string, choice:Object }>} one entry per clashing pair
 */
export function findClashes(rules, combos) {
  const fixed = (rules || []).filter((r) => r.kind === "fixed" && r.active !== false);
  const out = [];
  for (let i = 0; i < fixed.length; i++) {
    for (let j = i + 1; j < fixed.length; j++) {
      const a = fixed[i]; const b = fixed[j];
      if (Object.keys(a.match || {}).length !== Object.keys(b.match || {}).length) continue;
      if (Number(a.amount) === Number(b.amount)) continue;
      const hit = (combos || []).find((c) => ruleMatches(a.match, c) && ruleMatches(b.match, c));
      if (hit) out.push({ a: a.id, b: b.id, choice: hit });
    }
  }
  return out;
}

// ─── advance ─────────────────────────────────────────────────

/** Defaults when catalogue_settings cannot be read (decision of 8 Dec 2026). */
export const DEFAULT_ADVANCE = { standard: 25, custom: 50 };

/**
 * Whether a choice is one of the design's listed combinations. Colour is
 * ignored (a colour change never makes an order Custom), and so is size.
 */
export function isListedCombination(variations, choice = {}) {
  const want = ["fabric", "top", "bottom", "dupatta", "extra"].map((k) => key(k === "dupatta" && !hasDupatta(choice[k]) ? "" : choice[k]));
  return (variations || []).some((v) => v.active !== false
    && ["fabric", "top", "bottom", "dupatta", "extra"].every((k, i) => key(k === "dupatta" && !hasDupatta(v[k]) ? "" : v[k]) === want[i]));
}

/**
 * Minimum advance % for one line: listed combination = standard, anything
 * else = custom. The design's own numbers win over the setting.
 *
 * @param design   { advance_standard_pct, advance_custom_pct } (null = use setting)
 * @param settings { advance_standard_pct, advance_custom_pct } from catalogue_settings
 */
export function advancePctFor(design, settings, listed) {
  const pick = (own, set, dflt) => {
    const o = num(own); if (o !== null && Number.isFinite(o)) return o;
    const s = num(set); if (s !== null && Number.isFinite(s)) return s;
    return dflt;
  };
  return listed
    ? pick(design?.advance_standard_pct, settings?.advance_standard_pct, DEFAULT_ADVANCE.standard)
    : pick(design?.advance_custom_pct, settings?.advance_custom_pct, DEFAULT_ADVANCE.custom);
}

/**
 * The order's minimum advance %: the highest of its lines, as today (any
 * Custom line makes the whole order 50%). Lines without a % count as standard.
 */
export function orderAdvancePct(linePcts, settings) {
  const vals = (linePcts || []).map(num).filter((v) => v !== null && Number.isFinite(v));
  if (vals.length) return Math.max(...vals);
  return advancePctFor(null, settings, true);
}

/**
 * The minimum advance % of an order (payment page). A new-style design line
 * carries its own % (advance_pct); any other line uses the setting: Custom
 * lines the custom %, the rest the standard %. The order takes the highest.
 *
 * @param items            order items
 * @param orderPaymentType order.payment_order_type (used for lines that do not carry one)
 * @param settings         catalogue_settings row, or null (25 / 50)
 */
export function minAdvancePctForOrder(items, orderPaymentType, settings) {
  const list = items || [];
  if (!list.length) return advancePctFor(null, settings, orderPaymentType !== "Custom");
  const pcts = list.map((it) => (it?.is_design === true && num(it.advance_pct) !== null
    ? Number(it.advance_pct)
    : advancePctFor(null, settings, (it?.payment_order_type || orderPaymentType) !== "Custom")));
  return orderAdvancePct(pcts, settings);
}
