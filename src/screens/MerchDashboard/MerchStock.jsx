import React, { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import { fetchAllRows } from "../../utils/fetchAllRows";
import { POOL_DEFS, poolsForUser } from "../../utils/stockVisibility";
import { Chips, Drawer, FilterGroup, Icon, PageHead, Pager, Select, Tile, num } from "../CeoDashboard/CeoUi";
import { CsvButton, FilterDrawer, ListTools, PeriodFacet, Stat, usePagePeriod } from "../CeoDashboard/dashKit";
import { Loading, Table } from "../ProductionManager/PmCommon";
import { loadPools } from "../ProductionManager/PmStockPools";
import { fmtDate, plural } from "../SaDashboard/saModel";
import { saveWarehouse, transferStock } from "./merchActions";
import { Field, Pick, Problem, saveCsv } from "./MerchBits";

// ============================================================
// B2B stock, warehouses, and stock moved between warehouses. The same tables
// and rules as the shared tabs the other dashboards still use.
// ============================================================

const PAGE = 20;
const POOLS = poolsForUser({ role: "merchandiser" }).map((k) => ({ key: k, ...POOL_DEFS[k] })).filter((d) => d.kind !== "consignment");
const has = (q, ...values) => { const t = q.trim().toLowerCase(); return !t || values.some((v) => String(v || "").toLowerCase().includes(t)); };

/** Load once, with Try again. */
function useLoad(fn) {
  const [state, setState] = useState({ loading: true });
  const load = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: "" }));
    return fn().then((data) => setState({ loading: false, data })).catch((e) => { console.error(e); setState((s) => ({ ...s, loading: false, error: "This could not be loaded." })); });
  }, [fn]);
  useEffect(() => { load(); }, [load]);
  return { ...state, load };
}
const Waiting = ({ s, text }) => (s.data ? null : s.error ? <div className="ceo-empty b2b-problem"><p>{s.error}</p><button type="button" className="ceo-btn" onClick={s.load}>Try again</button></div> : <Loading text={text} />);

// ------------------------------------------------------------ STOCK
const readStock = async () => {
  const d = await loadPools(POOLS);
  // A product no longer on sale is not in the live list, but its stock still needs a name.
  const missing = Object.keys(d.qty).filter((id) => !d.meta[id]);
  for (let i = 0; i < missing.length; i += 100) {
    // eslint-disable-next-line no-await-in-loop
    const { data } = await supabase.from("products").select("id, name, sku_id").in("id", missing.slice(i, i + 100));
    (data || []).forEach((p) => { d.meta[p.id] = p; });
  }
  return Object.entries(d.qty).map(([id, by]) => ({ id, name: d.meta[id]?.name || "Unknown product", sku: d.meta[id]?.sku_id || "", units: POOLS.reduce((s, p) => s + (by[p.key] || 0), 0) })).filter((r) => r.units !== 0);
};
const SHOW = [{ value: "", label: "All" }, { value: "in", label: "In stock" }, { value: "neg", label: "Below zero" }];
const SORTS = [{ value: "", label: "Below zero first" }, { value: "most", label: "Most units" }, { value: "name", label: "Name, A to Z" }];

