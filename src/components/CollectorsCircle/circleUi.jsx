import React, { useEffect } from "react";
import { createPortal } from "react-dom";
import formatIndianNumber from "../../utils/formatIndianNumber";

// Small shared pieces for the Collectors Circle screens (brand style).

export const inr = (v) => `₹${formatIndianNumber(Math.round(Number(v) || 0))}`;

export function Dots({ label = "Loading" }) {
  return <span className="cc-dots" role="status" aria-label={label}><i /><i /><i /></span>;
}

/** Label with a hover / tap definition card (no icon, no underline). */
export function Def({ text, children }) {
  return <span className="cc-def" tabIndex={0} data-def={text}>{children}</span>;
}

/** State pill in the warm brand colours. tone: done | progress | wait | vendor | problem | muted */
export function Pill({ tone = "wait", children }) {
  return <span className={`cc-pill is-${tone}`}>{tone === "done" && <b aria-hidden="true">✓ </b>}{children}</span>;
}

/** Right-hand side panel, portaled to <body>. */
export function SidePanel({ title, sub, onClose, width = 980, children, actions }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [onClose]);
  return createPortal(
    <div className="cc-layer" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className="cc-panel" role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : "Details"} style={{ width: `min(${width}px, 100vw)` }}>
        <header className="cc-panel-head">
          <div className="cc-panel-title">
            <h3>{title}</h3>
            {sub && <div className="cc-panel-sub">{sub}</div>}
          </div>
          <div className="cc-panel-actions">
            {actions}
            <button type="button" className="cc-x" onClick={onClose} aria-label="Close">×</button>
          </div>
        </header>
        <div className="cc-panel-body">{children}</div>
      </aside>
    </div>,
    document.body
  );
}

/** Filters side drawer: a list of { label, node } groups. */
export function FiltersDrawer({ open, onClose, onClear, count, shown, total, children }) {
  if (!open) return null;
  return (
    <SidePanel title="Filters" sub={`${shown.toLocaleString("en-IN")} of ${total.toLocaleString("en-IN")}`} onClose={onClose} width={420}>
      <div className="cc-filters">{children}</div>
      <div className="cc-filters-foot">
        <button type="button" className="cc-btn" onClick={onClear} disabled={!count}>Clear all</button>
        <button type="button" className="cc-btn is-dark" onClick={onClose}>Show results</button>
      </div>
    </SidePanel>
  );
}

export function FilterGroup({ label, children }) {
  return <div className="cc-fgroup"><div className="cc-flabel">{label}</div><div className="cc-fbody">{children}</div></div>;
}

/** Chip choices (single select; click again to clear). */
export function Chips({ value, onChange, options }) {
  return (
    <div className="cc-chips">
      {options.map((o) => (
        <button key={o.value} type="button" className={`cc-chip${value === o.value ? " is-on" : ""}`} aria-pressed={value === o.value}
          onClick={() => onChange(value === o.value ? "" : o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

/** Standard toolbar: search · Filters (count) · Export CSV, plus extra nodes. */
export function ListTools({ q, setQ, placeholder, filterCount, onFilters, onExport, canExport, children }) {
  return (
    <div className="cc-tools">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      {children}
      {onFilters && (
        <button type="button" className={`cc-btn${filterCount ? " is-on" : ""}`} onClick={onFilters}>
          Filters{filterCount ? ` · ${filterCount}` : ""}
        </button>
      )}
      {onExport && <button type="button" className="cc-btn" onClick={onExport} disabled={!canExport}>Export CSV</button>}
    </div>
  );
}

export function Pager({ page, pages, setPage }) {
  if (pages <= 1) return null;
  return (
    <div className="cc-pager">
      <button type="button" className="cc-btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
      <span>Page {page} of {pages}</span>
      <button type="button" className="cc-btn" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
    </div>
  );
}

/** Date range: two date inputs. */
export function DateRange({ from, to, setFrom, setTo }) {
  return (
    <div className="cc-range">
      <label><span>From</span><input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
      <label><span>To</span><input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
    </div>
  );
}

export const isoDay = (d) => {
  const x = new Date(d); const p = (n) => String(n).padStart(2, "0");
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`;
};
