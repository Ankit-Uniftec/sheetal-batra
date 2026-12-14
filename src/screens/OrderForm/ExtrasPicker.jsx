import React from "react";
import formatIndianNumber from "../../utils/formatIndianNumber";
import { SearchableSelect } from "../../components/SearchableSelect";

// ============================================================
// Extras, in place: each extra the product is sold with is a button, one tap adds it in the outfit's
// colour. The colour can be changed on its row; a second tap adds another one.
// ============================================================
const NONE = { name: "", hex: "" };

export default function ExtrasPicker({ all = [], value = [], onChange, colours = [], defaultColour, disabled, needed = "" }) {
  const add = (x) => onChange([...value, { name: x.name, color: defaultColour?.name ? defaultColour : NONE, price: Number(x.price) || 0 }]);
  const options = colours.map((c) => ({ label: c.name, value: c.name, hex: c.hex }));
  if (disabled && !value.length) return null;
  return (
    <div className="of-xp">
      {!disabled && !all.length && !value.length && <p className="of-muted">This product has no extras.</p>}
      {!disabled && needed && <p className="of-note" role="status"><span>This outfit is sold with <b>{needed}</b>. Tap it to add it.</span></p>}
      {!disabled && all.length > 0 && (
        <div className="of-xp-all" role="group" aria-label="Add extras">
          {all.map((x) => {
            const n = value.filter((v) => v.name === x.name).length;
            return (
              <button key={x.name} type="button" className={n ? "is-on" : undefined} onClick={() => add(x)} aria-label={`Add ${x.name.trim()}`}>
                <span>{x.name.trim()}{n > 1 ? ` ×${n}` : ""}</span>
                <small>{Number(x.price) > 0 ? `₹${formatIndianNumber(x.price)}` : "No charge"}</small>
              </button>
            );
          })}
        </div>
      )}
      {value.map((x, i) => (
        <div className="of-xp-row" key={`${x.name}-${i}`}>
          <span><b>{x.name.trim()}</b>{Number(x.price) > 0 && <small>₹{formatIndianNumber(x.price)}</small>}</span>
          <SearchableSelect options={options} value={x.color?.name || ""} placeholder="Choose colour" disabled={disabled}
            onChange={(n) => onChange(value.map((y, k) => (k === i ? { ...y, color: colours.find((c) => c.name === n) || NONE } : y)))} />
          {!disabled && <button type="button" className="of-x" aria-label={`Remove ${x.name.trim()}`} onClick={() => onChange(value.filter((_, k) => k !== i))}>×</button>}
        </div>
      ))}
    </div>
  );
}

/** The first extra without a colour, or null. */
export const extraWithoutColour = (list) => (list || []).find((x) => !x.color?.name) || null;
