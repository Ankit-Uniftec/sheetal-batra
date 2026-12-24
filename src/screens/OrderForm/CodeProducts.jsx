import React, { useEffect, useRef, useState } from "react";
import formatIndianNumber from "../../utils/formatIndianNumber";
import { lineTotalOf } from "../../utils/orderLine";
import { codeLines, codeOn } from "../../utils/codeScope";

const inr = (v) => `₹${formatIndianNumber(Math.round(v))}`;

/** A tick box that can also show "some of them". */
function Tick({ checked, some, ...props }) {
  const ref = useRef(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = !!some && !checked; }, [some, checked]);
  return <input ref={ref} type="checkbox" checked={checked} {...props} />;
}

/**
 * The Codes window (owner, 17 and 24 Dec 2026). One code at a time: each code is
 * a card asking which products it is for, with a tick list (all products, or
 * one by one). Only the card being worked on is open; the others are one line.
 * A new code starts on no product and opens by itself.
 * Used by the retail order form and the B2B review page (utils/codeScope.js).
 *
 * @param {boolean} open
 * @param {string} [startCode]  the code to open first
 * @param {{code: string, label: string}[]} codes  the codes on the order
 * @param {object[]} items      the order's lines
 * @param {object} skip         { CODE: [unticked line indexes] }
 * @param {(code: string, index: number) => void} onToggle
 * @param {(code: string, on: boolean) => void} onAll  put a code on every product, or take it off all
 * @param {(code: string) => void} [onRemove]  take a code off the order
 * @param {(raw: string) => Promise<boolean>|boolean} [onApply]  add a code (box shown when given)
 * @param {{byCode?: object}[]} [split]  what each code takes off each line (codeScope lines)
 * @param {{label: string, amount: number, note?: string, main?: boolean}[]} [figures]
 *   the order's own numbers for the footer, from the page behind (so both always agree)
 * @param {string[]} [notes]    e.g. the most codes allowed
 * @param {string} [problem]    why the window cannot be closed yet
 * @param {React.ReactNode} [children]  quick codes to apply (offers)
 */