export function StockPage() {
  const s = useLoad(readStock);
  const [q, setQ] = useState("");
  const [show, setShow] = useState("");
  const [sort, setSort] = useState("");
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const all = useMemo(() => s.data || [], [s.data]);
  const list = useMemo(() => all.filter((r) => has(q, r.name, r.sku) && (!show || (show === "neg" ? r.units < 0 : r.units > 0)))
    .sort((a, b) => {
      const byName = a.name.localeCompare(b.name);
      if (sort === "name") return byName;
      if (!sort && (a.units < 0 || b.units < 0)) return a.units - b.units || byName; // the largest shortage first
      return b.units - a.units || byName;
    }), [all, q, show, sort]);
  useEffect(() => { setPage(1); }, [q, show, sort]);
  const below = all.filter((r) => r.units < 0);
  return (
    <div className="ceo-page">
      <PageHead title="B2B Stock" desc="Units in the B2B stock: raised by finished B2B stock orders, lowered by B2B sales." />
      <Waiting s={s} text="Loading the stock" />
      {s.data && (
        <>
          <div className="ceo-tiles sa-tiles">
            <Tile label="Units in Stock" icon="stock" value={num(all.reduce((n, r) => n + Math.max(0, r.units), 0))} onClick={() => setShow("in")} info="All units above zero, for all products." />
            <Tile label="Products in Stock" icon="products" value={num(all.filter((r) => r.units > 0).length)} onClick={() => setShow("in")} info="Products with at least one unit." />
            <Tile label="Below Zero" icon="alert" tone={below.length ? "warn" : undefined} value={num(below.length)} note={below.length ? `${num(-below.reduce((n, r) => n + r.units, 0))} units short` : "None"} onClick={() => setShow("neg")} info="More was sold than the records show in stock, for example a sale before the stock order was finished." />
          </div>
          <ListTools search={q} onSearch={setQ} placeholder="Search product or SKU" filters={(show ? 1 : 0) + (sort ? 1 : 0)} onFilters={() => setOpen(true)} onExport={() => saveCsv("stock", [["SKU", (r) => r.sku], ["Product", (r) => r.name], ["Units", (r) => r.units]], list)} exportDisabled={!list.length} />
          <Table
            rows={list.slice((page - 1) * PAGE, page * PAGE)} empty={all.length ? "No products match." : "No B2B stock is recorded yet."}
            columns={[
              { key: "name", label: "Product", render: (r) => <span className="sa-cell2"><b>{r.name}</b><small>{r.sku}</small></span> },
              { key: "units", label: "Units", right: true, render: (r) => (r.units < 0 ? <i className="pm-tag is-urgent">{num(-r.units)} short</i> : <b>{num(r.units)}</b>) },
            ]}
          />
          <Pager page={page} pages={Math.ceil(list.length / PAGE)} onChange={setPage} />
        </>
      )}
      <FilterDrawer open={open} onClose={() => setOpen(false)} onClear={() => { setShow(""); setSort(""); }} count={list.length} noun="products">
        <FilterGroup label="Show"><Chips options={SHOW} value={show} onChange={setShow} /></FilterGroup>
        <FilterGroup label="Sort by"><Chips options={SORTS} value={sort} onChange={setSort} /></FilterGroup>
      </FilterDrawer>
    </div>
  );
}

// ------------------------------------------------------------ WAREHOUSES
const readWarehouses = async () => {
  const [wh, stock] = await Promise.all([
    supabase.from("warehouses").select("*").eq("is_active", true).order("name"),
    fetchAllRows("warehouse_stock", (q) => q.select("id, warehouse_id, product_id, quantity, products(name, sku_id)").order("id")),
  ]);
  if (wh.error || stock.error) throw wh.error || stock.error;
  return (wh.data || []).map((w) => {
    const lines = stock.data.filter((l) => l.warehouse_id === w.id).map((l) => ({ id: l.id, product_id: l.product_id, quantity: Number(l.quantity) || 0, name: l.products?.name || "Unknown product", sku: l.products?.sku_id || "" })).sort((a, b) => b.quantity - a.quantity);
    return { ...w, lines, units: lines.reduce((n, l) => n + l.quantity, 0) };
  });
};
const readProducts = async () => {
  const { data, error } = await fetchAllRows("products_live", (q) => q.select("id, name, sku_id").order("name").order("id"));
  if (error) throw error;
  return data.map((p) => ({ value: p.id, label: [p.name, p.sku_id].filter(Boolean).join(" · "), name: p.name }));
};

