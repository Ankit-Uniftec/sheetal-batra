import React, { useCallback, useEffect, useMemo, useState } from "react";
import { matchesSearch, productSearchText } from "../../utils/searchText";
import { createPortal } from "react-dom";
import downloadCsv from "../../utils/downloadCsv";
import { useBarcodeScanner } from "../../hooks/useBarcodeScanner";
import ScanLabelWindow from "../../components/ScanLabelWindow";
import { findPiece, loadPieces } from "../../utils/stockPieces";
import useStockRoomView from "../StockRoom/useStockRoomView";
import { loadLedger, loadSales, loadStockRoomCatalogue } from "../StockRoom/stockRoomData";
import { TYPE_CUSTOM, TYPE_LABELS, TYPE_LXRTS, canonicalSize, sizeLabel, sortSizes } from "../StockRoom/stockRoomModel";
import PieceLabels from "../StockRoom/PieceLabels";
import "../StockRoom/StockRoom.css";
import { Chips, Drawer, FilterGroup, Icon, PageHead, Pager, Table, Thumb, Tile } from "../CeoDashboard/CeoUi";
import { FilterDrawer, ListTools, Stat } from "../CeoDashboard/dashKit";
import { Dots, inr } from "./SaCommon";
import { plural } from "./saModel";
import { PlaceTags } from "../../components/StockPlace/StockPlace";
import { loadLocations, placeName } from "../../utils/stockPlaces";
import { categoryOptions, cleanGenders, genderOptions, matchesTags, NOT_SET, tagText } from "../../utils/catalogue/productTags";
import { rowPlaces, saleLocations } from "./saStockPlaces";

// ============================================================
// Inventory: ready pieces from the Stock Room (its own numbers), read only.
// Scanning a piece label (scanner gun or camera) opens that design with the
// piece's status. Looking a piece up never holds it; holding happens only in
// the order form.
// ============================================================

const SHOW = [{ value: "stock", label: "In stock now" }, { value: "all", label: "All ready designs" }];
const TYPES = [{ value: TYPE_LXRTS, label: "LXRTS" }, { value: TYPE_CUSTOM, label: "Custom piece" }];
const SORTS = [
  { value: "units", label: "Most units first" },
  { value: "name", label: "Name, A to Z" },
  { value: "price", label: "Highest price first" },
];
const PAGE = 25;
const PIECE_STATUS = { available: "Available", held: "Held", sold: "Sold", void: "Cancelled" };
const PIECE_TONE = { available: "done", held: "progress", sold: "waiting", void: "problem" };

/** Units per size, sizes in their usual order. */
const sizeCounts = (r) => {
  const qty = {};
  Object.entries(r.stock.bySize || {}).forEach(([s, n]) => { const c = canonicalSize(s); qty[c] = (qty[c] || 0) + n; });
  return sortSizes(r.stock.sizes || []).map((s) => ({ size: sizeLabel(s), n: r.stock.bySize ? qty[canonicalSize(s)] || 0 : null }));
};
const unitsOf = (r) => (r.stock.unlimited ? Infinity : r.stock.total || 0);
const isHeldNow = (x) => x.status === "held" && new Date(x.held_until) > new Date();

