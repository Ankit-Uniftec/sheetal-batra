import React from "react";
import { comboLabel } from "../utils/catalogue/designModel";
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

export default function DesignStockPopup({ design, stock, pieces, locationName, advanceCustom, onPickStandard, onPickCustom, onMakeToOrder, busy }) {
  const name = design?.product?.name || "Design";
  const groups = standardStockGroups(design, stock);
  return (
    <div role="dialog" aria-modal="true" aria-label={`${name} in stock`} data-testid="design-stock-popup"
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 2000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ background: "#fff", borderRadius: 12, maxWidth: 760, width: "100%", maxHeight: "88vh", overflowY: "auto", padding: 20 }}>
        <h3 style={{ margin: "0 0 4px" }}>{name} in stock</h3>
        <p style={{ margin: "0 0 14px", color: "#666", fontSize: 13 }}>Pick a piece from stock, or make one to order.</p>

        {groups.length > 0 && (
          <section style={{ marginBottom: 16 }}>
            <div style={{ fontWeight: 600, marginBottom: 6 }}>Standard (ready)</div>
            {groups.map((g) => (
              <div key={g.variation.id} style={{ border: "1px solid #e0d6c3", borderRadius: 8, padding: "8px 10px", marginBottom: 6 }}>
                <div style={{ fontSize: 14, marginBottom: 6 }}>{g.label}</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {g.sizes.map((s) => (
                    <button key={s.size} type="button" className="size-btn" disabled={busy} data-testid={`stock-${g.variation.id}-${s.size}`}
                      onClick={() => onPickStandard(g, s.size)} style={{ minWidth: 70 }}>
                      {s.size} ({s.qty})
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </section>
        )}

        {pieces.length > 0 && (
          <section style={{ marginBottom: 16 }}>
            <div style={{ fontWeight: 600, marginBottom: 2 }}>Custom pieces</div>
            <div style={{ fontSize: 12, color: "#e65100", marginBottom: 6 }}>
              Sold as-is. Custom policy: {advanceCustom}% advance, not returnable or exchangeable.
            </div>
            {pieces.map((p) => (
              <div key={p.id} style={{ display: "flex", gap: 10, border: "1px solid #e0d6c3", borderRadius: 8, padding: "8px 10px", marginBottom: 6, alignItems: "center" }}>
                {p.photo_url && <img src={p.photo_url} alt="" style={{ width: 56, height: 72, objectFit: "cover", borderRadius: 4 }} />}
                <div style={{ flex: 1, fontSize: 13 }}>
                  <div style={{ fontWeight: 600 }}>{p.code} · Size {p.size} · {inr(p.price)}</div>
                  <div>{pieceChoiceText(p)}</div>
                  <div><b>Customised:</b> {p.customised}</div>
                  {measurementsText(p.measurements) && <div style={{ color: "#555" }}>Measurements: {measurementsText(p.measurements)}</div>}
                  {locationName(p.location_id) && <div style={{ color: "#555" }}>At {locationName(p.location_id)}</div>}
                </div>
                <button type="button" className="oh-modal-btn save" disabled={busy} data-testid={`pick-piece-${p.id}`} onClick={() => onPickCustom(p)}>
                  Choose
                </button>
              </div>
            ))}
          </section>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="oh-modal-btn cancel" disabled={busy} onClick={onMakeToOrder} data-testid="make-to-order">
            Make to order instead
          </button>
        </div>
      </div>
    </div>
  );
}
