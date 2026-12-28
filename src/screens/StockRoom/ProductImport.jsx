import React, { useEffect, useMemo, useRef, useState } from "react";
import { FormModal, Badge, Seg } from "./StockRoomUi";
import { FormSection, PField, DropZone } from "./ProductFormUi";
import { loadAllSkus, placeStock, newRequestId, checkStockRoomLogin, setProductCollections } from "./stockRoomData";
import { parseCsv, buildCsv, downloadCsv } from "../../components/AddProduct/csvHelpers";
import { formatUnits, formatInr, sizeLabel, sortSizes, TYPE_CUSTOM, TYPE_LXRTS } from "./stockRoomModel";
import { DESIGN_COLUMNS, DESIGN_TEMPLATE_ROWS, designGuideRows, readDesignFile, optionIndex } from "./designCsv";
import { loadDesignOptions, loadOptionValuesWithAliases, saveDesign, setDesignOnSale } from "../../utils/catalogue/designData";

// ============================================================
// Stock Room — CSV imports.
//
//   products  new designs (11 Dec 2026; the old-product import was here),
//             one row per design colour — rules in designCsv.js.
//   opening   place unassigned stock into locations in bulk. The template is
//             pre-filled with every design and size that still has
//             unassigned units — only the location needs filling in.
// ============================================================

const OPENING_COLUMNS = ["sku_id", "design", "size", "unassigned_now", "location", "units"];

// ---------------- designs (11 Dec 2026: Add product makes designs) ----------------