/** Product rows with a quantity. `left(id)` shows what is available and `max` limits it. */
function Lines({ rows, setRows, products, left }) {
  const set = (i, patch) => setRows((r) => r.map((x, n) => (n === i ? { ...x, ...patch } : x)));
  return (
    <div className="mer-lines">
      {rows.map((r, i) => {
        const taken = new Set(rows.filter((_, n) => n !== i).map((x) => x.product_id));
        return (
          <div key={r.key}>
            <Select value={r.product_id} onChange={(v) => set(i, { product_id: v })} label="Product" placeholder="Choose a product" search options={products.filter((p) => !taken.has(p.value))} />
            <input type="number" min="0" step="1" inputMode="numeric" aria-label="Quantity" placeholder="Units" value={r.quantity} onChange={(e) => set(i, { quantity: e.target.value })} />
            <button type="button" className="ceo-icon-btn" aria-label="Remove this product" onClick={() => setRows((x) => x.filter((_, n) => n !== i))}><Icon name="close" /></button>
            {left && r.product_id && <small>{num(left(r.product_id))} available</small>}
          </div>
        );
      })}
      <button type="button" className="ceo-btn" onClick={() => setRows((r) => [...r, { key: `n${Date.now()}`, product_id: "", quantity: "" }])}><Icon name="plus" />Add product</button>
    </div>
  );
}
const whole = (v) => /^\d+$/.test(String(v).trim());
/** The rows to save, or what to correct. A row left empty is ignored; a product without a number is not. */
function readLines(rows, least) {
  const used = rows.filter((r) => r.product_id || String(r.quantity).trim());
  if (used.some((r) => !r.product_id)) return { problem: "Choose a product for every row, or remove the row." };
  if (used.some((r) => !whole(r.quantity) || Number(r.quantity) < least)) return { problem: `Enter whole units for every product${least ? ", 1 or more" : ""}.` };
  return { lines: used.map((r) => ({ id: r.id, product_id: r.product_id, quantity: Number(r.quantity), name: r.name })) };
}

function WarehouseForm({ warehouse, onClose, onSaved, showPopup }) {
  const products = useLoad(readProducts);
  const [name, setName] = useState(warehouse?.name || "");
  const [location, setLocation] = useState(warehouse?.location || "");
  const [rows, setRows] = useState(() => (warehouse?.lines || []).map((l) => ({ key: l.id, id: l.id, product_id: l.product_id, quantity: String(l.quantity), name: l.name })));
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  // A product no longer in the live list keeps its row and its name.
  const options = useMemo(() => {
    const live = products.data || [];
    const known = new Set(live.map((p) => p.value));
    return [...(warehouse?.lines || []).filter((l) => !known.has(l.product_id)).map((l) => ({ value: l.product_id, label: l.name, name: l.name })), ...live];
  }, [products.data, warehouse]);
  const save = async () => {
    if (saving) return;
    // A changed product on a saved row is a new row: the old one goes, so its count can't end up on another product.
    const { lines, problem: bad } = readLines(rows, 0);
    const msg = !name.trim() ? "Give the warehouse a name." : bad;
    setProblem(msg || "");
    if (msg) return;
    setSaving(true);
    try {
      const old = Object.fromEntries((warehouse?.lines || []).map((l) => [l.id, l.product_id]));
      await saveWarehouse(warehouse, { name, location }, lines.map((l) => (l.id && old[l.id] !== l.product_id ? { ...l, id: undefined } : l)));
      onSaved();
      onClose();
      showPopup({ type: "success", title: warehouse ? "Warehouse Updated" : "Warehouse Added", message: `${name.trim()} is saved with ${plural(lines.length, "product")}.`, confirmText: "Ok" });
    } catch (e) { console.error(e); setSaving(false); setProblem(`Not saved: ${e.message}`); }
  };
  return (
    <Drawer
      wide sticky title={warehouse ? "Edit Warehouse" : "Add Warehouse"} sub={warehouse?.name} onClose={saving ? () => {} : onClose}
      footer={(
        <>
          <button type="button" className="ceo-btn" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className="ceo-btn is-primary" onClick={save} disabled={saving || !products.data}>{saving ? "Saving" : "Save Warehouse"}</button>
        </>
      )}
    >
      <div className="pmx-grid pmo-form">
        <Field label="Name" need><input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Example: Delhi Warehouse" /></Field>
        <Field label="Location"><input type="text" value={location} onChange={(e) => setLocation(e.target.value)} /></Field>
      </div>
      <section><p className="pm-dsection">Products</p><Waiting s={products} text="Loading the products" />{products.data && <Lines rows={rows} setRows={setRows} products={options} />}</section>
      <Problem>{problem}</Problem>
    </Drawer>
  );
}

