import {
  FREE_SIZE, accessoriesOf, accessoryStyles, addLine, alreadyHas, goesWithText, settleLinks, topLabel, blankAccessory, isAccessory, onlySize, openingKey, openingLines,
  pieceInName, pieceName, sizeText, styleOf, validateAccessory, withPiece,
} from "./accessories";
import { blankDraft, rowsForSave } from "./designModel";
import { defaultDesignColour } from "./designOrderLine";
import { listedFor } from "./productTags";
import { accessoryLine } from "./accessoryLine";

const draft = (over = {}) => ({
  ...blankAccessory(blankDraft()), name: "Gul-E-Makhmal Potli", accessoryType: "Potli", basePrice: "5500",
  colours: [{ colour: "Red", topColor: { name: "Red", hex: "#f00" }, imageUrl: "" }], ...over,
});

test("the piece named on the barcode label", () => {
  expect(pieceName("Potli", "Gul-E-Makhmal Potli")).toBe("Potli");
  expect(pieceName("Dupatta / Odhni", "Tilla Odhni")).toBe("Odhni");
  expect(pieceName("Dupatta / Odhni", "Separate Dupatta")).toBe("Dupatta");
  expect(pieceName("Shawl / Scarf", "Silk Scarf")).toBe("Scarf");
  expect(pieceName("Other", "Saree Scooper")).toBe("Saree Scooper");
  expect(pieceInName("Separate Potli", "Potli")).toBe("");
  expect(pieceInName("Tilla", "Odhni")).toBe("Odhni");
});

test("never in the Women, Men or Kids list of the order form", () => {
  const potli = { accessory_type: "Potli", genders: ["Women", "Kids"] };
  expect(["women", "men", "kids"].filter((a) => listedFor(potli, a))).toEqual([]);
  expect(isAccessory({ accessory_type: null })).toBe(false);
});

test("one size is filled in, several are asked for", () => {
  expect(onlySize({ accessory_type: "Potli", available_size: [FREE_SIZE] })).toBe(FREE_SIZE);
  expect(onlySize({ accessory_type: "Belt", available_size: ["S", "M"] })).toBe("");
  expect(onlySize({ available_size: ["S"] })).toBe("");
  expect([sizeText("Free Size"), sizeText("M")]).toEqual(["Free Size", "Size M"]);
});

test("styles are offered only when there is more than one", () => {
  const product = { accessory_type: "Dupatta / Odhni" };
  const v = (fabric, top, active = true) => ({ fabric, top, active });
  expect(accessoryStyles({ product, variations: [v("", "Potli"), v("", "Potli")] })).toEqual([]);
  const two = accessoryStyles({ product, variations: [v("Silk", "Dupatta"), v("Silk", "Scarf"), v("Net", "Veil", false)] });
  expect(two.map((s) => s.label)).toEqual(["Silk Dupatta", "Silk Scarf"]);
  expect(styleOf({ fabric: "Silk", top: "Scarf" })).toBe(two[1].value);
});

test("an accessory with several colours opens with none chosen, unless one is set as usual", () => {
  const colours = [{ colour: "Red" }, { colour: "Blue" }];
  expect(defaultDesignColour({ product: { accessory_type: "Potli" }, colours })).toBe("");
  expect(defaultDesignColour({ product: { accessory_type: "Potli", default_color: "Blue" }, colours })).toBe("Blue");
  expect(defaultDesignColour({ product: { accessory_type: "Potli" }, colours: [colours[0]] })).toBe("Red");
  expect(defaultDesignColour({ product: {}, colours })).toBe("Red");
});

test("validation in plain words", () => {
  expect(validateAccessory(draft())).toEqual([]);
  expect(validateAccessory(draft({ name: "", accessoryType: "", basePrice: "", colours: [], sizes: [] }))).toHaveLength(5);
  expect(validateAccessory(draft(), { existingNames: ["gul-e-makhmal  potli"] })[0]).toMatch(/already/);
  expect(validateAccessory(draft(), { opening: { a: "1.5" } })).toEqual(["Opening stock must be whole numbers."]);
});

test("saved as a design with one piece and no bottoms", () => {
  const { product } = rowsForSave(withPiece(draft()));
  expect(product).toMatchObject({ accessory_type: "Potli", available_size: [FREE_SIZE], default_top: "Potli", top_options: null });
  // a saved accessory keeps its piece: its stock hangs on it
  const saved = { ...draft(), id: "1", options: { ...blankDraft().options, top: ["Odhni"] } };
  expect(withPiece(saved).options.top).toEqual(["Odhni"]);
});

