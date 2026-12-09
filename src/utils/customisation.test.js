import { customReasons, lineCustomReasons, missingMeasurements, customDetailsProblems, customisationAmount } from "./customisation";

const FIELDS = {
  KurtaChogaKaftan: ["Shoulder", "Bust", "Waist", "Hip", "Length"],
  ShararaGharara: ["Waist", "Hip", "Length"],
};

test("a standard line has no reasons", () => {
  expect(customReasons({ size: "M" })).toEqual([]);
  expect(customReasons({ design: true, listed: true, size: "M", additionals: [{ name: " ", price: 1 }] })).toEqual([]);
});

test("every Custom trigger is named", () => {
  expect(customReasons({ customPiece: true })).toEqual(["Non-standard SKU"]);
  expect(customReasons({ design: true, listed: false, designColourMissing: true })).toEqual(["Combination not listed for this design", "Colour not in this design"]);
  expect(customReasons({ garmentsChanged: true, additionals: [{ name: "Sleeves" }], size: "Custom", measurementsCustom: true }))
    .toEqual(["Top or bottom changed", "Customisation added", "Custom size", "Measurements differ from the size chart"]);
  // a design never counts as "garments changed": its combinations decide
  expect(customReasons({ design: true, listed: true, garmentsChanged: true })).toEqual([]);
});

test("cart lines are read from their saved fields", () => {
  expect(lineCustomReasons({ payment_order_type: "Standard", order_type: "Standard", size: "M" })).toEqual([]);
  expect(lineCustomReasons({ payment_order_type: "Custom", order_type: "Custom", size: "M" })).toEqual(["Top or bottom changed"]);
  expect(lineCustomReasons({ payment_order_type: "Custom", order_type: "Custom", size: "M", additionals: [{ name: "Sleeves" }] })).toEqual(["Customisation added"]);
  expect(lineCustomReasons({ payment_order_type: "Standard", order_type: "Custom", size: "M" })).toEqual(["Measurements differ from the size chart"]);
  expect(lineCustomReasons({ payment_order_type: "Standard", order_type: "Custom", size: "Custom" })).toEqual(["Custom size"]);
  expect(lineCustomReasons({ is_design: true, listed_combination: false, payment_order_type: "Custom", size: "M" })).toEqual(["Combination not listed for this design"]);
  expect(lineCustomReasons({ is_design: true, listed_combination: true, design_colour_listed: false, size: "M" })).toEqual(["Colour not in this design"]);
  expect(lineCustomReasons({ is_custom_piece: true, size: "M" })).toEqual(["Non-standard SKU"]);
});

test("Custom size needs the size-chart measurements of each garment", () => {
  const keys = ["Height", "KurtaChogaKaftan", "ShararaGharara"];
  expect(missingMeasurements({}, keys, FIELDS)).toEqual(["Bust", "Waist", "Hip", "Length"]);
  expect(missingMeasurements({ KurtaChogaKaftan: { Bust: 36, Waist: "30", Hip: 40, Length: 44 }, ShararaGharara: { Waist: 30, Hip: " ", Length: 40 } }, keys, FIELDS)).toEqual(["Hip"]);
  expect(missingMeasurements({ KurtaChogaKaftan: { Bust: 0, Waist: 30, Hip: 40, Length: 44 } }, ["KurtaChogaKaftan"], FIELDS)).toEqual([]);
});

test("details, price and measurements must be filled; 0 is a valid price", () => {
  const opts = { categoryKeys: ["KurtaChogaKaftan"], fieldsByCategory: FIELDS };
  expect(customDetailsProblems({ size: "M" }, opts)).toEqual(["what is customised", "the customisation price (0 if free)"]);
  expect(customDetailsProblems({ custom_details: "V neck", customisation_price: 0, size: "M" }, opts)).toEqual([]);
  expect(customDetailsProblems({ custom_details: "V neck", customisation_price: "-5", size: "M" }, opts)).toEqual(["the customisation price (0 if free)"]);
  expect(customDetailsProblems({ custom_details: "V neck", customisation_price: "2000", size: "Custom", measurements: { KurtaChogaKaftan: { Bust: 36 } } }, opts))
    .toEqual(["measurements: Waist, Hip, Length"]);
});

test("customisation amount", () => {
  expect(customisationAmount("")).toBe(0);
  expect(customisationAmount("2500")).toBe(2500);
  expect(customisationAmount(-3)).toBe(0);
  expect(customisationAmount("abc")).toBe(0);
});
