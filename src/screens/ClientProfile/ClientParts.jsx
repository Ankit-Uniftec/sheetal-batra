import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { Loading } from "../OrderView/OrderBits";

// ============================================================
// Pieces every tab of the client profile shares: filters kept in the address
// (so opening an order and going back keeps them), the search / filters /
// export bar, the filters panel and a table that opens a row.
// ============================================================

/** `keys`: { name: address parameter }. Changing one never leaves the page. */
export function useUrlFilters(keys, extra = []) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const all = Object.values(keys);
  const values = useMemo(() => Object.fromEntries(Object.entries(keys).map(([k, p]) => [k, params.get(p) || ""])), [params]); // eslint-disable-line react-hooks/exhaustive-deps
  const write = useCallback((change) => setParams((prev) => { const p = new URLSearchParams(prev); change(p); return p; }, { replace: true, state: location.state }), [setParams, location.state]);
  const set = (k, v) => write((p) => { if (v) p.set(keys[k], v); else p.delete(keys[k]); });
  const clear = () => write((p) => [...all.filter((x) => x !== keys.q), ...extra].forEach((x) => p.delete(x)));
  return { values, set, clear };
}

export function FilterPanel({ title = "Filters", onClose, onClear, footer, children }) {
  useEffect(() => {
    const key = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="of-veil" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="of-drawer cp-filters" role="dialog" aria-modal="true" aria-label={title}>
        <div className="of-drawer-head"><h2>{title}</h2><button type="button" className="of-x" aria-label="Close" onClick={onClose}>✕</button></div>
        <div className="of-drawer-body">{children}</div>
        <div className="cp-filters-foot">
          <button type="button" className="of-btn" onClick={onClear}>Clear filters</button>
          <button type="button" className="of-btn is-primary" onClick={onClose}>{footer}</button>
        </div>
      </div>
    </div>
  );
}

/** One question of the filters panel. Not shown when there is nothing to choose between. */
export function Choice({ label, options, value, onChange, always = false }) {
  const list = options.map((o) => (typeof o === "string" ? { value: o, label: o } : o));
  if (!always && !value && list.length < 2) return null;
  return (
    <div className="cp-choice" role="group" aria-label={label}>
      <h3>{label}</h3>
      <div>{list.map((o) => (
        <button key={o.value} type="button" className="cp-chip" aria-pressed={value === o.value} onClick={() => onChange(value === o.value ? "" : o.value)}>{o.label}</button>
      ))}</div>
    </div>
  );
}

/** Search, Filters and Export, then what is filtered (tap one to remove it). */
export function Toolbar({ q, onSearch, placeholder, active = [], onFilters, onClear, onExport, exportDisabled }) {
  return (
    <div className="cp-toolbar">
      <div className="cp-tools">
        {onSearch && <input type="search" className="of-input" placeholder={placeholder} aria-label={placeholder} value={q} onChange={(e) => onSearch(e.target.value)} />}
        {onFilters && <button type="button" className={`of-btn${active.length ? " is-strong" : ""}`} onClick={onFilters}>Filters{active.length > 0 && <i className="cp-n">{active.length}</i>}</button>}
        {onExport && <button type="button" className="of-btn" onClick={onExport} disabled={exportDisabled}>Export CSV</button>}
      </div>
      {active.length > 0 && (
        <div className="cp-active">
          {active.map((a) => <button key={a.key} type="button" className="cp-chip" aria-pressed="true" onClick={a.remove} aria-label={`Remove filter ${a.label}`}>{a.label}<span aria-hidden="true">✕</span></button>)}
          <button type="button" className="cp-link" onClick={onClear}>Clear all</button>
        </div>
      )}
    </div>
  );
}

/** A plain table; rows with something behind them open it. */
export function Rows({ columns, rows, onRow, canOpen = () => true, empty }) {
  const [all, setAll] = useState(false);
  if (!rows.length) return <p className="of-muted cp-none">{empty}</p>;
  const shown = all ? rows : rows.slice(0, 15);
  return (
    <>
      <div className="cp-table">
        <table>
          <thead><tr>{columns.map((c) => <th key={c.key} className={`${c.right ? "is-right" : ""}${c.hide ? " cp-hide" : ""}`}>{c.label}</th>)}</tr></thead>
          <tbody>
            {shown.map((r) => {
              const open = onRow && canOpen(r) ? () => onRow(r) : null;
              return (
                <tr key={r.id} className={open ? "is-link" : undefined} tabIndex={open ? 0 : undefined} onClick={open || undefined} onKeyDown={open ? (e) => { if (e.key === "Enter") open(); } : undefined}>
                  {columns.map((c) => <td key={c.key} className={`${c.right ? "is-right" : ""}${c.hide ? " cp-hide" : ""}`}>{c.render(r)}</td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > 15 && <button type="button" className="cp-link cp-all" onClick={() => setAll((v) => !v)}>{all ? "Show fewer" : `Show all ${rows.length}`}</button>}
    </>
  );
}

export const Two = ({ a, b }) => <span className="cp-two"><b>{a}</b>{b && <small>{b}</small>}</span>;

/** A tab whose data is still being read, or could not be. */
export function Waiting({ value, what }) {
  if (value === undefined) return <section className="of-card"><Loading text={`Loading ${what}`} /></section>;
  return <section className="of-card ov-empty"><p>The {what} could not be loaded. Please refresh the page.</p></section>;
}