function WarehousePanel({ warehouse: w, onClose, onEdit }) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const list = w.lines.filter((l) => has(q, l.name, l.sku));
  return (
    <Drawer wide title={w.name} sub={w.location} onClose={onClose}>
      <div className="ceo-dstats"><Stat label="Products"><b>{num(w.lines.length)}</b></Stat><Stat label="Units"><b>{num(w.units)}</b></Stat><Stat label="Added"><b>{fmtDate(w.created_at)}</b></Stat></div>
      <div className="gm-actions"><button type="button" className="ceo-btn is-primary" onClick={onEdit}><Icon name="edit" />Edit Warehouse</button></div>
      <ListTools search={q} onSearch={(v) => { setQ(v); setPage(1); }} placeholder="Search product or SKU" onExport={() => saveCsv(`warehouse_${w.name}`, [["SKU", (l) => l.sku], ["Product", (l) => l.name], ["Units", (l) => l.quantity]], list)} exportDisabled={!list.length} />
      <Table rows={list.slice((page - 1) * 12, page * 12)} empty="No products here." columns={[{ key: "name", label: "Product", render: (l) => <span className="sa-cell2"><b>{l.name}</b><small>{l.sku}</small></span> }, { key: "units", label: "Units", right: true, render: (l) => <b>{num(l.quantity)}</b> }]} />
      <Pager page={page} pages={Math.ceil(list.length / 12)} onChange={setPage} />
    </Drawer>
  );
}

export function WarehousesPage({ ctx }) {
  const s = useLoad(readWarehouses);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(null); // { id } | { form: warehouse | null }
  const all = s.data || [];
  const list = all.filter((w) => has(q, w.name, w.location));
  const shown = open?.id && all.find((w) => w.id === open.id);
  return (
    <div className="ceo-page">
      <PageHead title="Warehouses" desc="Where stock is kept and how many units each place holds.">
        <button type="button" className="ceo-btn is-primary" onClick={() => setOpen({ form: null })}><Icon name="plus" />Add Warehouse</button>
      </PageHead>
      <Waiting s={s} text="Loading the warehouses" />
      {s.data && (
        <>
          <ListTools search={q} onSearch={setQ} placeholder="Search name or location" onExport={() => saveCsv("warehouses", [["Warehouse", (w) => w.name], ["Location", (w) => w.location], ["Products", (w) => w.lines.length], ["Units", (w) => w.units]], list)} exportDisabled={!list.length} />
          <Table
            rows={list} onRow={(w) => setOpen({ id: w.id })} empty={all.length ? "No warehouses match." : "No warehouses yet."}
            columns={[
              { key: "name", label: "Warehouse", render: (w) => <span className="sa-cell2"><b>{w.name}</b><small>{w.location}</small></span> },
              { key: "added", label: "Added", hide: true, render: (w) => fmtDate(w.created_at) },
              { key: "products", label: "Products", right: true, hide: true, render: (w) => num(w.lines.length) },
              { key: "units", label: "Units", right: true, render: (w) => <b>{num(w.units)}</b> },
            ]}
          />
        </>
      )}
      {shown && <WarehousePanel warehouse={shown} onClose={() => setOpen(null)} onEdit={() => setOpen({ form: shown })} />}
      {open && "form" in open && <WarehouseForm warehouse={open.form} onClose={() => setOpen(null)} onSaved={s.load} showPopup={ctx.showPopup} />}
    </div>
  );
}

// ------------------------------------------------------------ EXCHANGES
const readTransfers = async () => {
  const { data, error } = await fetchAllRows("stock_exchanges", (q) => q.select("*, from_wh:warehouses!from_warehouse_id(name), to_wh:warehouses!to_warehouse_id(name)").order("created_at", { ascending: false }).order("id"));
  if (error) throw error;
  return data;
};