test("opening stock lands on the colour's own row, and only where there is some", () => {
  const colours = [{ id: "c1", colour: "Red" }, { id: "c2", colour: "Blue" }];
  const variations = [{ id: "v0", colour_id: null }, { id: "v1", colour_id: "c1" }, { id: "v2", colour_id: "c2" }];
  const opening = { [openingKey("Red", FREE_SIZE, "L1")]: "3", [openingKey("Blue", FREE_SIZE, "L1")]: "0", [openingKey("Blue", FREE_SIZE, "L2")]: "" };
  expect(openingLines({ opening, locationIds: ["L1", "L2"], sizes: [FREE_SIZE], variations, colours }))
    .toEqual([{ locationId: "L1", lines: [{ variationId: "v1", size: FREE_SIZE, qty: 3 }] }]);
});

const raha = { _id: "r", product_name: "Raha - Red Kurta", design_name: "Raha" };
const potliOf = (id, parent) => ({ _id: id, product_name: "Separate Potli", accessory_type: "Potli", goes_with: { id: parent, name: "?" } });

test("an accessory stands under its product, also when the product is added after it", () => {
  const ids = (list) => list.map((x) => x._id).join();
  expect(ids(addLine([raha, { _id: "x" }], potliOf("p", "r")))).toBe("r,p,x");
  expect(ids(addLine([raha, potliOf("p", "r"), { _id: "x" }], potliOf("q", "r")))).toBe("r,p,q,x");
  // Raha is still in the form when its potli is chosen
  expect(ids(addLine([{ _id: "x" }, potliOf("p", "r")], raha))).toBe("x,r,p");
  expect(ids(addLine([raha], { _id: "alone" }))).toBe("r,alone");
  // no date of its own: the product's, once that is added
  const [, dated, kept] = addLine([potliOf("p", "r"), { ...potliOf("q", "r"), delivery_date: "2027-02-02" }], { ...raha, delivery_date: "2027-01-01" });
  expect([dated.delivery_date, kept.delivery_date]).toEqual(["2027-01-01", "2027-02-02"]);
  expect(accessoriesOf([raha, potliOf("p", "r"), potliOf("q", "z")], "r").map((x) => x._id)).toEqual(["p"]);
});

test("what is saved names the product, and drops a link to a product that is gone", () => {
  const [, linked, lone] = settleLinks([raha, potliOf("p", "r"), potliOf("q", "gone")]);
  expect(linked.goes_with).toEqual({ id: "r", name: "Raha" });
  expect(goesWithText(linked)).toBe("With Raha");
  expect("goes_with" in lone).toBe(false);
  expect(goesWithText(lone)).toBe("");
});

test("warns when the product already has one of the kind", () => {
  expect(alreadyHas({ extras: [{ name: "Medium Potli" }] }, "Potli")).toBe("Medium Potli");
  expect(alreadyHas({ includes_dupatta: true }, "Dupatta / Odhni")).toBe("a dupatta");
  expect(alreadyHas({ extras: [{ name: "Lining" }] }, "Potli")).toBe("");
  expect(alreadyHas({ extras: [{ name: "Potli" }] }, "Other")).toBe("");
});

test("the order line of an accessory: its own price, colour and stock, no garments", () => {
  const product = { id: "a", name: "Separate Potli", sku_id: "SKU-0423", accessory_type: "Potli", base_price: 4000, default_top: "Potli", available_size: [FREE_SIZE] };
  const design = { product, rules: [], colours: [{ id: "c", colour: "Red", active: true, top_color: { name: "Red", hex: "#f00" } }],
    variations: [{ id: "v0", colour_id: null, top: "Potli", active: true }, { id: "v1", colour_id: "c", top: "Potli", active: true }], stock: [{ variation_id: "v1", size: FREE_SIZE, inventory: 2 }] };
  const base = { id: "1", product, colors: [], size: FREE_SIZE, quantity: 1, deliveryDate: "2027-01-10" };
  const line = accessoryLine({ ...base, design, colour: "Red", ready: true, place: { id: "L1" }, goesWith: { id: "r", name: "Raha" } });
  expect(line).toMatchObject({ product_name: "Separate Potli - Red", price: 4000, variation_id: "v1", fulfilment: "ready", stock_place: { id: "L1" }, top: "Potli", bottom: "", includes_dupatta: false, order_type: "Standard", goes_with: { name: "Raha" } });
  expect(accessoryLine({ ...base, design, colour: "Red", noPrice: true })).toMatchObject({ price: 0, fulfilment: "make" });
  // a one-off shawl is not a design
  const shawl = accessoryLine({ ...base, product: { id: "s", name: "Pashmina Shawl", accessory_type: "Shawl / Scarf", base_price: 75000, is_custom_piece: true, default_color: "Black" }, size: "XXS" });
  expect(shawl).toMatchObject({ product_name: "Pashmina Shawl", price: 75000, is_custom_piece: true, color: { name: "Black" } });
  expect("goes_with" in shawl).toBe(false);
});

test("a potli is a piece, not a top", () => {
  expect(topLabel({ accessory_type: "Potli" })).toBe("Piece");
  expect(topLabel({ top: "Kurta" })).toBe("Top");
});
