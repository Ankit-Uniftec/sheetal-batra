import React from "react";
import { designChoiceLists, rulesFromRows } from "../utils/catalogue/designOrderLine";
import { priceOf, hasDupatta } from "../utils/catalogue/designPrice";
import { NO_DUPATTA } from "../utils/catalogue/designModel";

// ============================================================
// Catalogue upgrade (Release 40), step 4: the choices of a new-style design in
// the order form. 10 Dec 2026: no separate panel any more; the design's
// colours and dupatta options go into the form's normal Top Colour and
// Dupatta fields, and DesignSummary adds one line of stock and price.
// ProductForm keeps the state and works out the line (designOrderLine.js).
// ============================================================

const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString("en-IN")}`;

/** "+ ₹5,500" against the price without a dupatta (same colour, garments and size). */
function dupattaDiffs(design, choice, dupattas) {
  const rules = rulesFromRows(design.rules);
  const p = design.product || {};
  const at = (d) => priceOf({ basePrice: p.base_price, baseExempt: p.discount_exempt_amount, rules }, { ...choice, dupatta: d }).price;
  const without = at(NO_DUPATTA);
  const out = {};
  dupattas.forEach((d) => { out[d] = at(d) - without; });
  return out;
}

/**
 * Top Colour options for a design: the design's own colours first, then every
 * other colour (any colour can be made to order; it stays Standard).
 */
export function designColourOptions(design, colors = []) {
  const own = (design?.colours || []).filter((c) => c.active !== false).map((c) => c.colour);
  const ownLow = new Set(own.map((n) => String(n).toLowerCase()));
  const hexOf = (n) => (colors.find((c) => String(c.name).toLowerCase() === String(n).toLowerCase()) || {}).hex || "";
  // Only the design's own colours (client, 15 Dec 2026): a colour taken off a design
  // is not offered for it. A design with no colour yet offers the whole list.
  if (own.length) return own.map((n) => ({ label: n, value: n, hex: hexOf(n) }));
  return colors.filter((c) => !ownLow.has(String(c.name).toLowerCase())).map((c) => ({ label: c.name, value: c.name, hex: c.hex }));
}

/** Dupatta options of a design, each with its price against no dupatta ("Dupatta +₹4,500"). */
export function designDupattaOptions(design, choice) {
  const { dupattas } = designChoiceLists(design);
  const diffs = dupattaDiffs(design, choice, dupattas);
  return dupattas.map((d) => {
    const diff = diffs[d] || 0;
    return { label: diff ? `${d} ${diff > 0 ? "+" : "−"}${inr(Math.abs(diff))}` : d, value: d };
  });
}

const note = { fontSize: 13, color: "#555", margin: "6px 0", display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 };
const smallBtn = { minHeight: 40, padding: "0 12px", borderRadius: 4, border: "1px solid #d5b85a", background: "#fff", color: "#8a6d1a", cursor: "pointer", fontSize: 13 };

/**
 * One line under the size buttons for a design: ready stock for the chosen
 * colour and size (with the switch between ready piece and make to order),
 * the price build-up, and why the line is Custom. No choices of its own:
 * colour, dupatta and fabric are picked in the normal fields.
 * @param ready       true = ready piece chosen
 * @param readyHere   ready pieces for the current choice and size
 * @param line        designLineFields() for the current choice
 * @param off         true = this combination is switched off in the Stock Room
 * @param lockReason  text when a ready piece is not possible, or null
 * @param onReady     (bool) => void; omit to hide the stock part (B2B)
 */
const celebBadge = { display: "inline-block", padding: "2px 8px", borderRadius: 999, background: "#f6ecd2", color: "#6a4f0c", fontSize: 12, fontWeight: 600, letterSpacing: ".02em" };

export function DesignSummary({ ready, readyHere, line, lockReason, onReady, off = false }) {
  if (!line) return null;
  if (off) return <div className="ds-line" style={{ ...note, color: "#9a5a00" }} data-testid="design-off">This combination is switched off for now and can't be ordered. Choose another top, bottom, dupatta or colour.</div>;
  const total = (line.price_parts || []).reduce((s, p) => s + p.amount, 0);
  return (
    <div data-testid="design-summary">
      {line.worn_by && (
        <div className="ds-line" style={{ ...note, color: "#6a4f0c" }} data-testid="design-worn-by">
          <span style={celebBadge}>★ Celeb</span><span>Worn by <b>{line.worn_by}</b></span>
        </div>
      )}
      {onReady && (
        <div className="ds-line" style={note}>
          {ready ? (
            <>
              <b style={{ color: "#6a4f0c" }}>Ready piece</b>
              <span>({readyHere} in stock, garments locked)</span>
              <button type="button" style={smallBtn} onClick={() => onReady(false)}>Make to order instead</button>
            </>
          ) : readyHere > 0 && !lockReason ? (
            <>
              <span><b>{readyHere} ready</b> in stock in this colour and size</span>
              <button type="button" style={smallBtn} onClick={() => onReady(true)}>Use the ready piece</button>
              <span>or make to order</span>
            </>
          ) : (
            <span>Made to order{lockReason ? ` (${lockReason.charAt(0).toLowerCase()}${lockReason.slice(1)})` : " (no ready piece in this colour and size)"}</span>
          )}
        </div>
      )}
      <div className="ds-line" style={{ ...note, marginTop: 0 }}>
        <span>
          {(line.price_parts || []).map((p, i) => (
            <span key={i}>{i ? " + " : ""}{p.label} {inr(p.amount)}</span>
          ))}
          {(line.price_parts || []).length > 1 && <> = <b>{inr(total)}</b></>}
          {line.discount_exempt ? <span> (of which {inr(line.discount_exempt)} has no discount)</span> : null}
        </span>
        {line.payment_order_type === "Custom" && (
          <span className="ds-why" style={{ color: "#9a5a00" }} data-testid="design-custom-why">
            {onReady ? `Custom (${line.advance_pct}% advance, not returnable)` : "Custom"}: {(line.custom_why || []).join(", ") || "not a standard option"}
          </span>
        )}
      </div>
    </div>
  );
}

/** Cart: change colour, fabric or dupatta of a design line already added. */
export function DesignLineEditor({ design, item, onChange, hideColour = false }) {
  if (!design) return <p className="muted">This design is no longer on sale; its saved price is kept.</p>;
  const { fabrics, dupattas } = designChoiceLists(design);
  const dupattaValue = item.includes_dupatta === false || !item.dupatta_type ? NO_DUPATTA : item.dupatta_type;
  const sel = { minHeight: 40, padding: "0 8px" };
  return (
    <div className="row" data-testid="design-line-editor">
      {!hideColour && <div className="field">
        <label>Colour</label>
        <select className="input-line" style={sel} value={item.design_colour || ""} onChange={(e) => onChange({ design_colour: e.target.value })}>
          {!item.design_colour_listed && item.design_colour && <option value={item.design_colour}>{item.design_colour} (other)</option>}
          {(design.colours || []).map((c) => <option key={c.id} value={c.colour}>{c.colour}</option>)}
        </select>
      </div>}
      {fabrics.length > 1 && (
        <div className="field">
          <label>Fabric</label>
          <select className="input-line" style={sel} value={item.fabric || ""} onChange={(e) => onChange({ fabric: e.target.value })}>
            {fabrics.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </div>
      )}
      {dupattas.length > 0 && (
        <div className="field">
          <label>Dupatta</label>
          <select className="input-line" style={sel} value={dupattaValue}
            onChange={(e) => onChange({ dupatta_type: hasDupatta(e.target.value) ? e.target.value : null, includes_dupatta: hasDupatta(e.target.value) })}>
            {dupattas.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>
      )}
      <div className="field">
        <label>Piece</label>
        <span style={{ fontSize: 13 }}>{item.fulfilment === "ready" ? "Ready piece (garments locked)" : "Make to order"}</span>
      </div>
    </div>
  );
}