function TransferForm({ email, onClose, onSaved, showPopup }) {
  const places = useLoad(readWarehouses);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [rows, setRows] = useState([{ key: "first", product_id: "", quantity: "" }]);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const all = places.data || [];
  const source = all.find((w) => w.id === from);
  const available = (source?.lines || []).filter((l) => l.quantity > 0);
  const left = (id) => available.find((l) => l.product_id === id)?.quantity || 0;
  const options = all.map((w) => ({ value: w.id, label: w.name }));
  const save = async () => {
    if (saving) return;
    const { lines, problem: bad } = readLines(rows, 1);
    const named = (lines || []).map((l) => ({ ...l, name: available.find((a) => a.product_id === l.product_id)?.name || "This product" }));
    const short = named.find((l) => l.quantity > left(l.product_id));
    const msg = !from || !to ? "Choose where the stock leaves and where it goes." : from === to ? "The two warehouses can't be the same." : bad || (!named.length ? "Add at least one product." : short ? `${short.name} has only ${left(short.product_id)} available.` : "");
    setProblem(msg);
    if (msg) return;
    setSaving(true);
    try {
      await transferStock({ from, to, lines: named, notes, email });
      onSaved();
      onClose();
      showPopup({ type: "success", title: "Transfer Saved", message: `${plural(named.length, "product")} moved to ${all.find((w) => w.id === to)?.name}.`, confirmText: "Ok" });
    } catch (e) { console.error(e); setSaving(false); setProblem(`Not completed: ${e.message}`); }
  };
  return (
    <Drawer
      wide sticky title="New Transfer" sub="Move stock from one warehouse to another" onClose={saving ? () => {} : onClose}
      footer={(
        <>
          <button type="button" className="ceo-btn" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className="ceo-btn is-primary" onClick={save} disabled={saving || !places.data}>{saving ? "Saving" : "Move Stock"}</button>
        </>
      )}
    >
      <Waiting s={places} text="Loading the warehouses" />
      {places.data && (
        <>
          <div className="pmx-grid pmo-form">
            <Pick label="From" need><Select value={from} onChange={(v) => { setFrom(v); setRows([{ key: "first", product_id: "", quantity: "" }]); }} label="From" placeholder="Choose a warehouse" options={options} /></Pick>
            <Pick label="To" need><Select value={to} onChange={setTo} label="To" placeholder="Choose a warehouse" options={options.filter((o) => o.value !== from)} /></Pick>
          </div>
          <section>
            <p className="pm-dsection">Products</p>
            {!from ? <p className="mer-hint">Choose where the stock leaves first.</p> : !available.length ? <p className="mer-hint">{source.name} has no stock to move.</p>
              : <Lines rows={rows} setRows={setRows} left={left} products={available.map((l) => ({ value: l.product_id, label: [l.name, l.sku].filter(Boolean).join(" · ") }))} />}
          </section>
          <Field label="Notes (optional)"><textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        </>
      )}
      <Problem>{problem}</Problem>
    </Drawer>
  );
}