export default function StockPage({ ctx }) {
  const [locations, setLocations] = useState(null); // null: not on this database, nothing is shown by location
  const [where, setWhere] = useState([]);
  const [catalogue, setCatalogue] = useState(null);
  const [sales, setSales] = useState(null);
  const [ledger, setLedger] = useState(null);
  const [pieces, setPieces] = useState([]);
  const [error, setError] = useState(null);
  const [q, setQ] = useState("");
  const [show, setShow] = useState("stock");
  const [types, setTypes] = useState([]);
  const [sizes, setSizes] = useState([]);
  const [genders, setGenders] = useState([]);
  const [categories, setCategories] = useState([]);
  const [sort, setSort] = useState("units");
  const [drawer, setDrawer] = useState(false);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(null); // { productId, piece? }
  const [scan, setScan] = useState(false);
  const [scanMsg, setScanMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [labelsFor, setLabelsFor] = useState(null);

  useEffect(() => {
    let off = false;
    loadStockRoomCatalogue().then((c) => { if (!off) setCatalogue(c); }).catch((e) => !off && setError(e.message));
    loadSales(90).then((rows) => { if (!off) setSales(rows); }).catch(() => !off && setSales([]));
    loadLedger().then((l) => { if (!off) setLedger(l); }).catch(() => !off && setLedger({ installed: false }));
    loadPieces().then((r) => { if (!off) setPieces(r.pieces || []); }).catch(() => {});
    loadLocations().then((l) => { if (!off) setLocations(l); });
    return () => { off = true; };
  }, []);

  const data = useMemo(() => (catalogue ? { ...catalogue, stockOrders: [], recentOrders: sales || [], ordersReady: true, salesReady: !!sales } : null), [catalogue, sales]);
  const view = useStockRoomView(data, 90, ledger);

  const piecesByProduct = useMemo(() => {
    const m = {};
    pieces.forEach((x) => { (m[x.product_id] || (m[x.product_id] = [])).push(x); });
    return m;
  }, [pieces]);
  const heldOf = useCallback((id) => (piecesByProduct[id] || []).filter(isHeldNow).length, [piecesByProduct]);

  const ready = useMemo(() => (view ? view.rows.filter((r) => r.type === TYPE_LXRTS || r.type === TYPE_CUSTOM) : []), [view]);
  const inStock = (r) => (r.stock.tracked && (r.stock.unlimited || r.stock.total > 0)) || heldOf(r.id) > 0;
  const sizeOptions = useMemo(() => {
    const all = new Set();
    ready.forEach((r) => sizeCounts(r).forEach((s) => { if (s.n == null || s.n > 0) all.add(s.size); }));
    return sortSizes([...all]).map((s) => ({ value: s, label: s }));
  }, [ready]);

  // Only what is set on a ready design is offered (r60_01); nothing set yet = no filter.
  const genderChoices = useMemo(() => { const used = cleanGenders(ready.flatMap((r) => r.product.genders || [])); return genderOptions.filter((o) => used.includes(o.value)); }, [ready]);
  const categoryChoices = useMemo(() => categoryOptions([], ready.map((r) => r.product)).filter((o) => o.value !== NOT_SET), [ready]);

  // Where each design is: the SA's own store first, never more than the total.
  const saleLocs = useMemo(() => saleLocations(locations, ctx?.sp?.store_name), [locations, ctx?.sp?.store_name]);
  const placesById = useMemo(() => {
    if (!saleLocs || !view?.ledger?.installed) return null;
    return Object.fromEntries(ready.map((r) => [r.id, rowPlaces(r.stock, view.ledger.placementById[r.id], saleLocs)]));
  }, [saleLocs, view, ready]);
  const placeOptions = useMemo(() => {
    if (!placesById) return [];
    const used = new Set(Object.values(placesById).flat().map((p) => p.id || "ask"));
    return [...saleLocs.map((l) => ({ value: l.id, label: placeName(l) })), { value: "ask", label: "To confirm" }].filter((o) => used.has(o.value));
  }, [placesById, saleLocs]);

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    const l = ready.filter((r) => {
      if (show === "stock" && !inStock(r)) return false;
      if (types.length && !types.includes(r.type)) return false;
      if (!matchesTags(r.product.genders, genders) || !matchesTags(r.product.categories, categories)) return false;
      if (where.length && !(placesById?.[r.id] || []).some((p) => where.includes(p.id || "ask") && (!sizes.length || !p.sizes.length || p.sizes.some((s) => sizes.includes(sizeLabel(canonicalSize(s.size))))))) return false;
      if (sizes.length && !sizeCounts(r).some((s) => sizes.includes(s.size) && (s.n == null || s.n > 0))) return false;
      return matchesSearch(productSearchText(r.product), t);
    });
    if (sort === "name") l.sort((a, b) => String(a.product.name).localeCompare(String(b.product.name)));
    else if (sort === "price") l.sort((a, b) => (b.price || 0) - (a.price || 0));
    else l.sort((a, b) => unitsOf(b) - unitsOf(a));
    return l;
  }, [ready, q, show, types, genders, categories, sizes, sort, heldOf, where, placesById]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setPage(1); }, [q, show, types, genders, categories, sizes, sort, where]);

  const stocked = ready.filter((r) => r.stock.tracked && !r.stock.unlimited && r.stock.total > 0);
  const units = stocked.reduce((s, r) => s + r.stock.total, 0);
  const heldNow = pieces.filter(isHeldNow).length;
  const sold90 = ready.reduce((s, r) => s + (r.sold90 || 0), 0);

  // ------------------------------------------------------------ scanning
  const onScan = useCallback(async (raw) => {
    const code = String(raw || "").trim().toUpperCase();
    if (!code || busy) return;
    setBusy(true); setScanMsg(null);
    try {
      const piece = await findPiece(code);
      if (!piece) { setScanMsg(`No piece has the code ${code}. Check the label and try again.`); setScan(true); return; }
      if (!view?.rowsById[piece.product_id]) { setScanMsg(`${code} belongs to a design that is not live.`); setScan(true); return; }
      setScan(false);
      setOpen({ productId: piece.product_id, piece });
    } catch (e) {
      setScanMsg(e.message); setScan(true);
    } finally { setBusy(false); }
  }, [busy, view]);
  useBarcodeScanner({ onScan, enabled: !!view && !busy && !labelsFor });
  const openScan = () => { setScanMsg(null); setScan(true); };

  const exportCsv = () => downloadCsv({
    filename: "inventory",
    headers: ["Design", "SKU", "Type", "In Stock", "Held by SAs", "Price", "Sizes", "Gender", "Category", ...(placesById ? ["Locations"] : [])],
    rows: list.map((r) => [r.product.name, r.product.sku_id || "", TYPE_LABELS[r.type], r.stock.unlimited ? "Unlimited" : r.stock.total, heldOf(r.id), r.price || "",
      sizeCounts(r).map((s) => (s.n == null ? s.size : `${s.size} ${s.n}`)).join(" / "),
      (r.product.genders || []).join(" / "), (r.product.categories || []).join(" / "),
      ...(placesById ? [(placesById[r.id] || []).map((p) => `${p.name || "To confirm"} ${p.qty}`).join(" / ")] : [])]),
  });

  const columns = [
    {
      key: "design", label: "Design",
      render: (r) => (
        <span className="sa-ordercell">
          <Thumb src={r.product.image_url} alt={r.product.name} />
          <span><b>{r.product.name}</b><small>{r.product.sku_id || "No SKU"} · {TYPE_LABELS[r.type]}</small>
            {placesById?.[r.id]?.length > 0 && <span className="sa-sm-only"><PlaceTags places={placesById[r.id]} /></span>}</span>
        </span>
      ),
    },
    { key: "sizes", label: "Sizes in Stock", render: (r) => <SizeChips r={r} />, hide: true },
    ...(placesById ? [{ key: "where", label: "Location", render: (r) => (placesById[r.id]?.length ? <PlaceTags places={placesById[r.id]} /> : <span className="pm-muted">—</span>), hide: true }] : []),
    { key: "held", label: "Held", right: true, render: (r) => (heldOf(r.id) ? heldOf(r.id) : <span className="pm-muted">—</span>), hide: true, tab: true },
    { key: "price", label: "Price", right: true, render: (r) => (r.price ? inr(r.price) : "—"), hide: true },
    { key: "units", label: "In Stock", right: true, render: (r) => <b className={r.stock.total > 0 || r.stock.unlimited ? "sa-units" : "sa-units is-out"}>{r.stock.unlimited ? "Unlimited" : r.stock.total > 0 ? r.stock.total.toLocaleString("en-IN") : "Sold out"}</b> },
  ];

  const filterCount = (show !== "stock" ? 1 : 0) + (types.length ? 1 : 0) + (sizes.length ? 1 : 0) + (sort !== "units" ? 1 : 0) + (where.length ? 1 : 0) + (genders.length ? 1 : 0) + (categories.length ? 1 : 0);
  const row = open && view ? view.rowsById[open.productId] : null;

  return (
    <div className="ceo-page">
      <PageHead title="Inventory" desc="Ready pieces in the Stock Room, live. Scan a label with the scanner gun or camera to see that piece." />
      <div className="sa-inv-actions">
        <button type="button" className="ceo-btn is-primary" onClick={openScan} disabled={!view}><Icon name="search" />Scan Label</button>
      </div>
      {error && <div className="sa-note is-problem"><Icon name="alert" /><span>The Stock Room could not be loaded: {error}</span></div>}

      <div className="ceo-tiles sa-tiles">
        <Tile label="Designs in Stock" icon="products" value={view ? stocked.length.toLocaleString("en-IN") : <Dots />} note="Ready to sell"
          info="LXRTS and custom pieces with at least one unit in the Stock Room." onClick={() => { setShow("stock"); setTypes([]); }} />
        <Tile label="Units in Stock" icon="stock" value={view ? units.toLocaleString("en-IN") : <Dots />} note="Across all sizes"
          info="Units on hand in the Stock Room for those designs." />
        <Tile label="Held by SAs" icon="transfer" value={view ? heldNow.toLocaleString("en-IN") : <Dots />} note="In orders being placed"
          info="Pieces scanned into an order that has not been placed yet. A hold ends when the order is placed or abandoned." />
        <Tile label="Sold, 90 Days" icon="trend" value={view ? sold90.toLocaleString("en-IN") : <Dots />} note="Units of these designs"
          info="Units of LXRTS and custom pieces sold in the last 90 days, all channels." />
      </div>

      <ListTools search={q} onSearch={setQ} placeholder="Search design or SKU" filters={filterCount} onFilters={() => setDrawer(true)} onExport={exportCsv} exportDisabled={!list.length} />
      <p className="sa-listnote">{view ? `${plural(list.length, "design")}${show === "stock" ? " in stock" : ""}` : "Loading the Stock Room…"}</p>
      {view
        ? <div className="sa-stock"><Table columns={columns} rows={list.slice((page - 1) * PAGE, page * PAGE)} rowKey={(r) => r.id} onRow={(r) => setOpen({ productId: r.id })} empty="Nothing matches. Try clearing the filters." /></div>
        : <div className="sa-loading"><Dots /></div>}
      <Pager page={page} pages={Math.ceil(list.length / PAGE)} onChange={setPage} />

      <FilterDrawer open={drawer} onClose={() => setDrawer(false)} onClear={() => { setShow("stock"); setTypes([]); setSizes([]); setSort("units"); setWhere([]); setGenders([]); setCategories([]); }} count={list.length} noun="designs">
        <FilterGroup label="Show"><Chips options={SHOW} value={show} onChange={(v) => setShow(v || "stock")} /></FilterGroup>
        <FilterGroup label="Sort by"><Chips options={SORTS} value={sort} onChange={(v) => setSort(v || "units")} /></FilterGroup>
        <FilterGroup label="Type"><Chips options={TYPES} value={types} onChange={setTypes} /></FilterGroup>
        {genderChoices.length > 0 && <FilterGroup label="Gender"><Chips options={genderChoices} value={genders} onChange={setGenders} /></FilterGroup>}
        {categoryChoices.length > 0 && <FilterGroup label="Category"><Chips options={categoryChoices} value={categories} onChange={setCategories} /></FilterGroup>}
        {placeOptions.length > 0 && <FilterGroup label="Location"><Chips options={placeOptions} value={where} onChange={setWhere} /></FilterGroup>}
        {sizeOptions.length > 0 && <FilterGroup label="Size available"><Chips options={sizeOptions} value={sizes} onChange={setSizes} /></FilterGroup>}
      </FilterDrawer>

      {row && (
        <DesignDrawer row={row} view={view} located={placesById?.[row.id]} piece={open.piece} pieces={piecesByProduct[row.id] || []} onClose={() => setOpen(null)}
          onLabels={() => { setOpen(null); setLabelsFor(row.id); }} canLabel={!!ctx?.sp} />
      )}

      {scan && <ScanLabelWindow onCode={onScan} onClose={() => setScan(false)} busy={busy} problem={scanMsg ? { message: scanMsg } : null} action="Show details" />}

      {/* The Stock Room's label printer (it draws the printable PDF), in the SA dashboard's colours. */}
      {labelsFor && view?.rowsById[labelsFor] && createPortal(
        <div className="sr sr-portal sa-sr">
          <PieceLabels row={view.rowsById[labelsFor]} canCancel={false} onClose={() => setLabelsFor(null)}
            notify={() => loadPieces().then((r) => setPieces(r.pieces || []))} />
        </div>, document.body,
      )}
    </div>
  );
}

