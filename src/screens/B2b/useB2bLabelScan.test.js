import { labelOutfit, sizeOnOffer } from "./useB2bLabelScan";

jest.mock("../../lib/supabaseClient", () => ({ supabase: {} }));

const design = {
  product: { id: "p" },
  colours: [{ id: "c1", colour: "Red" }, { id: "c2", colour: "Ivory" }],
  variations: [{ id: "v1", colour_id: "c1", top: "Kurta", bottom: "Palazzo" }, { id: "v2", colour_id: "c2", top: "Kurta", bottom: "Sharara" }],
};

test("a label gives its combination, colour and size", () => {
  expect(labelOutfit({ code: "NAS-ST-L-001", size: "L", variation_id: "v2", colour: "Old name" }, design)).toEqual({ size: "L", colour: "Ivory", choice: design.variations[1] });
});
test("an older label without a combination gives the size, and a colour the design has", () => {
  expect(labelOutfit({ code: "NAS-RED-ST-L-001", size: "L", colour: "Red" }, design)).toEqual({ size: "L", colour: "Red", choice: null });
  expect(labelOutfit({ code: "NAS-RED-ST-L-001", size: "L", colour: "Green" }, design)).toEqual({ size: "L", colour: "", choice: null });
});
test("a custom piece gives its own garments; an old product only size and colour", () => {
  const piece = { code: "NAS-CP-M-001", size: "M", colour: "Teal", top: "Anarkali" };
  expect(labelOutfit(piece, design)).toEqual({ size: "M", colour: "Teal", choice: piece });
  expect(labelOutfit({ code: "NAS-ST-M-001", size: "M", colour: "Teal" }, null)).toEqual({ size: "M", colour: "Teal", choice: null });
});
test("the size is written as the form writes it", () => {
  expect(sizeOnOffer(["S", "M"], "m")).toBe("M");
  expect(sizeOnOffer(["S", "M"], "L")).toBe("L");
});