function TransferPanel({ transfer: t, onClose }) {
  const read = useCallback(async () => {
    const { data, error } = await supabase.from("stock_exchange_items").select("*, products(name, sku_id)").eq("exchange_id", t.id);
    if (error) throw error;
    return data;
  }, [t.id]);
  const s = useLoad(read);
  return (
    <Drawer title={`${t.from_wh?.name || "—"} to ${t.to_wh?.name || "—"}`} sub={fmtDate(t.created_at)} onClose={onClose}>
      <div className="ceo-dstats"><Stat label="Status"><b className="mer-cap">{t.status || "—"}</b></Stat><Stat label="Products"><b>{s.data ? num(s.data.length) : "–"}</b></Stat><Stat label="Units"><b>{s.data ? num(s.data.reduce((n, i) => n + (Number(i.quantity) || 0), 0)) : "–"}</b></Stat></div>
      <p className="mer-hint">Moved by {t.created_by || "someone"}{t.notes ? `. Note: ${t.notes}` : ""}</p>
      <Waiting s={s} text="Loading the products" />
      {s.data && (
        <>
          <div className="mer-end"><CsvButton onClick={() => saveCsv("transfer", [["SKU", (i) => i.products?.sku_id], ["Product", (i) => i.products?.name], ["Units", (i) => i.quantity]], s.data)} disabled={!s.data.length} /></div>
          <Table rows={s.data} empty="No products on this transfer." columns={[{ key: "name", label: "Product", render: (i) => <span className="sa-cell2"><b>{i.products?.name || "Unknown product"}</b><small>{i.products?.sku_id}</small></span> }, { key: "units", label: "Units", right: true, render: (i) => <b>{num(i.quantity)}</b> }]} />
        </>
      )}
    </Drawer>
  );
}

export function ExchangesPage({ ctx }) {
  const s = useLoad(readTransfers);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [filters, setFilters] = useState(false);
  const [open, setOpen] = useState(null); // a transfer, or "new"
  const [page, setPage] = useState(1);
  const p = usePagePeriod();
  const all = s.data || [];
  const statuses = [...new Set(all.map((t) => t.status).filter(Boolean))];
  const list = all.filter((t) => (!status || t.status === status) && p.inPeriod(t.created_at) && has(q, t.from_wh?.name, t.to_wh?.name, t.created_by, t.notes));
  useEffect(() => { setPage(1); }, [q, status, p.range]);
  return (
    <div className="ceo-page">
      <PageHead title="Exchanges" desc="Stock moved from one warehouse to another. Tap one to see its products.">
        <button type="button" className="ceo-btn is-primary" onClick={() => setOpen("new")}><Icon name="plus" />New Transfer</button>
      </PageHead>
      <Waiting s={s} text="Loading the transfers" />
      {s.data && (
        <>
          <ListTools search={q} onSearch={setQ} placeholder="Search warehouse, person or notes" filters={(status ? 1 : 0) + (p.active ? 1 : 0)} onFilters={() => setFilters(true)} onExport={() => saveCsv("exchanges", [["Date", (t) => fmtDate(t.created_at)], ["From", (t) => t.from_wh?.name], ["To", (t) => t.to_wh?.name], ["Status", (t) => t.status], ["Moved By", (t) => t.created_by], ["Notes", (t) => t.notes]], list)} exportDisabled={!list.length} />
          <Table
            rows={list.slice((page - 1) * PAGE, page * PAGE)} onRow={setOpen} empty={all.length ? "No transfers match." : "No stock has been moved yet."}
            columns={[
              { key: "date", label: "Date", flow: "one", render: (t) => fmtDate(t.created_at) },
              { key: "from", label: "From", render: (t) => t.from_wh?.name || "—" },
              { key: "to", label: "To", render: (t) => t.to_wh?.name || "—" },
              { key: "status", label: "Status", hide: true, render: (t) => <i className="sa-pill is-done mer-cap">{t.status || "—"}</i> },
              { key: "by", label: "Moved By", hide: true, render: (t) => t.created_by || "—" },
              { key: "notes", label: "Notes", hide: true, tab: true, render: (t) => t.notes || "—" },
            ]}
          />
          <Pager page={page} pages={Math.ceil(list.length / PAGE)} onChange={setPage} />
        </>
      )}
      <FilterDrawer open={filters} onClose={() => setFilters(false)} onClear={() => { setStatus(""); p.reset(); }} count={list.length} noun="transfers">
        <PeriodFacet p={p} label="Date" />
        {statuses.length > 0 && <FilterGroup label="Status"><Chips options={statuses.map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) }))} value={status} onChange={setStatus} /></FilterGroup>}
      </FilterDrawer>
      {open === "new" && <TransferForm email={ctx.email} onClose={() => setOpen(null)} onSaved={s.load} showPopup={ctx.showPopup} />}
      {open && open !== "new" && <TransferPanel transfer={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
