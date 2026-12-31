import React, { useEffect, useMemo, useRef, useState } from "react";
import { matchesSearch } from "../../utils/searchText";

// The dropdown of the order screens (store and B2B). An option may also carry
// `search` (hidden search words), `hex`, `image`, `note`, `meta` and `badge`.
/**
 * Generic Searchable Select (no external libs)
 * - Keyboard: ↑/↓ to move, Enter to select, Esc to close
 * - Click outside closes menu
 * - Works with arrays of primitives or {label, value}
 * - emptyHint(query): what to say when nothing matches
 */
export function SearchableSelect({
  options,
  value,
  onChange,
  placeholder = "Select…",
  disabled = false,
  className = "",
  emptyHint,
}) {
  const normalized = useMemo(() => {
    return (options || []).map((o) =>
      typeof o === "object" && o !== null && "label" in o && "value" in o
        ? o
        : { label: String(o), value: o }
    );
  }, [options]);

  const current = useMemo(
    () => normalized.find((o) => String(o.value) === String(value)) || null,
    [normalized, value]
  );

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [focusIdx, setFocusIdx] = useState(-1);
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  // Every word typed must be in the name, the SKU or the other search words, in
  // any order ("sku1234" finds SKU-1234). Name matches come first. A very long
  // list (products) shows its first 60 matches; typing narrows it.
  const matches = useMemo(() => {
    if (!open || !query.trim()) return normalized;
    const found = normalized.filter((o) => matchesSearch([o.label, o.search], query));
    const byName = found.filter((o) => matchesSearch(o.label, query));
    return byName.length && byName.length < found.length ? [...byName, ...found.filter((o) => !byName.includes(o))] : found;
  }, [normalized, query, open]);
  const filtered = useMemo(() => (matches.length > 200 ? matches.slice(0, 60) : matches), [matches]);

  useEffect(() => {
    // Sync query from selected value ONLY when dropdown is closed
    if (!open) {
      if (!value) {
        setQuery("");
      } else if (current) {
        setQuery(current.label);
      }
    }
  }, [value, current, open]);


  useEffect(() => {
    const onDoc = (e) => {
      if (!rootRef.current) return;
      if (!rootRef.current.contains(e.target)) {
        setOpen(false);
        setFocusIdx(-1);
        // When closing by clicking outside, if a value is selected, ensure query reflects its label
        if (current) {
          setQuery(current.label);
        }
      }
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [current]);

  useEffect(() => {
    if (!open || !listRef.current || focusIdx < 0) return;
    const el = listRef.current.querySelector(`[data-idx="${focusIdx}"]`);
    if (el && el.scrollIntoView) el.scrollIntoView({ block: "nearest" });
  }, [focusIdx, open]);

  const handleSelect = (opt) => {
    onChange(opt?.value ?? "");
    setOpen(false);
    setQuery(opt?.label ?? ""); // Set query to the selected label
    setFocusIdx(-1);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const handleKeyDown = (e) => {
    if (!open && (e.key === "ArrowDown" || e.key === "Enter")) {
      setOpen(true);
      setFocusIdx(0);
      // If opening with keyboard and a value is selected, clear query for new search
      if (current) {
        setQuery("");
      }
      return;
    }
    if (!open) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setFocusIdx((i) => Math.min((filtered.length || 1) - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setFocusIdx((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const opt = filtered[focusIdx];
      if (opt) handleSelect(opt);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      setFocusIdx(-1);
      // When closing with Escape, if a value is selected, ensure query reflects its label
      if (current) {
        setQuery(current.label);
      }
    }
  };

  const clear = (e) => {
    e.stopPropagation();
    onChange("");
    setQuery(""); // Clear the query when clearing the selection
    inputRef.current?.focus();
  };

  return (
    <div
      ref={rootRef}
      className={`ss-root ${disabled ? "ss-disabled" : ""} ${className}`}
    >
      <div
        className={`ss-control ${open ? "ss-open" : ""}`}
        onMouseDown={(e) => {
          e.preventDefault();     // ⛔ stops blur
          e.stopPropagation();    // ⛔ stops document close

          if (disabled) return;

          setOpen(true);
          setFocusIdx(-1);

          requestAnimationFrame(() => inputRef.current?.focus());
        }}
      >

        {current?.hex && !open && <i className="ss-dot" style={{ background: current.hex }} />}
        <input
          ref={inputRef}
          className="ss-input"
          placeholder={placeholder}
          value={query} /* Always bind to query for typing */
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
            setFocusIdx(0);
          }}
          onFocus={() => {
            // When input is focused, if a value is selected, clear query for new search
            if (current && query === current.label) {
              setQuery("");
            }
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          disabled={disabled}
        />
        {current && (
          <button className="ss-clear" title="Clear" onClick={clear}>
            ×
          </button>
        )}
        {/* <span className="ss-caret">▾</span> */}
      </div>

      {open && (
        <div className="ss-menu" role="listbox">
          {filtered.length === 0 ? (
            <div className="ss-empty">{(query.trim() && emptyHint?.(query)) || "No matches"}</div>
          ) : (
            <ul ref={listRef} className="ss-list">
              {filtered.map((opt, idx) => {
                const selected = String(opt.value) === String(value);
                const focused = idx === focusIdx;
                return (
                  <li
                    key={String(opt.value)}
                    data-idx={idx}
                    className={`ss-option ${selected ? "is-selected" : ""} ${focused ? "is-focused" : ""
                      }`}
                    onMouseEnter={() => setFocusIdx(idx)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSelect(opt)}
                    role="option"
                    aria-selected={selected}
                  >
                    <div
                      style={{ display: "flex", alignItems: "center", gap: 8 }}
                    >
                      {opt.hex && (
                        <div
                          style={{
                            width: "14px",
                            height: "14px",
                            borderRadius: "50%",
                            backgroundColor: opt.hex,
                            border: "1px solid #ccc",
                          }}
                        />
                      )}
                      {opt.image !== undefined && (opt.image
                        ? <img className="ss-photo" src={opt.image} alt="" loading="lazy" />
                        : <span className="ss-photo" />)}
                      <span className="ss-name">{opt.label}{opt.note && <small>{opt.note}</small>}</span>
                      {opt.meta && <b className="ss-meta">{opt.meta}</b>}
                      {opt.badge && <span className="pf-opt-badge">{opt.badge}</span>}
                    </div>
                  </li>
                );
              })}
              {matches.length > filtered.length && <li className="ss-more">{matches.length - filtered.length} more. Keep typing to narrow the list.</li>}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
