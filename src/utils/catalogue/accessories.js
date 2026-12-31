// ============================================================
// Accessories (client point 14, r62_01): potlis, dupattas, veils, shawls, belts.
//
// An accessory is a design (is_design) with products.accessory_type filled in.
// It has colours with their own stock and one price, and no top, bottom,
// dupatta or measurements: what it is ("Potli") is kept as its only garment,
// so barcodes, stock and order lines work as they do for every design.
//
// A few one-off pieces (shawls) keep their old kind of product and only carry
// the type, so the order forms list them as accessories too.
//
// Before r62_01 is run, no product has a type and nothing changes.
// ============================================================

export const FREE_SIZE = "Free Size";
export const ACCESSORY_TYPES = ["Potli", "Dupatta / Odhni", "Veil", "Shawl / Scarf", "Belt", "Other"];

const norm = (v) => String(v ?? "").trim().replace(/\s+/g, " ");
const low = (v) => norm(v).toLowerCase();

export const isAccessory = (product) => !!norm(product?.accessory_type);

/**
 * What the workshop calls the piece (barcode label): the type, in one word.
 * "Other" has no word of its own, so the accessory's name is used.
 */
export function pieceName(type, name = "") {
  if (type === "Dupatta / Odhni") return /\bodhni\b/i.test(name) ? "Odhni" : "Dupatta";
  if (type === "Shawl / Scarf") return /\bscarf\b/i.test(name) ? "Scarf" : "Shawl";
  return type && type !== "Other" ? type : norm(name);
}

/** The piece, unless the name already says it: "Separate Potli - Red", but "Tilla - Red Odhni". */
export const pieceInName = (name, piece) => (` ${low(name)} `.includes(` ${low(piece)} `) ? "" : piece);

/** The only size of an accessory, filled in by itself; "" when staff must choose. */
export const onlySize = (product) => {
  if (!isAccessory(product)) return "";
  // A one-off shawl is one garment: the size its stock is kept in, never a question.
  if (product.is_custom_piece === true) return product.available_size?.[0] || FREE_SIZE;
  return product.available_size?.length === 1 ? product.available_size[0] : "";
};

/** The styles of an accessory that comes in more than one ("Silk Tissue Scarf", "Silk Tissue Dupatta"), else []. */
export function accessoryStyles(design) {
  if (!isAccessory(design?.product)) return [];
  const out = [];
  (design.variations || []).filter((v) => v.active !== false).forEach((v) => {
    const label = [v.fabric, v.top].map(norm).filter(Boolean).join(" ");
    if (label && !out.some((s) => low(s.value) === low(label))) out.push({ value: label, label, fabric: v.fabric || "", top: v.top || "" });
  });
  return out.length > 1 ? out : [];
}
export const styleOf = (choice) => [choice?.fabric, choice?.top].map(norm).filter(Boolean).join(" ");

/** A new accessory, from designModel's blankDraft(). */
export const blankAccessory = (blank) => ({ ...blank, accessoryType: "", sizes: [FREE_SIZE], colours: [] });

/** The draft to save: a new accessory gets its piece; a saved one keeps it (its stock hangs on it). */
export const withPiece = (draft) => (draft.id ? draft
  : { ...draft, options: { ...draft.options, top: [pieceName(draft.accessoryType, draft.name)] } });

/** Problems in plain words (empty = fine to save). */
export function validateAccessory(draft, { existingNames = [], opening = {} } = {}) {
  const errors = [];
  const name = norm(draft.name);
  if (!name) errors.push("Give the accessory a name, e.g. Gul-E-Makhmal Potli.");
  if (existingNames.some((n) => low(n) === low(name))) errors.push(`"${name}" is already in the catalogue for this store listing.`);
  if (!draft.accessoryType) errors.push("Choose the type.");
  if (!(Number(draft.basePrice) > 0)) errors.push("Enter a price above 0.");
  if (Number(draft.noDiscount || 0) < 0 || Number(draft.noDiscount || 0) > Number(draft.basePrice || 0)) errors.push("The no-discount amount must be between 0 and the price.");
  if (!draft.colours.some((c) => norm(c.colour))) errors.push("Choose at least one colour.");
  if (!draft.sizes.length) errors.push("Choose at least one size.");
  if (Object.values(opening).some((v) => v !== "" && v !== undefined && !(Number.isInteger(Number(v)) && Number(v) >= 0))) errors.push("Opening stock must be whole numbers.");
  return errors;
}

