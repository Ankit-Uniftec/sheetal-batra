import React, { useEffect } from "react";
import { goesWithText, topLabel } from "../../utils/catalogue/accessories";
import { LinePlace } from "../../components/StockPlace/StockPlace";
import Logo from "../../images/logo.png";
import formatIndianNumber from "../../utils/formatIndianNumber";
import formatDate from "../../utils/formatDate";
import { extrasQty } from "../../utils/orderLine";
import { lineTotal } from "./OrderFormUi";
import { storeNameOf } from "../../utils/stores";

// ============================================================
// The order as the customer checks it: large photos, every choice in plain
// words, and what there is to pay. Opened by the Preview button on the
// products and payment screens; the review screen shows the same product list.
// ============================================================

const inr = (n) => `₹${formatIndianNumber(Math.round(Number(n) || 0))}`;
const nameOf = (c) => (typeof c === "string" ? c : c?.name || "");
const hexOf = (c, hexFor) => (typeof c === "object" && c?.hex) || hexFor?.(nameOf(c)) || "";

function Garment({ label, what, colour, hexFor }) {
  const name = nameOf(colour);
  if (!what && !name) return null;
  const hex = hexOf(colour, hexFor);
  return (
    <div>
      <dt>{label}</dt>
      <dd>{what}{name && <span className="of-colour">{hex && <i style={{ background: hex }} />}{name}</span>}</dd>
    </div>
  );
}

/** { "Kurta/Choga/Kaftan": "Bust 36, Waist 30" } for the filled measurements only. */
const measureLines = (m) => Object.entries(m || {}).map(([group, fields]) => {
  const text = Object.entries(fields && typeof fields === "object" ? fields : {})
    .filter(([, v]) => v !== "" && v !== null && v !== undefined).map(([k, v]) => (k === group ? `${v}` : `${k} ${v}`)).join(", ");
  return text && [group.replace(/([a-z])([A-Z])/g, "$1 $2"), text];
}).filter(Boolean);

/** Every product of the order with all its details. `showEach` adds the price of one piece (B2B). */
export function PreviewItems({ items = [], hexFor, showPrices = true, showEach = false }) {
  return (
    <ul className="of-pv-items">
      {items.map((it, i) => {
        const work = (it.additionals || []).filter((a) => a.name?.trim());
        const lines = measureLines(it.measurements);
        return (
          <li key={it._id || i}>
            {it.image_url ? <img src={it.image_url} alt="" /> : <span className="of-nophoto">No photo</span>}
            <div>
              <div className="of-pv-name"><h3>{it.product_name}</h3>{showPrices && <b>{inr(lineTotal(it))}</b>}</div>
              <dl className="of-facts">
                <div><dt>Size</dt><dd>{it.size || "Not chosen yet"}</dd></div>
                <div><dt>Quantity</dt><dd>{it.quantity || 1}</dd></div>
                {goesWithText(it) && <div><dt>Goes with</dt><dd>{it.goes_with.name}</dd></div>}
                {it.stock_place && <div><dt>From stock</dt><dd><LinePlace item={it} /></dd></div>}
                {showEach && showPrices && <div><dt>Price each</dt><dd>{inr(it.price)}</dd></div>}
                {it.fabric && <div><dt>Fabric</dt><dd>{it.fabric}</dd></div>}
                <Garment label={topLabel(it)} what={it.top} colour={it.top ? it.top_color : null} hexFor={hexFor} />
                <Garment label="Bottom" what={it.bottom} colour={it.bottom ? it.bottom_color : null} hexFor={hexFor} />
                {it.includes_dupatta && <Garment label="Dupatta" what={it.dupatta_type || "Included"} colour={it.dupatta_color} hexFor={hexFor} />}
                {(it.extras || []).map((x, k) => (
                  <Garment key={k} label={showPrices && Number(x.price) > 0 ? `Extra, ${inr(x.price)}${extrasQty(it) > 1 ? ` × ${extrasQty(it)}` : ""}` : "Extra"} what={x.name} colour={x.color} hexFor={hexFor} />
                ))}
                <div><dt>Ready by</dt><dd>{it.delivery_date ? formatDate(it.delivery_date) : "Not chosen yet"}</dd></div>
                {it.mode_of_delivery && <div><dt>Deliver to</dt><dd>{storeNameOf(it.mode_of_delivery)}</dd></div>}
                {work.length > 0 && <div className="is-wide"><dt>Customisation</dt><dd>{work.map((a) => `${a.name.trim()}${showPrices && Number(a.price) > 0 ? ` (${inr(a.price)}, included)` : ""}`).join(", ")}</dd></div>}
                {it.worn_by && <div className="is-wide"><dt>Celebrity look</dt><dd>Worn by {it.worn_by}</dd></div>}
                {it.customised && <div className="is-wide"><dt>Customised piece</dt><dd>{it.customised}</dd></div>}
                {it.notes && <div className="is-wide"><dt>Notes</dt><dd>{it.notes}</dd></div>}
              </dl>
              {lines.length > 0 && (
                <details className="of-pv-measures">
                  <summary>Measurements (inches)</summary>
                  {lines.map(([g, t]) => <p key={g}><b>{g}</b> {t}</p>)}
                </details>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * @param {{ label: string, value: React.ReactNode, total?: boolean }[]} totals
 * @param {{ label: string, value: string }[]} [details] delivery and other facts
 */
export default function OrderPreview({ customer, items, totals = [], details = [], showPrices = true, hexFor, onClose, onConfirm }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden"; // the page behind stays where it is
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = before; };
  }, [onClose]);

  return (
    <div className="of-veil is-centre" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="of-pv" role="dialog" aria-modal="true" aria-label="Order preview">
        <header>
          <img src={Logo} alt="Sheetal Batra" />
          <div><h2>{customer ? `${customer}, please check your order` : "Please check your order"}</h2><p>Nothing is placed yet. Tell us if anything should change.</p></div>
          <button type="button" className="of-x" aria-label="Close preview" onClick={onClose}>×</button>
        </header>
        <div className="of-pv-body">
          <PreviewItems items={items} hexFor={hexFor} showPrices={showPrices} />
          {details.filter((d) => d.value).length > 0 && (
            <dl className="of-facts of-pv-details">
              {details.filter((d) => d.value).map((d) => <div key={d.label}><dt>{d.label}</dt><dd>{d.value}</dd></div>)}
            </dl>
          )}
        </div>
        <footer>
          {showPrices && totals.length > 0 && (
            <dl className="of-totals">
              {totals.map((t) => <div key={t.label} className={t.total ? "is-total" : undefined}><dt>{t.label}</dt><dd>{t.value}</dd></div>)}
            </dl>
          )}
          <button type="button" className="of-btn is-primary" autoFocus onClick={() => { onClose(); onConfirm?.(); }}>Looks right, continue</button>
        </footer>
      </div>
    </div>
  );
}
