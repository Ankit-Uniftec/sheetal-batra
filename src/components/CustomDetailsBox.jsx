import React from "react";

// ============================================================
// Custom pieces (client decision, 9 Dec 2026): a Custom line must say what is
// customised and its customisation price before it can be added; a Custom
// size also needs the measurements (checked in ProductForm). Shown in the add
// flow and in the cart. Rules: utils/customisation.js.
// ============================================================

const box = { border: "1px solid #f0c8a0", background: "#fff8f1", borderRadius: 6, padding: "10px 12px", margin: "10px 0" };

/**
 * @param reasons   why the line is Custom (customReasons)
 * @param details   what is customised
 * @param price     customisation price (string or number; 0 allowed)
 * @param onChange  ({ details?, price? }) => void
 * @param missing   what is still missing (customDetailsProblems), shown in red
 */
export default function CustomDetailsBox({ reasons, details, price, onChange, missing = [], idPrefix = "custom" }) {
  if (!reasons?.length) return null;
  return (
    <div style={box} data-testid="custom-details">
      <div style={{ fontSize: 13, fontWeight: 600, color: "#b45309" }}>
        Custom piece: {reasons.join(" · ")}
      </div>
      <label htmlFor={`${idPrefix}-details`} style={{ display: "block", fontSize: 13, marginTop: 8 }}>
        What is customised? <span style={{ color: "#c62828" }}>*</span>
      </label>
      <textarea
        id={`${idPrefix}-details`}
        className="input-line"
        rows={2}
        style={{ width: "100%", minHeight: 40 }}
        placeholder="e.g. sleeves lengthened to full, neckline changed to V, lining added"
        value={details || ""}
        onChange={(e) => onChange({ details: e.target.value })}
      />
      <label htmlFor={`${idPrefix}-price`} style={{ display: "block", fontSize: 13, marginTop: 8 }}>
        Customisation price ₹ (0 if free) <span style={{ color: "#c62828" }}>*</span>
      </label>
      <input
        id={`${idPrefix}-price`}
        type="number"
        min={0}
        className="input-line"
        style={{ width: 160, minHeight: 40 }}
        placeholder="Amount"
        value={price ?? ""}
        onChange={(e) => onChange({ price: e.target.value === "" ? "" : Math.max(0, Number(e.target.value) || 0) })}
      />
      <span style={{ fontSize: 12, color: "#666", marginLeft: 8 }}>Added to this piece's price.</span>
      {missing.length > 0 && (
        <div style={{ fontSize: 12, color: "#c62828", marginTop: 6 }}>Still needed: {missing.join("; ")}</div>
      )}
    </div>
  );
}
