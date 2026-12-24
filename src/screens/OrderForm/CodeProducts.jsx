import React, { useState } from "react";
import formatIndianNumber from "../../utils/formatIndianNumber";
import { lineTotalOf } from "../../utils/orderLine";
import { codeLines, codeOn } from "../../utils/codeScope";

/**
 * The Codes window (owner, 17 Dec 2026): type a code, choose its products,
 * add more codes, all in one place. Each product shows a button per code, so a
 * product can have one code, several, or none. A new code starts on no product.
 * Used by the retail order form and the B2B review page (utils/codeScope.js).
 *
 * @param {boolean} open
 * @param {{code: string, label: string}[]} codes  the codes on the order
 * @param {object[]} items      the order's lines
 * @param {object} skip         { CODE: [unticked line indexes] }
 * @param {(code: string, index: number) => void} onToggle
 * @param {(code: string, on: boolean) => void} [onAll]  put a code on every product, or take it off all
 * @param {(code: string) => void} [onRemove]  take a code off the order
 * @param {(raw: string) => Promise<boolean>|boolean} [onApply]  add a code (box shown when given)
 * @param {number[]} [lineOff]  ₹ off each line now, to show next to it
 * @param {string[]} [notes]    e.g. a minimum spend still missing
 * @param {string} [problem]    why the window cannot be closed yet
 * @param {React.ReactNode} [children]  quick codes to apply (offers)
 */
export default function CodeProducts({ open, codes = [], items, skip, onToggle, onAll, onRemove, onApply, onClose, lineOff = [], notes = [], problem = "", children }) {
  const [raw, setRaw] = useState("");
  const [busy, setBusy] = useState(false);
  if (!open) return null;
  const lines = codeLines(items);
  const isOnAll = (code) => lines.every(({ index }) => codeOn(skip, code, index));
  const apply = async (e) => {
    e.preventDefault();
    if (!raw.trim() || busy) return;
    setBusy(true);
    try { if (await onApply(raw)) setRaw(""); } finally { setBusy(false); }
  };
  return (
    <div className="of-veil" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="of-drawer of-code-drawer" role="dialog" aria-modal="true" aria-label="Collector codes">
        <div className="of-drawer-head">
          <div><h2>Collector codes</h2><small>Choose the products for each code</small></div>
          <button type="button" className="of-btn is-primary" onClick={onClose}>Done</button>
        </div>
        <div className="of-drawer-body">
          {onApply && (
            <form className="of-code-add" onSubmit={apply}>
              <input type="text" className="of-input" aria-label="Code" placeholder="Enter a code, e.g. SBBIRTHDAY" autoFocus value={raw}
                onChange={(e) => setRaw(e.target.value.toUpperCase())} autoCapitalize="characters" />
              <button type="submit" className="of-btn is-strong" disabled={!raw.trim() || busy}>{busy ? "Checking" : "Apply"}</button>
            </form>
          )}
          {children}

          {codes.length > 0 && (
            <div className="of-extras of-code-pills">
              {codes.map((c) => (
                <span className="of-chip" key={c.code}>
                  {c.label}
                  {onAll && lines.length > 1 && (
                    <button type="button" className="of-code-all" aria-pressed={isOnAll(c.code)} aria-label={`${c.code} on all products`} onClick={() => onAll(c.code, !isOnAll(c.code))}>
                      {isOnAll(c.code) ? "✓ " : ""}All products
                    </button>
                  )}
                  {onRemove && <button type="button" aria-label={`Remove ${c.code}`} onClick={() => onRemove(c.code)}>×</button>}
                </span>
              ))}
            </div>
          )}

          {codes.length === 0 ? <p className="of-muted">Add a code above, then choose the products it is for.</p> : (
            <>
              <p className="of-muted">Tap a code under a product to put it on that product. Tap again to take it off.</p>
              <ul className="of-code-lines">
                {lines.map(({ it, index }) => {
                  const off = Number(lineOff[index]) || 0;
                  return (
                    <li key={index} className={codes.some((c) => codeOn(skip, c.code, index)) ? "is-on" : ""}>
                      {it.image_url ? <img src={it.image_url} alt="" /> : <span className="of-nophoto" />}
                      <div className="of-code-line">
                        <div className="of-code-line-head">
                          <span>
                            <b>{it.product_name || "Product"}</b>
                            <small>{[it.size && `Size ${it.size}`, `Qty ${it.quantity || 1}`].filter(Boolean).join(" · ")}</small>
                          </span>
                          <em>
                            ₹{formatIndianNumber(lineTotalOf(it))}
                            {off > 0 && <small>− ₹{formatIndianNumber(Math.round(off))}</small>}
                          </em>
                        </div>
                        <div className="of-code-toggles">
                          {codes.map((c) => (
                            <button key={c.code} type="button" aria-pressed={codeOn(skip, c.code, index)}
                              aria-label={`${c.code} on ${it.product_name || "product"}`} onClick={() => onToggle(c.code, index)}>
                              {codeOn(skip, c.code, index) ? "✓ " : "+ "}{c.code}
                            </button>
                          ))}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {notes.filter(Boolean).map((n) => <p className="of-note" key={n}>{n}</p>)}
          {problem && <p className="of-code-problem" role="alert">{problem}</p>}
        </div>
      </div>
    </div>
  );
}

/** Every line unticked: a code just added starts on no product. */
export const noLines = (items) => codeLines(items).map(({ index }) => index);

/**
 * What still stops the codes being finished: a code on no product, or a flat
 * code below its minimum on the products it is on. "" when all is well.
 */
export function codesProblem(items, codes, skip, flat, flatBase) {
  const lines = codeLines(items);
  const empty = codes.find((c) => !lines.some(({ index }) => codeOn(skip, c.code, index)));
  if (empty) return `Choose at least one product for ${empty.code}, or remove the code.`;
  if (flat && flat.minSpend > 0 && flatBase < flat.minSpend) {
    return `${flat.code} needs ₹${formatIndianNumber(flat.minSpend)} of products it is on (now ₹${formatIndianNumber(flatBase)}). Put it on more products, or remove it.`;
  }
  return "";
}