export const openingKey = (colour, size, locationId) => [low(colour), size, locationId].join("|");

/**
 * Opening stock per location, for the Stock Room's Receive.
 * @param opening    { [openingKey]: "3" }
 * @param variations design_variations rows of the saved accessory
 * @param colours    design_colours rows of the saved accessory
 * @returns [{ locationId, lines: [{ variationId, size, qty }] }] only where there is stock
 */
export function openingLines({ opening, locationIds, sizes, variations, colours }) {
  return locationIds.map((locationId) => ({
    locationId,
    lines: colours.filter((c) => c.active !== false).flatMap((c) => {
      const v = variations.find((x) => x.colour_id === c.id && x.active !== false);
      return !v ? [] : sizes.map((size) => ({ variationId: v.id, size, qty: Number(opening[openingKey(c.colour, size, locationId)]) || 0 }));
    }).filter((l) => l.qty > 0),
  })).filter((x) => x.lines.length);
}

/** The size as shown on a line: "Free Size", "Size M". */
export const sizeText = (size) => (same(size, FREE_SIZE) ? FREE_SIZE : `Size ${size}`);
const same = (a, b) => low(a) === low(b);

// ------------------------------------------------------------
// An accessory added with a product (owner, 28 Dec 2026). It is a line of its
// own (own price, stock, barcode, return) that says which product it goes
// with: goes_with { id: the product line's _id, name }. The product may still
// be in the form: its line gets the id the accessory already points at.
// ------------------------------------------------------------

/** The accessories added with one product line. */
export const accessoriesOf = (items, id) => (items || []).filter((it) => it.goes_with?.id === id);
export const lineShortName = (line) => norm(line?.design_name || line?.product_name);

/** Adds a line where it belongs: an accessory under its product, a product above its accessories (one with no date takes the product's). */
export function addLine(items, line) {
  const own = accessoriesOf(items, line._id);
  if (own.length) {
    const rest = items.filter((it) => !own.includes(it));
    return [...rest, line, ...own.map((it) => (it.delivery_date ? it : { ...it, delivery_date: line.delivery_date }))];
  }
  const parent = line.goes_with?.id;
  const last = parent ? items.reduce((at, it, i) => (it._id === parent || it.goes_with?.id === parent ? i : at), -1) : -1;
  return last < 0 ? [...items, line] : [...items.slice(0, last + 1), line, ...items.slice(last + 1)];
}

/** What is saved: each link with its product's name; a link to a product no longer in the order is dropped. */
export const settleLinks = (items) => (items || []).map((it) => {
  if (!it.goes_with) return it;
  const parent = items.find((x) => x._id === it.goes_with.id);
  if (parent) return { ...it, goes_with: { id: parent._id, name: lineShortName(parent) } };
  const { goes_with: gone, ...alone } = it;
  return alone;
});

/** What the main garment is called on screens and PDFs: a potli is a piece, not a top. */
export const topLabel = (item) => (isAccessory(item) ? "Piece" : "Top");

/** "With Raha", or "" for a line that goes with nothing. */
export const goesWithText = (item) => (norm(item?.goes_with?.name) ? `With ${norm(item.goes_with.name)}` : "");

/**
 * What the product already includes of this kind (so it is not charged twice):
 * the name of the extra, "a dupatta", or "".
 */
export function alreadyHas(line, type) {
  const word = { Potli: /potli/i, "Dupatta / Odhni": /dupatta|odhni/i, Veil: /veil/i, "Shawl / Scarf": /shawl|scarf|stole/i, Belt: /belt/i }[type];
  if (!line || !word) return "";
  const extra = (line.extras || []).find((x) => word.test(x?.name || ""));
  if (extra) return norm(extra.name);
  return type === "Dupatta / Odhni" && line.includes_dupatta ? "a dupatta" : "";
}
