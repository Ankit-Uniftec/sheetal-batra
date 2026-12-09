import React from "react";
import { designChoiceLists, rulesFromRows } from "../utils/catalogue/designOrderLine";
import { priceOf, hasDupatta } from "../utils/catalogue/designPrice";
import { NO_DUPATTA } from "../utils/catalogue/designModel";

// ============================================================
// Catalogue upgrade (Release 40), step 4: the choices of a new-style design in
// the order form. Shown only when the selected product is a design; old
// products never see it. It only reports choices; ProductForm keeps the state
// and works out the line (designOrderLine.js).
// ============================================================

const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString("en-IN")}`;
const box = { border: "1px solid #e6dcc0", borderRadius: 6, padding: "10px 12px", margin: "10px 0", background: "#fffdf6" };
const lbl = { fontSize: 13, fontWeight: 600, marginRight: 8, minWidth: 70, display: "inline-block" };
const rowS = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, margin: "6px 0" };
const chip = (on) => ({
  minHeight: 40, padding: "6px 12px", borderRadius: 20, cursor: "pointer", fontSize: 13,
  border: on ? "2px solid #d5b85a" : "1px solid #ccc", background: on ? "#fbf3dc" : "#fff", display: "inline-flex", alignItems: "center", gap: 6,
});
const dot = (hex) => ({ width: 14, height: 14, borderRadius: "50%", background: hex || "#ddd", border: "1px solid #bbb", display: "inline-block" });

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
 * Add flow.
 * @param design      from loadSellableDesigns()
 * @param choice      { colour, fabric, top, bottom, dupatta, extra, size }
 * @param colourHex   (name) => hex, from the colours list
 * @param onChange    (patch) => void, patch of { colour, fabric, dupatta, ready }
 * @param ready       true = ready piece chosen
 * @param readyHere   ready pieces for the current choice and size
 * @param line        designLineFields() for the current choice (price parts, listed)
 * @param lockReason  text when ready is not possible, or null
 */
export function DesignPicker({ design, choice, colourHex, onChange, ready, readyHere, line, lockReason, showPiece = true }) {
  const { fabrics, dupattas } = designChoiceLists(design);
  const colours = design.colours || [];
  const diffs = dupattaDiffs(design, choice, dupattas);
  const otherColour = !!choice.colour && !colours.some((c) => c.colour.toLowerCase() === String(choice.colour).toLowerCase());

  return (
    <div style={box} data-testid="design-picker">
      <div style={rowS}>
        <span style={lbl}>Colour</span>
        {colours.map((c) => {
          const on = String(choice.colour).toLowerCase() === c.colour.toLowerCase();
          return (
            <button key={c.id} type="button" style={chip(on)} onClick={() => onChange({ colour: c.colour })} aria-pressed={on}>
              {c.image_url ? <img src={c.image_url} alt="" style={{ width: 24, height: 24, objectFit: "cover", borderRadius: 4 }} /> : <span style={dot(c.top_color?.hex || colourHex(c.colour))} />}
              {c.colour}
            </button>
          );
        })}
        <button type="button" style={chip(otherColour)} onClick={() => onChange({ colour: "", otherColour: true })}
          title="A colour this design does not have: made to order, pick it below">
          Other colour
        </button>
      </div>

      {fabrics.length > 1 && (
        <div style={rowS}>
          <span style={lbl}>Fabric</span>
          {fabrics.map((f) => (
            <button key={f} type="button" style={chip(String(choice.fabric).toLowerCase() === f.toLowerCase())} onClick={() => onChange({ fabric: f })}>{f}</button>
          ))}
        </div>
      )}

      {dupattas.length > 0 && (
        <div style={rowS}>
          <span style={lbl}>Dupatta</span>
          {dupattas.map((d) => {
            const on = hasDupatta(d) ? String(choice.dupatta).toLowerCase() === d.toLowerCase() : !hasDupatta(choice.dupatta);
            const diff = diffs[d] || 0;
            return (
              <button key={d} type="button" style={chip(on)} onClick={() => onChange({ dupatta: d })} aria-pressed={on}>
                {d}{diff ? <span style={{ color: "#8a6d1a" }}>{diff > 0 ? "+" : "−"} {inr(Math.abs(diff))}</span> : null}
              </button>
            );
          })}
        </div>
      )}

      <div style={rowS}>
        {showPiece && <>
          <span style={lbl}>Piece</span>
          <button type="button" style={chip(ready)} disabled={!readyHere || !!lockReason} onClick={() => onChange({ ready: true })}
            title={lockReason || (readyHere ? "" : "No ready piece in this size")}>
            Ready piece ({readyHere} in stock)
          </button>
          <button type="button" style={chip(!ready)} onClick={() => onChange({ ready: false })}>Make to order</button>
        </>}
        {line.payment_order_type === "Custom" && (
          <span style={{ fontSize: 12, color: "#e65100" }} data-testid="design-custom-why">
            {showPiece ? `Custom (${line.advance_pct}% advance, not returnable)` : "Custom"}: {(line.custom_why || []).join(", ") || "not a standard option"}
          </span>
        )}
      </div>

      <div style={{ fontSize: 12, color: "#555", marginTop: 6 }}>
        {(line.price_parts || []).map((p, i) => (
          <span key={i}>{i ? " + " : ""}{p.label} {inr(p.amount)}</span>
        ))}
        {" "}= <b>{inr((line.price_parts || []).reduce((s, p) => s + p.amount, 0))}</b>
        {line.discount_exempt ? <span> (of which {inr(line.discount_exempt)} has no discount)</span> : null}
      </div>
    </div>
  );
}

/** Cart: change colour, fabric or dupatta of a design line already added. */
export function DesignLineEditor({ design, item, onChange }) {
  if (!design) return <p className="muted">This design is no longer on sale; its saved price is kept.</p>;
  const { fabrics, dupattas } = designChoiceLists(design);
  const dupattaValue = item.includes_dupatta === false || !item.dupatta_type ? NO_DUPATTA : item.dupatta_type;
  const sel = { minHeight: 40, padding: "0 8px" };
  return (
    <div className="row" data-testid="design-line-editor">
      <div className="field">
        <label>Colour</label>
        <select className="input-line" style={sel} value={item.design_colour || ""} onChange={(e) => onChange({ design_colour: e.target.value })}>
          {!item.design_colour_listed && item.design_colour && <option value={item.design_colour}>{item.design_colour} (other)</option>}
          {(design.colours || []).map((c) => <option key={c.id} value={c.colour}>{c.colour}</option>)}
        </select>
      </div>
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
