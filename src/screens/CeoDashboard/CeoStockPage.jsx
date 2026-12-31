import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { matchesSearch } from "../../utils/searchText";
import useStockRoomView from "../StockRoom/useStockRoomView";
import { loadLedger, loadStockRoomCatalogue } from "../StockRoom/stockRoomData";
import { collectionLabel, sizeLabel } from "../StockRoom/stockRoomModel";
import { valueOf } from "../StockRoom/designStockRows";
import { count as countOf, money, text } from "./ceoLists";
import downloadCsv from "../../utils/downloadCsv";
import { shortInr } from "./ceoInsights";
import { NOT_PLACED, TRANSIT, heldAt, sizeList, stockDesigns, stockPlaces, unitsOf } from "./ceoStockModel";
import { FilterFooter } from "./CeoWork";
import { Card, Chips, Drawer, Empty, FilterButton, FilterGroup, fullInr, Icon, num, PageHead, Pager, SearchBox, Select, Table, Thumb, Tile } from "./CeoUi";

// ============================================================
// Stock: what is ready, what it is worth and where it is. Read from the Stock
// Room's own records and counted by its own code (useStockRoomView). View only:
// counts are changed in the Stock Room, which keeps the history.
// ============================================================

const PAGE = 15;
const LEVELS = [
  { value: "ready", label: "Has ready pieces" }, { value: "low", label: "Low (1 to 4)" },
  { value: "out", label: "Out of stock" }, { value: "mto", label: "Made to order" },
];
const LEVEL = { ok: ["ok", "In stock"], low: ["warn", "Low"], out: ["crit", "Out of stock"], mto: ["gold", "Made to order"] };
const SORTS = [
  { value: "most", label: "Most pieces" }, { value: "least", label: "Fewest pieces" },
  { value: "value", label: "Highest value" }, { value: "name", label: "Name, A to Z" },
];
const plural = (n, word) => `${num(n)} ${word}${Number(n) === 1 ? "" : "s"}`;
const isReady = (d) => d.units > 0 || d.oneOffs > 0;
const NO_FILTERS = { level: "", place: "", collection: "" };

