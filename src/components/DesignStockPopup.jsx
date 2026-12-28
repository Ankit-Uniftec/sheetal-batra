import React from "react";
import { comboLabel } from "../utils/catalogue/designModel";
import { LinePlace, PlaceKey, PlacePicker } from "./StockPlace/StockPlace";
import { measurementsText, pieceChoiceText } from "../utils/catalogue/customPieces";

// ============================================================
// Release 40 (catalogue plan 14.4): "Raha in stock".
//
// Opens when the SA picks a design that has anything in stock right now:
//   Standard: each listed combination with the sizes in stock (ready, LXRTS).
//   Custom:   each custom piece (sold as-is, Custom policy).
// Or "Make to order instead". The design stays one; nothing here is a
// separate product.
// ============================================================

const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString("en-IN")}`;
const SIZE_RANK = ["XXS", "XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL", "5XL", "6XL", "Custom"];
const rank = (s) => { const i = SIZE_RANK.indexOf(s); return i < 0 ? 99 : i; };

/** Standard stock grouped by combination: [{ variation, label, sizes: [{ size, qty }] }]. Exported for tests. */
export function standardStockGroups(design, stock) {
  const byVar = {};
  (stock || []).forEach((r) => {
    const qty = Number(r.inventory) || 0;
    if (qty <= 0 || !r.variation_id) return;
    (byVar[r.variation_id] || (byVar[r.variation_id] = {}))[r.size] = ((byVar[r.variation_id] || {})[r.size] || 0) + qty;
  });
  const colourOf = Object.fromEntries((design?.colours || []).map((c) => [c.id, c.colour]));
  return (design?.variations || [])
    .filter((v) => v.active !== false && byVar[v.id])
    .map((v) => ({
      variation: v,
      colour: colourOf[v.colour_id] || "",
      label: [colourOf[v.colour_id], comboLabel(v)].filter(Boolean).join(", "),
      sizes: Object.entries(byVar[v.id]).map(([size, qty]) => ({ size, qty })).sort((a, b) => rank(a.size) - rank(b.size)),
    }));
}

export default function DesignStockPopup({ design, stock, pieces, placesOf = () => [], placeOfPiece = () => null, advanceCustom, onPickStandard, onPickCustom, onMakeToOrder, onClose, note, busy }) {
  const name = design?.product?.name || "Design";
  // Release 59: each size with the places it can be taken from. Without them (not set up), sizes alone.
  const groups = standardStockGroups(design, stock).map((g) => ({ ...g, sizes: g.sizes.map((s) => ({ ...s, places: placesOf(g, s.size, s.qty) || [] })) }));
  const allPlaces = groups.flatMap((g) => g.sizes.flatMap((s) => s.places));
  return (
    <div role="dialog" aria-modal="true" aria-label={`${name} in stock`} data-testid="design-stock-popup"
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 2000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div className="dsp">
        <div className="dsp-head">
          <h3>{name} in stock</h3>
          {onClose && <button type="button" className="of-x" aria-label="Close" onClick={onClose}>✕</button>}
        </div>
        <p className="of-muted">Pick a piece from stock, or make one to order.</p>

        {groups.length > 0 && (
          <section>
            <h4>Ready pieces</h4>
            <PlaceKey places={allPlaces} />
            {groups.map((g) => (
              <div key={g.variation.id} className="dsp-group">
                <p>{g.label}</p>
                {g.sizes.filter((s) => s.places.length).map((s) => (
                  <div key={s.size} className="dsp-size">
                    <b>{s.size}</b><small>{s.qty} left</small>
                    <PlacePicker places={s.places} disabled={busy} label={`Size ${s.size}`} onPick={(p) => onPickStandard(g, s.size, p)} />
                  </div>
                ))}
                {g.sizes.some((s) => !s.places.length) && <div className="of-sizes">
                  {g.sizes.filter((s) => !s.places.length).map((s) => (
                    <button key={s.size} type="button" disabled={busy} data-testid={`stock-${g.variation.id}-${s.size}`} onClick={() => onPickStandard(g, s.size)}>
                      {s.size}<small>{s.qty} left</small>
                    </button>
                  ))}
                </div>}
              </div>
            ))}
          </section>
        )}

        {pieces.length > 0 && (
          <section>
            <h4>Custom pieces</h4>
            <p className="dsp-rule">Sold as they are: {advanceCustom}% advance, not returnable or exchangeable.{note ? ` ${note}` : ""}</p>
            {pieces.map((p) => (
              <div key={p.id} className="dsp-group dsp-piece">
                {p.photo_url && <img src={p.photo_url} alt="" />}
                <div>
                  <b>{p.code} · Size {p.size} · {inr(p.price)}</b>
                  <div>{pieceChoiceText(p)}</div>
                  <div>Customised: {p.customised}</div>
                  {measurementsText(p.measurements) && <div>Measurements: {measurementsText(p.measurements)}</div>}
                  <LinePlace item={{ stock_place: placeOfPiece(p) }} />
                </div>
                <button type="button" className="of-btn is-strong" disabled={busy} data-testid={`pick-piece-${p.id}`} onClick={() => onPickCustom(p)}>Choose</button>
              </div>
            ))}
          </section>
        )}

        <div className="dsp-foot">
          <button type="button" className="of-btn is-primary" disabled={busy} onClick={onMakeToOrder} data-testid="make-to-order">Make to order instead</button>
        </div>
      </div>
    </div>
  );
}