function SizeChips({ r }) {
  const all = sizeCounts(r);
  if (!all.length) return <span className="pm-muted">No sizes listed</span>;
  if (all[0].n == null) return <span className="sa-sizes">{all.slice(0, 6).map((s) => <i key={s.size}>{s.size}</i>)}{all.length > 6 && <em>+{all.length - 6}</em>}</span>;
  const have = all.filter((s) => s.n > 0);
  if (!have.length) return <span className="pm-muted">All sizes sold out</span>;
  return <span className="sa-sizes">{have.slice(0, 6).map((s) => <i key={s.size}>{s.size} <b>{s.n}</b></i>)}{have.length > 6 && <em>+{have.length - 6}</em>}</span>;
}

function DesignDrawer({ row, view, located, piece, pieces, onClose, onLabels, canLabel }) {
  const p = row.product;
  const sizes = sizeCounts(row);
  const places = located || [];
  const sold90 = row.sold90 || 0;
  const live = pieces.filter((x) => x.status !== "void").sort((a, b) => String(a.code).localeCompare(String(b.code)));
  const held = live.filter(isHeldNow).length;
  const time = (iso) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

  return (
    <Drawer wide title={p.name} sub={[p.sku_id, TYPE_LABELS[row.type], tagText(p)].filter(Boolean).join(" · ")} onClose={onClose}>
      {piece && (
        <div className={`sa-note${piece.status === "available" ? "" : " is-problem"}`}>
          <Icon name={piece.status === "available" ? "sale" : "alert"} />
          <span>
            Scanned <b>{piece.code}</b> · size {piece.size}{piece.colour ? ` · ${piece.colour}` : ""}{piece.mrp ? ` · ${inr(piece.mrp)}` : ""} ·{" "}
            {piece.status === "available" && <b>Available</b>}
            {piece.status === "held" && <>held by <b>{piece.held_by_name || piece.held_by || "an SA"}</b>{piece.held_store ? ` (${piece.held_store})` : ""}{piece.held_until ? ` until ${time(piece.held_until)}` : ""}</>}
            {piece.status === "sold" && <>sold on <b>{piece.sold_order_no || "an order"}</b></>}
            {piece.status === "void" && <b>label cancelled</b>}
          </span>
        </div>
      )}
      <div className="sa-inv-hero">
        <Thumb src={p.image_url} alt={p.name} large />
        <div className="ceo-dstats is-stack">
          <Stat label="In Stock" info="Units on hand in the Stock Room."><b>{row.stock.unlimited ? "Unlimited" : row.stock.total > 0 ? plural(row.stock.total, "unit") : "Sold out"}</b></Stat>
          <Stat label="Price" info="The selling price of this design."><b>{row.price ? inr(row.price) : "—"}</b></Stat>
          <Stat label="Held by SAs" info="Pieces in orders being placed right now."><b>{held || "None"}</b></Stat>
          <Stat label="Sold, 90 Days" info="Units sold in the last 90 days, all channels."><b>{sold90 ? plural(sold90, "unit") : "—"}</b></Stat>
        </div>
      </div>
      {canLabel && (
        <div className="gm-actions"><button type="button" className="ceo-btn" onClick={onLabels}><Icon name="doc" />Print Labels</button></div>
      )}

      <p className="pm-dsection">Sizes</p>
      {sizes.length === 0 ? <p className="pm-muted">No sizes listed.</p> : (
        <div className="sa-sizegrid">
          {sizes.map((s) => (
            <div key={s.size} className={s.n === 0 ? "is-out" : ""}>
              <span>{s.size}</span>
              <b>{s.n == null ? "Made" : s.n === 0 ? "Sold out" : s.n}</b>
            </div>
          ))}
        </div>
      )}

      {places.length > 0 && (
        <>
          <p className="pm-dsection">Where It Is</p>
          <div className="sa-places">
            {places.map((p) => (
              <div key={p.id || "ask"}>
                <span><b>{p.id ? p.fullName : "Location to confirm"}</b><small>{p.id ? (p.own ? "Your store" : p.kind === "store" ? "Store" : "Warehouse") : "Ask the inventory team"}</small></span>
                <span className="sa-sizes">{sortSizes(p.sizes.map((x) => x.size)).map((sz) => <i key={sz}>{sizeLabel(sz)} <b>{p.sizes.find((x) => x.size === sz).qty}</b></i>)}</span>
                <b>{plural(p.qty, "unit")}</b>
              </div>
            ))}
          </div>
        </>
      )}

      {live.length > 0 && (
        <>
          <p className="pm-dsection">Labelled Pieces <span className="pm-dsection-note">{plural(live.length, "piece")}</span></p>
          <Table
            rowKey={(x) => x.code}
            rows={live.slice(0, 60)}
            columns={[
              { key: "code", label: "Label", render: (x) => <b className="sa-code">{x.code}</b> },
              { key: "size", label: "Size", render: (x) => x.size },
              {
                key: "status", label: "Status",
                render: (x) => {
                  const st = x.status === "held" && !isHeldNow(x) ? "available" : x.status;
                  return <span className="sa-cell2"><i className={`sa-pill is-${PIECE_TONE[st] || "waiting"}`}>{PIECE_STATUS[st] || st}</i>{st === "held" && <small>{x.held_by_name || x.held_by}</small>}{st === "sold" && <small>{x.sold_order_no}</small>}</span>;
                },
              },
            ]}
          />
        </>
      )}
    </Drawer>
  );
}