export function StockPage({ ctx }) {
  const { stockRoom, setStockRoom, open, navigate, consignment } = ctx;
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState(NO_FILTERS);
  const [sort, setSort] = useState("most");
  const [page, setPage] = useState(1);
  const [drawer, setDrawer] = useState(false);
  const [picked, setPicked] = useState(null);
  const listRef = useRef(null);

  // Kept by the dashboard, so coming back to this page does not load it again. Refresh clears it.
  const load = useCallback(async () => {
    setError("");
    try {
      const [catalogue, ledger] = await Promise.all([loadStockRoomCatalogue({ drafts: true }), loadLedger()]);
      setStockRoom({ data: { ...catalogue, stockOrders: [], recentOrders: [] }, ledger });
    } catch (e) {
      console.error("Stock failed to load:", e);
      setError(e.message || "Please try again.");
    }
  }, [setStockRoom]);
  useEffect(() => { if (!stockRoom) load(); }, [stockRoom, load]);

  const view = useStockRoomView(stockRoom?.data || null, 90, stockRoom?.ledger || null);
  const designs = useMemo(() => stockDesigns(view), [view]);
  // A location counts the designs its list shows: ready pieces and one-off pieces.
  const places = useMemo(() => stockPlaces(view).map((p) => ({ ...p, designs: designs.filter((d) => { const h = heldAt(d, p.id); return h.units > 0 || h.oneOffs > 0; }).length })), [view, designs]);
  const placeName = useMemo(() => Object.fromEntries(places.map((p) => [p.id, p.name])), [places]);
  const ledger = view?.ledger;

  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return designs.map((d) => ({ ...d, here: heldAt(d, filters.place) })).filter((d) => {
      if (!matchesSearch([d.name, d.sku, ...d.combos.flatMap((c) => [c.name, c.row?.product?.sku_id])], q)) return false;
      if (filters.place && !d.here.units && !d.here.oneOffs) return false;
      if (filters.level === "ready" ? !isReady(d) : filters.level && d.level !== filters.level) return false;
      if (filters.collection && !(ledger?.collectionsByProduct?.[d.id] || []).includes(filters.collection)) return false;
      return true;
    }).sort((a, b) => {
      const byName = String(a.name).localeCompare(String(b.name));
      if (sort === "name") return byName;
      if (sort === "value") return b.here.value - a.here.value || byName;
      if (sort === "least") return a.here.units - b.here.units || byName;
      return b.here.units - a.here.units || b.here.oneOffs - a.here.oneOffs || byName;
    });
  }, [designs, search, filters, sort, ledger]);
  useEffect(() => { setPage(1); }, [search, filters, sort]);

  const stockRoomButton = <button type="button" className="ceo-btn" onClick={() => navigate("/stock-room")}><Icon name="stock" />Open Stock Room</button>;
  const head = (children) => <PageHead title="Stock" desc="Ready pieces, what they are worth and where they are. The same numbers as the Stock Room.">{children}</PageHead>;
  if (error || !view) {
    return (
      <div className="ceo-page">
        {head(stockRoomButton)}
        <Card>
          <Empty text={error ? `Stock could not be loaded. ${error}` : "Loading stock from the Stock Room. This can take a few seconds."} />
          {error && <button type="button" className="ceo-more" onClick={load}>Try again</button>}
        </Card>
      </div>
    );
  }

  const set = (k, v) => setFilters((f) => ({ ...f, [k]: v }));
  const clear = () => { setFilters(NO_FILTERS); setSearch(""); setSort("most"); };
  // A tile or a location shows exactly the designs it counted.
  const show = (next, by = "most") => { setSearch(""); setSort(by); setFilters({ ...NO_FILTERS, ...next }); listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); };
  const active = Object.values(filters).filter(Boolean).length;
  const ready = designs.filter(isReady).length;
  const count = (level) => designs.filter((d) => d.level === level).length;
  const extra = ledger?.totals;
  const held = places.filter((p) => p.units || p.oneOffs);
  const bare = places.filter((p) => !p.units && !p.oneOffs);
  const chosen = places.find((p) => p.id === filters.place);
  const placesText = (d) => Object.entries(d.places).map(([id, sizes]) => `${placeName[id] || "Closed location"} ${num(unitsOf(sizes))}`).join(" · ");
  const collections = (ledger?.collections || []).map((c) => ({ value: c.id, label: collectionLabel(c) }));

  const exportCsv = () => downloadCsv({
    filename: "stock",
    headers: ["Design", "SKU", "Combination", "Location", "Size", "Pieces", "Value at MRP", "Status"],
    rows: list.flatMap((d) => {
      const lines = d.combos.flatMap((c) => {
        const from = Object.keys(c.places).length ? c.places : { "": c.bySize };
        return Object.entries(from).filter(([id]) => !filters.place || id === filters.place)
          .flatMap(([id, sizes]) => Object.entries(sizes).filter(([, n]) => n).map(([size, n]) => [
            d.name, c.row.product.sku_id || d.sku, c.name, id ? placeName[id] || "Closed location" : "", size ? sizeLabel(size) : "", n,
            Math.round(valueOf(c.row.product, { [size]: n })), LEVEL[d.level][1],
          ]));
      });
      const oneOffs = d.oneOffList.filter((p) => !filters.place || p.location_id === filters.place)
        .map((p) => [d.name, p.code || "", `One-off piece: ${oneOffText(p)}`, placeName[p.location_id] || "", p.size || "", 1, Math.round(Number(p.price) || 0), "One-off piece"]);
      const all = [...lines, ...oneOffs];
      return all.length ? all : [[d.name, d.sku, "", "", "", 0, 0, LEVEL[d.level][1]]];
    }),
  });

  return (
    <div className="ceo-page">
      {head(stockRoomButton)}
      <div className="ceo-tiles">
        <Tile icon="stock" label="Pieces in Stock" value={num(view.totals.trackedUnits)} note={`${plural(ready, "design")} with ready pieces`} onClick={() => show({ level: "ready" })}
          info="Finished pieces ready to sell, as counted in the Stock Room. One-off pieces are counted separately." />
        <Tile icon="inr" label="Stock Value" value={shortInr(view.totals.value)} title={fullInr(view.totals.value)} onClick={() => show({ level: "ready" }, "value")}
          note={extra?.customPieces ? `Plus ${plural(extra.customPieces, "one-off piece")}, ${shortInr(extra.customPieceValue)}` : "At MRP"} info="Ready pieces multiplied by their MRP." />
        <Tile icon="alert" tone="warn" label="Designs Low on Stock" value={num(count("low"))} note="1 to 4 ready pieces" onClick={() => show({ level: "low" })} info="Designs with 1 to 4 ready pieces, all colours and sizes together." />
        <Tile icon="close" tone="warn" label="Designs Out of Stock" value={num(count("out"))} note="Had ready pieces, none now" onClick={() => show({ level: "out" })}
          info="Designs that had ready pieces before and have none now. Designs never kept ready are made to order, so they are not counted here." />
        {consignment.totalRemaining > 0 && <Tile icon="transfer" label="Consignment Pieces With Partners" value={num(consignment.totalRemaining)} />}
      </div>

      <Card title="Stock by Location" sub="Click a location to see the designs there."
        details={() => ({ name: "stock_by_location", rows: places, columns: [text("name", "Location"), countOf("units", "Pieces", { sum: true }), countOf("designs", "Designs"), countOf("oneOffs", "One-Off Pieces", { sum: true }), money("value", "Value at MRP", { sum: true })] })}>
        {held.length ? (
          <div className="ceo-places">
            {held.map((p) => (
              <button key={p.id} type="button" className="ceo-place" aria-pressed={filters.place === p.id} onClick={() => show({ place: p.id })}>
                <b title={p.name}>{p.name}</b>
                <span className="ceo-place-v">{num(p.units)}<em>{p.units === 1 ? "piece" : "pieces"}</em></span>
                <small>{p.units ? `${fullInr(p.value)} · ${plural(p.designs, "design")}` : plural(p.designs, "design")}</small>
                {p.oneOffs > 0 && <small>Plus {plural(p.oneOffs, "one-off piece")}</small>}
                {p.note && <small>{p.note}</small>}
              </button>
            ))}
          </div>
        ) : <Empty text={places.length ? "No location holds ready pieces now." : "No locations are set up in the Stock Room yet."} />}
        {bare.length > 0 && <p className="ceo-foot ceo-places-note">No stock at {bare.map((p) => p.name).join(", ")}.</p>}
        {extra?.toAssignUnits > 0 && <p className="ceo-foot ceo-places-note">{plural(extra.toAssignUnits, "piece")} sold but still counted at a location, until the inventory team says where {extra.toAssignUnits === 1 ? "it" : "they"} went from.</p>}
      </Card>

      <div ref={listRef} className="ceo-anchor">
        <Card title={chosen ? `${[TRANSIT, NOT_PLACED].includes(chosen.id) ? "" : "Stock at "}${chosen.name} (${plural(list.length, "design")})` : `Stock by Design (${num(list.length)})`} sub="Click a design for its colours, sizes and locations.">
          <div className="ceo-tools">
            <SearchBox value={search} onChange={setSearch} placeholder="Search by name, SKU or colour" />
            <Select label="Sort" value={sort} onChange={setSort} options={SORTS} search={false} />
            <FilterButton count={active} onClick={() => setDrawer(true)} />
            <button type="button" className="ceo-btn" onClick={exportCsv} disabled={!list.length}><Icon name="download" />CSV</button>
          </div>
          {chosen?.hidden > 0 && <p className="ceo-foot">Not in this list: {plural(chosen.hidden, "piece")} of designs removed from the catalogue.</p>}
          <Table
            rowKey={(d) => d.id}
            rows={list.slice((page - 1) * PAGE, page * PAGE)}
            onRow={setPicked}
            empty="No designs match."
            columns={[
              { key: "name", label: "Design", render: (d) => <span className="ceo-ocell"><Thumb src={d.image} alt="" /><span><b title={d.name}>{d.name}</b><small>{d.sku || "No SKU"}{d.draft ? " · Draft" : ""}</small></span></span> },
              { key: "where", label: "Where", hide: true, tab: true, render: (d) => placesText(d) || "–" },
              { key: "value", label: "Value", right: true, hide: true, render: (d) => (d.here.value ? fullInr(d.here.value) : "–") },
              { key: "units", label: "Pieces", right: true, render: (d) => <span className="ceo-units"><b>{num(d.here.units)}</b>{d.here.oneOffs > 0 && <small>+ {num(d.here.oneOffs)} one-off</small>}</span> },
              { key: "level", label: "Status", right: true, hide: true, render: (d) => <i className={`ceo-pill is-${LEVEL[d.level][0]}`}>{LEVEL[d.level][1]}</i> },
            ]}
          />
          <Pager page={page} pages={Math.ceil(list.length / PAGE)} onChange={setPage} />
        </Card>
      </div>

      {drawer && (
        <Drawer title="Filters" sub="Narrow the design list" onClose={() => setDrawer(false)} footer={<FilterFooter count={list.length} noun="designs" onClear={clear} onClose={() => setDrawer(false)} />}>
          <FilterGroup label="Stock Level"><Chips options={LEVELS} value={filters.level} onChange={(v) => set("level", v)} /></FilterGroup>
          <FilterGroup label="Location"><Chips options={held.map((p) => ({ value: p.id, label: p.name }))} value={filters.place} onChange={(v) => set("place", v)} /></FilterGroup>
          {collections.length > 0 && <FilterGroup label="Collection"><Select label="Collection" value={filters.collection} onChange={(v) => set("collection", v)} options={[{ value: "", label: "All collections" }, ...collections]} /></FilterGroup>}
        </Drawer>
      )}
      {picked && <DesignDrawer design={picked} placeName={placeName} onClose={() => setPicked(null)} onSales={() => { setPicked(null); open({ type: "design", name: picked.name }); }} onStockRoom={() => navigate("/stock-room")} />}
    </div>
  );
}

