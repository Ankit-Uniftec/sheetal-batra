import React, { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import downloadCsv from "../../utils/downloadCsv";
import { useBarcodeScanner } from "../../hooks/useBarcodeScanner";
import CameraScanner, { prefersCamera } from "../../components/CameraScanner";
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
  const [catalogue, setCatalogue] = useState(null);
  const [sales, setSales] = useState(null);
  const [ledger, setLedger] = useState(null);
  const [pieces, setPieces] = useState([]);
  const [error, setError] = useState(null);
  const [q, setQ] = useState("");
  const [show, setShow] = useState("stock");
  const [types, setTypes] = useState([]);
  const [sizes, setSizes] = useState([]);
  const [sort, setSort] = useState("units");
  const [drawer, setDrawer] = useState(false);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(null); // { productId, piece? }
  const [scan, setScan] = useState(false);
  const [scanText, setScanText] = useState("");
  const [scanMsg, setScanMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [labelsFor, setLabelsFor] = useState(null);

  useEffect(() => {
    let off = false;
    loadStockRoomCatalogue().then((c) => { if (!off) setCatalogue(c); }).catch((e) => !off && setError(e.message));
    loadSales(90).then((rows) => { if (!off) setSales(rows); }).catch(() => !off && setSales([]));
    loadLedger().then((l) => { if (!off) setLedger(l); }).catch(() => !off && setLedger({ installed: false }));
    loadPieces().then((r) => { if (!off) setPieces(r.pieces || []); }).catch(() => {});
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

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    const l = ready.filter((r) => {
      if (show === "stock" && !inStock(r)) return false;
      if (types.length && !types.includes(r.type)) return false;
      if (sizes.length && !sizeCounts(r).some((s) => sizes.includes(s.size) && (s.n == null || s.n > 0))) return false;
      return !t || `${r.product.name} ${r.product.sku_id || ""}`.toLowerCase().includes(t);
    });
    if (sort === "name") l.sort((a, b) => String(a.product.name).localeCompare(String(b.product.name)));
    else if (sort === "price") l.sort((a, b) => (b.price || 0) - (a.price || 0));
    else l.sort((a, b) => unitsOf(b) - unitsOf(a));
    return l;
  }, [ready, q, show, types, sizes, sort, heldOf]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setPage(1); }, [q, show, types, sizes, sort]);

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
      setScan(false); setCameraOn(false); setScanText("");
      setOpen({ productId: piece.product_id, piece });
    } catch (e) {
      setScanMsg(e.message); setScan(true);
    } finally { setBusy(false); }
  }, [busy, view]);
  useBarcodeScanner({ onScan, enabled: !!view && !busy && !labelsFor });
  const openScan = () => { setScanMsg(null); setScanText(""); setCameraOn(prefersCamera()); setScan(true); };

  const exportCsv = () => downloadCsv({
    filename: "inventory",
    headers: ["Design", "SKU", "Type", "In Stock", "Held by SAs", "Price", "Sizes"],
    rows: list.map((r) => [r.product.name, r.product.sku_id || "", TYPE_LABELS[r.type], r.stock.unlimited ? "Unlimited" : r.stock.total, heldOf(r.id), r.price || "",
      sizeCounts(r).map((s) => (s.n == null ? s.size : `${s.size} ${s.n}`)).join(" / ")]),
  });

  const columns = [
    {
      key: "design", label: "Design",
      render: (r) => (
        <span className="sa-ordercell">
          <Thumb src={r.product.image_url} alt={r.product.name} />
          <span><b>{r.product.name}</b><small>{r.product.sku_id || "No SKU"} · {TYPE_LABELS[r.type]}</small></span>
        </span>
      ),
    },
    { key: "sizes", label: "Sizes in Stock", render: (r) => <SizeChips r={r} />, hide: true },
    { key: "held", label: "Held", right: true, render: (r) => (heldOf(r.id) ? heldOf(r.id) : <span className="pm-muted">—</span>), hide: true },
    { key: "price", label: "Price", right: true, render: (r) => (r.price ? inr(r.price) : "—"), hide: true },
    { key: "units", label: "In Stock", right: true, render: (r) => <b className={r.stock.total > 0 || r.stock.unlimited ? "sa-units" : "sa-units is-out"}>{r.stock.unlimited ? "Unlimited" : r.stock.total > 0 ? r.stock.total.toLocaleString("en-IN") : "Sold out"}</b> },
  ];

  const filterCount = (show !== "stock" ? 1 : 0) + (types.length ? 1 : 0) + (sizes.length ? 1 : 0) + (sort !== "units" ? 1 : 0);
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
        ? <Table columns={columns} rows={list.slice((page - 1) * PAGE, page * PAGE)} rowKey={(r) => r.id} onRow={(r) => setOpen({ productId: r.id })} empty="Nothing matches. Try clearing the filters." />
        : <div className="sa-loading"><Dots /></div>}
      <Pager page={page} pages={Math.ceil(list.length / PAGE)} onChange={setPage} />

      <FilterDrawer open={drawer} onClose={() => setDrawer(false)} onClear={() => { setShow("stock"); setTypes([]); setSizes([]); setSort("units"); }} count={list.length} noun="designs">
        <FilterGroup label="Show"><Chips options={SHOW} value={show} onChange={(v) => setShow(v || "stock")} /></FilterGroup>
        <FilterGroup label="Sort by"><Chips options={SORTS} value={sort} onChange={(v) => setSort(v || "units")} /></FilterGroup>
        <FilterGroup label="Type"><Chips options={TYPES} value={types} onChange={setTypes} /></FilterGroup>
        {sizeOptions.length > 0 && <FilterGroup label="Size available"><Chips options={sizeOptions} value={sizes} onChange={setSizes} /></FilterGroup>}
      </FilterDrawer>

      {row && (
        <DesignDrawer row={row} view={view} piece={open.piece} pieces={piecesByProduct[row.id] || []} onClose={() => setOpen(null)}
          onLabels={() => { setOpen(null); setLabelsFor(row.id); }} canLabel={!!ctx?.sp} />
      )}

      {scan && (
        <Drawer title="Scan a Label" sub="Scanner gun, camera, or type the code" onClose={() => { setScan(false); setCameraOn(false); }}>
          <form className="sa-scan" onSubmit={(e) => { e.preventDefault(); onScan(scanText); }}>
            {scanMsg && <div className="sa-note is-problem"><Icon name="alert" /><span>{scanMsg}</span></div>}
            {cameraOn
              ? <div className="sa-scan-cam"><CameraScanner onDetected={(code) => { setCameraOn(false); onScan(code); }} /></div>
              : <button type="button" className="ceo-btn sa-scan-cambtn" onClick={() => setCameraOn(true)} disabled={busy}><Icon name="search" />Scan with Camera</button>}
            <label className="sa-scan-label" htmlFor="sa-scan-code">{cameraOn ? "Camera not working? Type the code under the barcode" : "Or type the code under the barcode"}</label>
            <input id="sa-scan-code" className="sa-scan-input" autoFocus={!cameraOn} value={scanText} placeholder="e.g. NAS-ST-L-001"
              onChange={(e) => setScanText(e.target.value.toUpperCase())} autoComplete="off" />
            <button type="submit" className="ceo-btn is-primary" disabled={!scanText.trim() || busy}>{busy ? "Looking" : "Show Details"}</button>
          </form>
        </Drawer>
      )}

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

