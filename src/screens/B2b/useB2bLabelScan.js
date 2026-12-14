import { useState } from "react";
import useLabelGun from "../../hooks/useLabelGun";
import { findPiece, isCustomPieceCode } from "../../utils/stockPieces";
import { findCustomPieceByCode } from "../../utils/catalogue/designData";
import { designColour } from "../../utils/catalogue/designOrderLine";
import { canonicalSize } from "../StockRoom/stockRoomModel";

// ============================================================
// Scan a garment's label to fill in a product on the B2B order form.
//
// Unlike the store form nothing is held or sold: a B2B order is always made
// new, so the label only says which product, colour, garments and size. The
// garment in hand stays in stock, and its label can be used again (even when
// that garment was sold).
// ============================================================

/**
 * The outfit a label stands for.
 * @param {object} piece    the label's row
 * @param {object} [design] its new-style design, if it is one
 * @returns {{size: string, colour: string, choice: object|null}} `choice` is null when only size and colour are known
 */
export function labelOutfit(piece, design) {
  const size = piece.size || "";
  if (!design) return { size, colour: piece.colour || "", choice: null };
  if (isCustomPieceCode(piece.code)) return { size, colour: piece.colour || "", choice: piece };
  const v = (design.variations || []).find((x) => x.id === piece.variation_id) || null;
  const colour = (design.colours || []).find((c) => c.id === v?.colour_id)?.colour
    || (designColour(design, piece.colour) ? piece.colour : "");
  return { size, colour, choice: v };
}

/** The size as the form writes it, or as on the label when the product does not list it. */
export const sizeOnOffer = (sizes, size) => (sizes || []).find((s) => canonicalSize(s) === canonicalSize(size)) || size;

/**
 * @param {object} p
 * @param {object[]} p.products what the form can sell
 * @param {boolean} p.ready the catalogue is loaded
 * @param {boolean} p.paused another window is open: the scanner gun is not listened to
 * @param {(product: object, piece: object) => void} p.onFound
 * @param {Function} p.showPopup
 */
export default function useB2bLabelScan({ products, ready, paused, onFound, showPopup }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);

  // Said inside the scan window while it is open, so the next label can be held up at once.
  const say = (title, message) => (open ? setProblem({ title, message }) : showPopup({ title, message, type: "warning" }));

  const scan = async (raw) => {
    const code = String(raw || "").trim().toUpperCase();
    if (!code || busy) return;
    setProblem(null);
    if (!ready) { say("One Moment", "The catalogue is still loading. Please scan again."); return; }
    setBusy(true);
    try {
      const piece = await (isCustomPieceCode(code) ? findCustomPieceByCode(code) : findPiece(code));
      if (!piece) { say("Label Not Recognised", `No piece has the code ${code}. Check the label or scan again.`); return; }
      if (piece.status === "void") { say("Label Cancelled", `${code} was cancelled by the Stock Room. Choose the product from the list.`); return; }
      const product = products.find((p) => String(p.id) === String(piece.product_id));
      if (!product) { say("Product Not On The Order Form", `${code} belongs to a product that is not on sale here.`); return; }
      onFound(product, { ...piece, code });
      setOpen(false);
    } catch (e) {
      say("Scan Failed", e.message || "The label could not be checked. Try again.");
    } finally {
      setBusy(false);
    }
  };

  useLabelGun({ onScan: scan, enabled: !busy && !paused });
  return { open, busy, problem, scan, start: () => { setProblem(null); setOpen(true); }, close: () => setOpen(false) };
}