const oneOffText = (p) => [p.colour, p.fabric, p.top, p.bottom, p.dupatta, p.extra].filter(Boolean).join(", ");

const Sizes = ({ sizes }) => (
  <span className="ceo-szs">{sizeList(sizes).map(([size, n]) => <span key={size}><em>{size}</em><b>{num(n)}</b></span>)}</span>
);

/** One design: every colour and combination with ready pieces, by size and place. */
function DesignDrawer({ design: d, placeName, onClose, onSales, onStockRoom }) {
  const nameOf = (id) => placeName[id] || (id === TRANSIT ? "On the Way" : id === NOT_PLACED ? "Not Placed Yet" : "Closed location");
  return (
    <Drawer title={d.name} sub={d.sku || "No SKU"} onClose={onClose}
      footer={<><button type="button" className="ceo-btn" onClick={onSales}>See its sales</button><button type="button" className="ceo-btn is-primary" onClick={onStockRoom}>Open Stock Room</button></>}>
      <div className="ceo-dstats">
        <div className="ceo-dstat"><small>Ready Pieces</small><b>{num(d.units)}</b></div>
        <div className="ceo-dstat"><small>Value at MRP</small><b title={fullInr(d.value)}>{shortInr(d.value)}</b></div>
        {d.oneOffs > 0 && <div className="ceo-dstat"><small>One-off Pieces</small><b>{num(d.oneOffs)}</b></div>}
      </div>
      {!d.combos.length && !d.oneOffs && <Empty text={d.level === "out" ? "No ready pieces now. It can still be made to order." : "Made to order: no ready pieces are kept."} />}
      {d.combos.map((c) => (
        <div key={c.id} className="ceo-combo">
          <div className="ceo-combo-top"><Thumb src={c.image} alt="" /><span><b>{c.name || d.name}</b><small>{plural(c.units, "piece")} · {fullInr(c.value)}</small></span></div>
          {Object.keys(c.places).length
            ? Object.entries(c.places).map(([id, sizes]) => <div key={id} className="ceo-combo-at"><small>{nameOf(id)}</small><Sizes sizes={sizes} /></div>)
            : <div className="ceo-combo-at"><small>Location not recorded</small><Sizes sizes={c.bySize} /></div>}
        </div>
      ))}
      {d.oneOffList.map((p) => (
        <div key={p.id} className="ceo-combo">
          <div className="ceo-combo-top"><Thumb src={p.photo_url || d.image} alt="" /><span><b>One-off piece{p.colour ? `, ${p.colour}` : ""}</b><small>Size {p.size} · {fullInr(p.price)}{p.status === "held" ? " · On hold" : ""}</small></span></div>
          <div className="ceo-combo-at"><small>{p.location_id ? nameOf(p.location_id) : "Location not recorded"}</small><span className="ceo-combo-note">{p.customised}</span></div>
        </div>
      ))}
    </Drawer>
  );
}