export default function CodeProducts({ open, startCode, codes = [], items, skip, onToggle, onAll, onRemove, onApply, onClose, split = [], figures, notes = [], problem = "", children }) {
  const [raw, setRaw] = useState("");
  const [busy, setBusy] = useState(false);
  const [current, setCurrent] = useState(null);
  const [tried, setTried] = useState(false); // Done was tapped with a code on no product
  const names = codes.map((c) => c.code).join("|");
  const seen = useRef("");
  // Open the code just added; when the window opens, the one asked for or the first still without products.
  useEffect(() => {
    setTried(false);
    if (!open) { seen.current = ""; return; }
    const list = names ? names.split("|") : [];
    const before = seen.current ? seen.current.split("|") : [];
    seen.current = names;
    const added = list.filter((c) => !before.includes(c));
    if (!added.length) { setCurrent((c) => (c && !list.includes(c) ? list[0] || null : c)); return; }
    const empty = added.filter((c) => !codeLines(items).some(({ index }) => codeOn(skip, c, index)));
    setCurrent((!before.length && list.includes(startCode) && startCode) || empty[empty.length - 1] || added[added.length - 1]);
  }, [open, names]); // eslint-disable-line react-hooks/exhaustive-deps
  const lines = codeLines(items);
  const emptyCode = codes.find((c) => !lines.some(({ index }) => codeOn(skip, c.code, index)))?.code;
  const problemCode = emptyCode || codes.find((c) => problem.startsWith(c.code))?.code;
  // A code just added is not a mistake yet: say it is missing products only when Done is tapped.
  const showProblem = problem && (!emptyCode || tried) ? problem : "";
  const done = () => {
    if (problem) { setTried(true); if (problemCode) setCurrent(problemCode); }
    onClose();
  };
  const doneRef = useRef(done);
  doneRef.current = done;
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === "Escape") doneRef.current(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  if (!open) return null;

  const total = lines.reduce((s, { index }) => s + Object.values(split[index]?.byCode || {}).reduce((a, v) => a + (Number(v) || 0), 0), 0);
  const apply = async (e) => {
    e.preventDefault();
    if (!raw.trim() || busy) return;
    setBusy(true);
    try { if (await onApply(raw)) setRaw(""); } finally { setBusy(false); }
  };
  return (
    <div className="of-veil" onMouseDown={(e) => { if (e.target === e.currentTarget) done(); }}>
      <div className="of-drawer of-code-drawer" role="dialog" aria-modal="true" aria-label="Collector codes">
        <div className="of-drawer-head">
          <div><h2>Collector codes</h2><small>Add a code, then tick its products</small></div>
        </div>
        <div className="of-drawer-body">
          {onApply && (
            <form className="of-code-add" onSubmit={apply}>
              <input type="text" className="of-input" aria-label="Code" placeholder="Enter a code, e.g. SBBIRTHDAY" autoFocus value={raw}
                onChange={(e) => setRaw(e.target.value.toUpperCase())} autoCapitalize="characters" />
              <button type="submit" className="of-btn is-strong" disabled={!raw.trim() || busy}>{busy ? "Checking" : "Apply"}</button>
            </form>
          )}
          {notes.filter(Boolean).map((n) => <p className="of-code-note" key={n}>{n}</p>)}
          {children}

          <div className="of-code-cards">
            {codes.map((c) => {
              const on = lines.filter(({ index }) => codeOn(skip, c.code, index));
              const all = on.length === lines.length;
              const off = lines.reduce((s, { index }) => s + (Number(split[index]?.byCode?.[c.code]) || 0), 0);
              const isOpen = current === c.code;
              const where = !on.length ? "Choose products" : lines.length === 1 ? "On this product" : all ? "All products" : `${on.length} of ${lines.length} products`;
              return (
                <section key={c.code} className={`of-code-card${isOpen ? " is-open" : ""}`}>
                  <header>
                    <button type="button" className="of-code-open" aria-expanded={isOpen} aria-label={`Products for ${c.code}`} onClick={() => setCurrent(isOpen ? null : c.code)}>
                      <span><b>{c.code}</b><small>{c.label.replace(`${c.code} · `, "")}</small></span>
                      <span className="of-code-sum"><b>{off > 0 ? `− ${inr(off)}` : ""}</b><small className={on.length ? "" : "is-empty"}>{where}</small></span>
                      <i aria-hidden="true" />
                    </button>
                    {onRemove && <button type="button" className="of-code-x" aria-label={`Remove ${c.code}`} onClick={() => onRemove(c.code)}>×</button>}
                  </header>
                  {showProblem && problemCode === c.code && <p className="of-code-problem" role="alert">{showProblem}</p>}
                  {isOpen && (
                    <div className="of-code-list" role="group" aria-label={`Which products is ${c.code} for?`}>
                      {lines.length > 1 && (
                        <label className="is-all">
                          <Tick checked={all} some={on.length > 0} aria-label={`${c.code} on all products`} onChange={() => onAll(c.code, !all)} />
                          <b>All products</b>
                        </label>
                      )}
                      {lines.map(({ it, index }) => {
                        const ticked = codeOn(skip, c.code, index);
                        const mine = Number(split[index]?.byCode?.[c.code]) || 0;
                        const others = codes.filter((x) => x.code !== c.code && codeOn(skip, x.code, index)).map((x) => x.code);
                        return (
                          <label key={index} className={ticked ? "is-on" : ""}>
                            <Tick checked={ticked} aria-label={`${c.code} on ${it.product_name || "product"}`} onChange={() => onToggle(c.code, index)} />
                            {it.image_url ? <img src={it.image_url} alt="" /> : <span className="of-nophoto" />}
                            <span className="of-code-what">
                              <b title={it.product_name}>{it.product_name || "Product"}</b>
                              <small>{[it.size && `Size ${it.size}`, `Qty ${it.quantity || 1}`, others.length && `${ticked ? "also " : ""}has ${others.join(", ")}`].filter(Boolean).join(" · ")}</small>
                            </span>
                            <em>{inr(lineTotalOf(it))}{ticked && mine > 0 && <small>− {inr(mine)}</small>}</em>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
          {codes.length === 0 && <p className="of-muted">Add a code above, then tick the products it is for.</p>}
        </div>
        <div className="of-code-foot">
          <dl aria-label="Order amounts">
            {(figures || [{ label: "Total discount", amount: total, main: true }]).map((f) => (
              <div key={f.label} className={f.main ? "is-main" : ""}>
                <dt>{f.label}</dt>
                <dd>{inr(f.amount)}</dd>
                {f.note && <small>{f.note}</small>}
              </div>
            ))}
          </dl>
          <button type="button" className="of-btn is-primary" onClick={done}>Done</button>
        </div>
      </div>
    </div>
  );
}

/** "4.2% of the order", for the discount in the footer. */
export const shareNote = (part, whole) => (part > 0 && whole > 0 ? `${Math.round((part / whole) * 1000) / 10}% of the order` : "");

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
