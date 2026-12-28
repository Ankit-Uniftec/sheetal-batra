import React from "react";
import Logo from "../../images/logo.png";
import { lineTotalOf } from "../../utils/orderLine";
import formatIndianNumber from "../../utils/formatIndianNumber";
import formatDate from "../../utils/formatDate";
import { goesWithText, sizeText } from "../../utils/catalogue/accessories";
import { SafSteps } from "../../components/saFlow/SafShell";

// ============================================================
// Order form (Release 46): the small building blocks of the store order form,
// used by the product, payment and review screens.
// Display only: the screens keep the state, prices, stock and checks.
// ============================================================

/** A card with a title, an optional hint and an action on the right. */
export function Section({ title, hint, action, children }) {
  return (
    <section className="of-card">
      <div className="of-card-head">
        <div><h2>{title}</h2>{hint && <p>{hint}</p>}</div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A card that stays closed until it is needed; the summary says what is inside. */
export function Fold({ title, summary, open, onToggle, children, testId }) {
  return (
    <section className="of-card of-fold" data-testid={testId}>
      <button type="button" className="of-fold-head" aria-expanded={open} onClick={onToggle}>
        <span><b>{title}</b>{summary && <small>{summary}</small>}</span>
        <i aria-hidden="true">{open ? "−" : "+"}</i>
      </button>
      {open && <div className="of-fold-body">{children}</div>}
    </section>
  );
}

export function Field({ label, required, children, wide }) {
  return (
    <div className={`of-field${wide ? " is-wide" : ""}`}>
      <span className="of-label">{label}{required && <em> *</em>}</span>
      {children}
    </div>
  );
}

/** One choice out of a few, all visible. */
export function Seg({ label, options, value, onChange, disabled }) {
  return (
    <div className="of-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} disabled={disabled} onClick={() => { if (value !== o.value) onChange(o.value); }}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Qty({ value, onMinus, onPlus, plusDisabled, note }) {
  return (
    <div className="of-qty">
      <button type="button" aria-label="One less" onClick={onMinus} disabled={value <= 1}>−</button>
      <b>{value}</b>
      <button type="button" aria-label="One more" onClick={onPlus} disabled={plusDisabled}>+</button>
      {note && <small>{note}</small>}
    </div>
  );
}

/** Size buttons. `counts` adds the stock under a size; `onCustom` adds the Custom size. */
export function SizeChips({ sizes = [], value, onPick, counts, customLabel, onCustom, disabled }) {
  return (
    <div className="of-sizes">
      {sizes.map((s) => (
        <button key={s} type="button" aria-pressed={value === s} disabled={disabled} onClick={() => onPick(s)}>
          {s}{counts && counts[s] !== undefined && <small>{counts[s]} left</small>}
        </button>
      ))}
      {onCustom && (
        <button type="button" aria-pressed={value === customLabel} disabled={disabled} onClick={onCustom}>{customLabel}</button>
      )}
    </div>
  );
}

const CHART_FIELDS = ["Bust", "Waist", "Hip", "Length"];
const isFilled = (v) => v !== undefined && v !== null && v !== "";

/**
 * Measurements of one garment group. A value that came from the size chart is
 * tinted; one more than 2 inches away from the chart is flagged.
 */
export function MeasureGrid({ fields, chart = {}, values = {}, onChange }) {
  if (!fields.length) return <p className="of-muted">No measurements are needed here.</p>;
  return (
    <div className="of-measures">
      {fields.map((field) => {
        const value = values?.[field];
        const std = CHART_FIELDS.includes(field) ? chart[field] : undefined;
        const compare = std !== undefined && isFilled(value);
        const far = compare && Math.abs(Number(value) - Number(std)) > 2;
        const same = compare && Number(value) === Number(std);
        return (
          <label key={field} className={`of-measure${same ? " is-chart" : ""}${far ? " is-far" : ""}`}>
            <span>{field}</span>
            <input type="number" inputMode="decimal" value={value || ""} onChange={(e) => onChange(field, e.target.value)} />
            {far && <small>Size chart: {std}"</small>}
          </label>
        );
      })}
    </div>
  );
}

export function MeasureTabs({ names, isActive, onPick }) {
  return (
    <div className="of-tabs" role="group" aria-label="Garment">
      {names.map((n) => <button key={n} type="button" aria-pressed={isActive(n)} onClick={() => onPick(n)}>{n}</button>)}
    </div>
  );
}

/** How many measurements hold a value. */
export const countMeasurements = (m) => Object.values(m || {})
  .reduce((n, g) => n + Object.values(g && typeof g === "object" ? g : {}).filter(isFilled).length, 0);

/** Customisation rows: what is done + its price. */
export function ExtraWork({ rows, onChange, addLabel = "Add another", noPrice = false }) {
  const patch = (i, p) => onChange(rows.map((r, k) => (k === i ? { ...r, ...p } : r)));
  return (
    <>
      {rows.map((r, i) => (
        <div className={`of-work${noPrice ? " is-free" : ""}`} key={i}>
          <input type="text" className="of-input" placeholder="What is changed or added" aria-label="Customisation" value={r.name} onChange={(e) => patch(i, { name: e.target.value })} />
          {!noPrice && <input type="number" className="of-input" placeholder="Price ₹" aria-label="Customisation price" inputMode="numeric" min={0} value={r.price || ""} onChange={(e) => patch(i, { price: Number(e.target.value) || 0 })} />}
          <button type="button" className="of-x" aria-label="Remove customisation" onClick={() => onChange(rows.filter((_, k) => k !== i))}>×</button>
        </div>
      ))}
      <button type="button" className="of-btn" onClick={() => onChange([...rows, { name: "", price: "" }])}>+ {addLabel}</button>
    </>
  );
}

/** Local calendar date as YYYY-MM-DD, `days` from today. */
export const dateIn = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Top bar of the order screens. `step`: index in `steps` (the client order steps unless given). */
export function FlowTop({ title, step, steps, onBack, onLogo }) {
  return (
    <header className="of-top">
      {onBack && <button type="button" className="of-back" onClick={onBack} aria-label="Back">←</button>}
      <img src={Logo} alt="Sheetal Batra" className="of-logo" onClick={onLogo} />
      <h1>{title}</h1>
      {typeof step === "number" && <div className="of-steps"><SafSteps current={step} steps={steps} /></div>}
    </header>
  );
}

/** Price of an order line: pieces plus extras. */
export const lineTotal = lineTotalOf;

/** The products of the order, short. */
export function FlowItems({ items = [], showPrices = true }) {
  return (
    <ul className="of-cart">
      {items.map((it, i) => (
        <li key={i}>
          {it.image_url ? <img src={it.image_url} alt="" /> : <span className="of-nophoto" />}
          <div>
            <b>{it.product_name}</b>
            <small>{[it.size && sizeText(it.size), `Qty ${it.quantity || 1}`, goesWithText(it)].filter(Boolean).join(" · ")}</small>
            <span className="of-cart-foot">
              <small>{it.delivery_date ? `Delivery ${formatDate(it.delivery_date)}` : ""}</small>
              {showPrices && <b>₹{formatIndianNumber(lineTotal(it))}</b>}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** A label and its value; nothing when there is no value. */
export function Fact({ label, children }) {
  return children ? <div><dt>{label}</dt><dd>{children}</dd></div> : null;
}
