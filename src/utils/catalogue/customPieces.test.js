import { isFreePiece, isMyHold, customPieceLineFields, measurementsText, pieceChoiceText } from "./customPieces";

const now = Date.parse("2026-12-09T10:00:00Z");
test("free and my holds", () => {
  expect(isFreePiece({ status: "available" }, now)).toBe(true);
  expect(isFreePiece({ status: "held", held_until: "2026-12-09T09:59:00Z" }, now)).toBe(true);
  expect(isFreePiece({ status: "held", held_until: "2026-12-09T10:20:00Z" }, now)).toBe(false);
  expect(isFreePiece({ status: "sold" }, now)).toBe(false);
  expect(isMyHold({ status: "held", held_by: "A@x", held_until: "2026-12-09T10:20:00Z" }, "a@x", now)).toBe(true);
});

test("a custom piece line is sold as-is, ready, always Custom at the piece price", () => {
  const piece = { id: "cp1", code: "RAH-CP-M-001", colour: "Emerald Green", fabric: "Velvet", top: "Long Kurta", bottom: "Palazzo",
    dupatta: "Light Dupatta", size: "M", customised: "Longer sleeves", price: 48000, measurements: { Bust: 38 } };
  const f = customPieceLineFields(piece, { product: { id: "d1", name: "Raha" } }, 50);
  expect(f).toMatchObject({
    is_design: true, design_id: "d1", price: 48000, fulfilment: "ready", payment_order_type: "Custom", advance_pct: 50,
    custom_piece_id: "cp1", includes_dupatta: true, dupatta_type: "Light Dupatta", size: "M", discount_exempt: 0,
  });
  expect(f.product_name).toBe("Raha - Emerald Green, Velvet, Long Kurta, Palazzo, Light Dupatta (custom piece RAH-CP-M-001)");
  expect(customPieceLineFields({ ...piece, dupatta: "Without Dupatta" }, { product: { id: "d1", name: "Raha" } }, 50).includes_dupatta).toBe(false);
});

test("texts", () => {
  expect(measurementsText({ Bust: 38, Waist: "", Hip: 41 })).toBe("Bust 38, Hip 41");
  expect(measurementsText({ Kurta: { Bust: 38 } })).toBe("Kurta Bust 38");
  expect(pieceChoiceText({ colour: "Red", top: "Kurta" })).toBe("Red, Kurta");
});

describe("custom piece label codes (Release 40)", () => {
  const { isCustomPieceCode } = require("../stockPieces");
  test("CP codes are custom pieces; ST/CT are not", () => {
    expect(isCustomPieceCode("RAH-CP-M-001")).toBe(true);
    expect(isCustomPieceCode(" rah-cp-xl-012 ")).toBe(true);
    expect(isCustomPieceCode("RAH-ST-M-001")).toBe(false);
    expect(isCustomPieceCode("RAH-CP-M-1")).toBe(false);
  });
});