function DesignsImport({ view, user, onDone, setError, setSubmit }) {
  const [file, setFile] = useState(null);
  const [checked, setChecked] = useState(null);
  const [checking, setChecking] = useState(false);

  const check = async (f) => {
    setFile(f);
    setChecked(null);
    setError("");
    setChecking(true);
    try {
      const parsed = parseCsv(f.text);
      const [optionRows, formOpts, skus] = await Promise.all([loadOptionValuesWithAliases(), loadDesignOptions(), loadAllSkus()]);
      const res = readDesignFile(parsed, {
        options: optionIndex([...optionRows, ...formOpts.lists.extra.map((value) => ({ kind: "extra", value }))]),
        colours: formOpts.colors.map((c) => c.name),
        designNames: formOpts.designNames,
        skus,
        collections: view.ledger?.collections || [],
        tags: view.tags,
      });
      if (res.fileErrors.length) throw new Error(res.fileErrors[0]);
      setChecked(res.designs);
    } catch (e) {
      setError(e.message);
    } finally {
      setChecking(false);
    }
  };

  const valid = (checked || []).filter((d) => !d.errors.length);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setSubmit({
    label: valid.length ? `Import ${valid.length} Design${valid.length === 1 ? "" : "s"}` : "Import Designs",
    disabled: !valid.length,
    run: async () => {
      await checkStockRoomLogin(user?.email);
      const saved = [];
      const failed = [];
      for (const d of valid) {
        try {
          const r = await saveDesign(d.draft, user?.email);
          if (d.onSale) await setDesignOnSale(r.id, true);
          if (d.collectionIds.length && view.ledger?.installed) await setProductCollections(r.id, d.collectionIds, []);
          saved.push(`${d.name} (${r.sku})`);
        } catch (e) {
          failed.push(`${d.name}: ${e.message}`);
        }
      }
      onDone({
        text: `${saved.length} design${saved.length === 1 ? "" : "s"} imported${saved.length ? `: ${saved.slice(0, 4).join(", ")}${saved.length > 4 ? "…" : ""}` : ""}.${failed.length ? ` ${failed.length} failed: ${failed.slice(0, 3).join("; ")}` : ""}`,
        tone: failed.length ? "crit" : "ok",
      });
    },
  }));

  const template = () => buildCsv(DESIGN_COLUMNS, [...DESIGN_TEMPLATE_ROWS, ...designGuideRows()]);

  return (
    <>
      <FormSection title="Choose File"
        note="One row per colour of a design. Values must match the design form's lists exactly; nothing is created or guessed. The template ends with a short guide (lines starting with #), ignored on upload." />
      <PField label="CSV File"
        actions={(
          <>
            <button type="button" className="sr-linkbtn" onClick={() => check({ name: "example.csv", size: 0, text: template() })}>Try the Example</button>
            <button type="button" className="sr-linkbtn" onClick={() => downloadCsv("designs-template.csv", template())}>Download Template</button>
          </>
        )}
        help="New designs only, numbered automatically. Saved as drafts unless on_sale is yes. Change an existing design in its form.">
        <DropZone file={file} rows={checked ? checked.length : null} onFile={check} onClear={() => { setFile(null); setChecked(null); setError(""); }} />
      </PField>
      {checking && <p className="sr-help">Checking the file…</p>}
      {checked && (
        <PField label="Preview" actions={<span className="sr-help" style={{ marginTop: 0 }}>{valid.length} of {checked.length} designs will import</span>}>
          <div className="sr-grid-scroll" style={{ maxHeight: 420, overflowY: "auto" }}>
            <table className="sr-grid-table">
              <thead><tr><th>Rows</th><th>Design</th><th>Colours</th><th>Combinations</th><th>Sizes</th><th className="n">From</th><th>Status</th></tr></thead>
              <tbody>
                {checked.map((d) => (
                  <tr key={d.key} className={d.errors.length ? "is-off" : undefined}>
                    <td className="sr-g-size">{d.rows.length > 1 ? `${d.rows[0]}–${d.rows[d.rows.length - 1]}` : d.rows[0]}</td>
                    <td>{d.name || <span className="sr-muted">no name</span>}{d.onSale ? " · on sale" : " · draft"}</td>
                    <td>{d.draft?.colours.map((c) => c.colour).join(", ") || "—"}</td>
                    <td>{d.draft ? `${d.combos} on` : "—"}</td>
                    <td>{d.draft?.sizes.join(" ") || "—"}</td>
                    <td className="n">{d.draft && Number(d.draft.basePrice) > 0 ? formatInr(d.draft.basePrice) : "—"}</td>
                    <td style={{ whiteSpace: "normal" }}>
                      {d.errors.length
                        ? <><Badge tone="crit">{d.errors.length} to fix</Badge> <span className="sr-help" style={{ display: "block" }}>{d.errors.join(" · ")}</span></>
                        : <><Badge tone="ok">Ready</Badge>{d.notes.length > 0 && <span className="sr-help" style={{ display: "block" }}>{d.notes.join(" · ")}</span>}</>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </PField>
      )}
    </>
  );
}

// ---------------- opening stock by location ----------------

function OpeningImport({ view, onDone, setError, setSubmit }) {
  const ledger = view.ledger;
  const [file, setFile] = useState(null);
  const [checked, setChecked] = useState(null);

  // A design's combinations can share the design's SKU: then the design column (as in the template) tells them apart.
  const bySku = useMemo(() => {
    const map = {};
    view.tracked.forEach((r) => { if (r.product.sku_id) (map[String(r.product.sku_id).trim().toUpperCase()] || (map[String(r.product.sku_id).trim().toUpperCase()] = [])).push(r); });
    return map;
  }, [view.tracked]);
  const findRow = (raw) => {
    const list = bySku[String(raw.sku_id || "").trim().toUpperCase()] || [];
    if (list.length <= 1) return { row: list[0] || null };
    const name = String(raw.design || "").trim().toLowerCase();
    const hit = list.find((r) => r.product.name.trim().toLowerCase() === name);
    return hit ? { row: hit } : { row: null, shared: list.length };
  };
  const locationByName = useMemo(() => {
    const map = {};
    ledger.locations.forEach((l) => { map[l.name.trim().toLowerCase()] = l; });
    return map;
  }, [ledger.locations]);

  const downloadTemplate = () => {
    const rows = [];
    view.tracked.forEach((r) => {
      const p = ledger.placementById[r.id];
      if (!p || !p.unassigned) return;
      if (r.type === TYPE_CUSTOM) {
        rows.push({ sku_id: r.product.sku_id, design: r.product.name, size: r.stock.sizes[0] || "", unassigned_now: p.unassigned, location: "", units: "" });
      } else {
        sortSizes(Object.keys(p.unassignedBySize)).forEach((s) => rows.push({
          sku_id: r.product.sku_id, design: r.product.name, size: s, unassigned_now: p.unassignedBySize[s], location: "", units: "",
        }));
      }
    });
    downloadCsv(`opening-stock-${new Date().toISOString().slice(0, 10)}.csv`, buildCsv(OPENING_COLUMNS, rows));
  };

  const check = (f) => {
    setFile(f);
    setError("");
    try {
      const { headers, data } = parseCsv(f.text);
      const missing = ["sku_id", "size", "location", "units"].filter((h) => !headers.includes(h));
      if (missing.length) throw new Error(`The file is missing: ${missing.join(", ")}. Download the template for the expected columns.`);
      const used = {}; // key → units requested so far in this file
      const rows = data
        .filter((raw) => String(raw.location || "").trim() || String(raw.units || "").trim())
        .map((raw, i) => {
          const errors = [];
          const { row, shared } = findRow(raw);
          const location = locationByName[String(raw.location || "").trim().toLowerCase()];
          const units = Number(String(raw.units || "").trim());
          let size = String(raw.size || "").trim();
          if (!row) errors.push(shared ? `SKU ${raw.sku_id} belongs to ${shared} combinations: keep the design column exactly as in the template.` : `SKU ${raw.sku_id || "(empty)"} is not a tracked design.`);
          if (!location) errors.push(`No location called "${raw.location || ""}".`);
          if (!Number.isInteger(units) || units <= 0) errors.push("Units must be a whole number above zero.");
          let key = null;
          if (row) {
            const p = ledger.placementById[row.id];
            if (row.type === TYPE_LXRTS) {
              const match = row.stock.sizes.find((s) => s.toUpperCase() === size.toUpperCase());
              if (!match) errors.push(`${row.product.name} has no size "${size}".`);
              else size = match;
              key = `${row.id}|${size}`;
              const free = p?.unassignedBySize[size] || 0;
              if (match && Number.isInteger(units) && (used[key] || 0) + units > free) errors.push(`Only ${free} unassigned in size ${sizeLabel(size)}.`);
            } else {
              key = row.id;
              const free = p?.unassigned || 0;
              if (Number.isInteger(units) && (used[key] || 0) + units > free) errors.push(`Only ${free} unassigned for this design.`);
            }
            if (!errors.length) used[key] = (used[key] || 0) + units;
          }
          return { line: i + 2, raw, row, location, size, units, errors };
        });
      if (!rows.length) throw new Error("No rows have a location and units filled in.");
      setChecked(rows);
    } catch (e) {
      setChecked(null);
      setError(e.message);
    }
  };

  const valid = (checked || []).filter((r) => !r.errors.length);
  const groups = useMemo(() => {
    const g = {};
    valid.forEach((r) => { (g[r.location.id] || (g[r.location.id] = { location: r.location, lines: [] })).lines.push(r); });
    return Object.values(g);
  }, [valid]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setSubmit({
    label: valid.length ? `Place ${formatUnits(valid.reduce((a, r) => a + r.units, 0))} Units` : "Place Stock",
    disabled: !valid.length,
    run: async () => {
      const done = [];
      const failed = [];
      for (const g of groups) {
        try {
          await placeStock({
            requestId: newRequestId(), locationId: g.location.id, note: `Opening stock import (${file?.name || "CSV"})`,
            lines: g.lines.map((r) => ({ productId: r.row.id, size: r.size, qty: r.units })),
          });
          done.push(g.location.name);
        } catch (e) {
          failed.push(`${g.location.name}: ${e.message}`);
        }
      }
      onDone({
        text: failed.length
          ? `Placed stock in ${done.length ? done.join(", ") : "no location"}. Not placed — ${failed.join(" · ")}`
          : `Opening stock placed in ${done.join(", ")}.`,
        tone: failed.length ? "crit" : "ok",
      });
    },
  }));

  return (
    <>
      <FormSection title="Choose File"
        note="The template lists every design and size with unassigned units. Fill in location (the name as on the Locations screen) and units; copy a row to split a size." />
      <PField label="CSV File"
        actions={(
          <button type="button" className="sr-linkbtn" onClick={downloadTemplate} disabled={!ledger.totals.unassignedUnits}>
            Download Template ({formatUnits(ledger.totals.unassignedUnits)} unassigned units)
          </button>
        )}>
        <DropZone file={file} rows={checked ? checked.length : null} onFile={check} hint="or drag it here · use the downloaded template"
          onClear={() => { setFile(null); setChecked(null); setError(""); }} />
      </PField>
      {checked && (
        <PField label="Preview"
          actions={<span className="sr-help" style={{ marginTop: 0 }}>{valid.length} of {checked.length} rows will be placed across {groups.length} location{groups.length === 1 ? "" : "s"}</span>}>
          <div className="sr-grid-scroll" style={{ maxHeight: 420, overflowY: "auto" }}>
            <table className="sr-grid-table">
              <thead><tr><th>Row</th><th>Design</th><th>Size</th><th>Location</th><th className="n">Units</th><th>Status</th></tr></thead>
              <tbody>
                {checked.map((r) => (
                  <tr key={r.line} className={r.errors.length ? "is-off" : undefined}>
                    <td className="sr-g-size">{r.line}</td>
                    <td>{r.row?.product.name || r.raw.sku_id}</td>
                    <td>{r.size ? sizeLabel(r.size) : "—"}</td>
                    <td>{r.location?.name || r.raw.location}</td>
                    <td className="n">{r.raw.units}</td>
                    <td>{r.errors.length ? <Badge tone="crit">{r.errors[0]}</Badge> : <Badge tone="ok">Ready</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </PField>
      )}
    </>
  );
}

export default function ProductImport({ mode: initialMode = "products", view, user, onClose, onDone }) {
  const [mode, setMode] = useState(initialMode);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const submitRef = useRef({ label: "Import", disabled: true, run: null });
  const [, force] = useState(0);

  // Children report their submit button without re-rendering the parent in a loop.
  const setSubmit = (next) => {
    const cur = submitRef.current;
    if (cur.label !== next.label || cur.disabled !== next.disabled) {
      submitRef.current = next;
      Promise.resolve().then(() => force((n) => n + 1));
    } else {
      submitRef.current.run = next.run;
    }
  };

  const run = async () => {
    if (!submitRef.current.run) return;
    setSubmitting(true);
    setError("");
    try {
      await submitRef.current.run();
    } catch (e) {
      setError(e.message);
      setSubmitting(false);
    }
  };

  const ledgerReady = view.ledger?.installed;

  const switchMode = (next) => {
    setMode(next);
    setError("");
    submitRef.current = { label: next === "products" ? "Import Designs" : "Place Stock", disabled: true, run: null };
  };

  return (
    <FormModal title={mode === "products" ? "Import Designs" : "Import Opening Stock"} submitInHead width={1280}
      sub={mode === "products"
        ? "Every row is checked before anything is written. A design with a mistake is skipped; the others import."
        : "Place unassigned stock into locations in bulk. Every row is checked first."}
      onClose={onClose} onSubmit={run} submitLabel={submitRef.current.label}
      disabled={submitRef.current.disabled} submitting={submitting} error={error}>
      {ledgerReady && (
        <div style={{ marginBottom: 18 }}>
          <Seg label="What to import" value={mode} onChange={switchMode}
            options={[{ value: "products", label: "New Designs" }, { value: "opening", label: "Opening Stock by Location" }]} />
        </div>
      )}
      {mode === "products"
        ? <DesignsImport key="products" view={view} user={user} onDone={onDone} setError={setError} setSubmit={setSubmit} />
        : <OpeningImport key="opening" view={view} onDone={onDone} setError={setError} setSubmit={setSubmit} />}
    </FormModal>
  );
}