function DesignDrawer({ row, view, piece, pieces, onClose, onLabels, canLabel }) {
  const p = row.product;
  const sizes = sizeCounts(row);
  const ledger = view.ledger;
  const placement = ledger?.installed ? ledger.placementById[row.id] : null;
  const places = placement
    ? ledger.locations.map((l) => ({ l, bySize: placement.byLocation[l.id] || {} })).filter((x) => Object.values(x.bySize).some((n) => n > 0))
    : [];
  const sold90 = row.sold90 || 0;
  const live = pieces.filter((x) => x.status !== "void").sort((a, b) => String(a.code).localeCompare(String(b.code)));
  const held = live.filter(isHeldNow).length;
  const time = (iso) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

  return (
    <Drawer wide title={p.name} sub={[p.sku_id, TYPE_LABELS[row.type]].filter(Boolean).join(" · ")} onClose={onClose}>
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
            {places.map(({ l, bySize }) => {
              const total = Object.values(bySize).reduce((a, n) => a + (n > 0 ? n : 0), 0);
              return (
                <div key={l.id}>
                  <span><b>{l.name}</b><small>{l.kind === "store" ? "Store" : "Warehouse"}</small></span>
                  <span className="sa-sizes">{sortSizes(Object.keys(bySize)).filter((s) => bySize[s] > 0).map((s) => <i key={s}>{sizeLabel(s)} <b>{bySize[s]}</b></i>)}</span>
                  <b>{plural(total, "unit")}</b>
                </div>
              );
            })}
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
