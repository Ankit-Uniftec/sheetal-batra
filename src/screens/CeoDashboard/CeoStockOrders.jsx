import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import { fetchAllRows } from "../../utils/fetchAllRows";
import formatDate from "../../utils/formatDate";
import downloadCsv from "../../utils/downloadCsv";
import { downloadWarehousePdf } from "../../utils/pdfLazy";
import { getOrderChannelLabel, getStageLabel, normalizeOrderStatus } from "../../utils/barcodeService";
import { getItemCategory } from "../../utils/itemCategory";
import { sizeLabel, sortSizes } from "../StockRoom/stockRoomModel";
import { STOCK_STATUS_TABS, stockHeadOf, stockQty, stockRows } from "./ceoStock";
import { FilterFooter, PeriodFacet, usePagePeriod } from "./CeoWork";
import { Card, Chips, Drawer, FilterButton, FilterGroup, Icon, num, PageHead, Pager, SearchBox, Seg, Select, Table, Thumb, Tile } from "./CeoUi";
import { storeNameOf } from "../../utils/stores";
import { sizeText, topLabel } from "../../utils/catalogue/accessories";

const PAGE = 15;
const IDS_PER_READ = 200; // more ids than this in one address and the server refuses it
const NO_FILTERS = { channel: [], head: [], due: "", size: [], category: "", by: "" };
const SORTS = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "delivery", label: "Delivery date" },
];
const DUE = [{ value: "open", label: "Not finished" }, { value: "overdue", label: "Overdue" }, { value: "week", label: "Due in 7 days" }];
const TONE = { received: "gold", production: "gold", completed: "ok", delivered: "ok", cancelled: "crit" };

const colour = (c) => (typeof c === "string" ? c : c?.name) || "";
const isOpen = (tab) => tab === "received" || tab === "production";
const itemsOf = (o) => (Array.isArray(o.items) ? o.items.filter(Boolean) : []);

async function fetchPieces(ids) {
  const groups = [];
  for (let i = 0; i < ids.length; i += IDS_PER_READ) groups.push(ids.slice(i, i + IDS_PER_READ));
  const results = await Promise.all(groups.map((g) => fetchAllRows("order_components", (q) => q.select("id, order_id, current_stage").in("order_id", g).order("id"))));
  const failed = results.find((r) => r.error);
  if (failed) throw failed.error;
  const map = {};
  results.forEach((r) => r.data.forEach((c) => { (map[c.order_id] || (map[c.order_id] = [])).push(c); }));
  return map;
}

export function StockOrdersPage({ ctx }) {
  const { orders, open, historyLoading } = ctx;
  const [pieces, setPieces] = useState(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState("all");
  const [sort, setSort] = useState("newest");
  const [filters, setFilters] = useState(NO_FILTERS);
  const [drawer, setDrawer] = useState(false);
  const [page, setPage] = useState(1);
  const [pdfBusy, setPdfBusy] = useState(null);
  const p = usePagePeriod();
  const set = (k, v) => setFilters((f) => ({ ...f, [k]: v }));

  const rows = useMemo(() => stockRows(orders, pieces), [orders, pieces]);
  const idsKey = rows.map((r) => r.id).sort().join(",");
  // Where the pieces are now: an order's own row stays at "received" while its pieces are being made.
  useEffect(() => {
    if (!idsKey) { setPieces({}); return undefined; }
    let dead = false;
    fetchPieces(idsKey.split(","))
      .then((map) => { if (!dead) { setPieces(map); setFailed(false); } })
      .catch((e) => { console.error("Stock order pieces failed:", e); if (!dead) setFailed(true); });
    return () => { dead = true; };
  }, [idsKey]);
  // Older orders arrive in batches: an empty list is "still loading" until the last one is in.
  const waiting = historyLoading && !rows.length;
  const ready = (pieces !== null || failed) && !waiting;

  const lists = useMemo(() => ({
    channels: [...new Set(rows.map((r) => getOrderChannelLabel(r.order)))].sort(),
    heads: [...new Set(rows.map((r) => r.head.name).filter(Boolean))].sort(),
    sizes: sortSizes([...new Set(rows.flatMap((r) => itemsOf(r.order).map((it) => it.size && sizeLabel(it.size))).filter(Boolean))]),
    by: [...new Set(rows.map((r) => r.order.salesperson).filter(Boolean))].sort(),
  }), [rows]);

  const scoped = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(({ order: o, head, due, tab: rowTab }) => {
      if (q && ![o.order_no, o.salesperson, ...itemsOf(o).map((it) => `${it.product_name} ${it.sku_id || ""}`)].some((v) => String(v || "").toLowerCase().includes(q))) return false;
      if (p.range && !p.inPeriod(o.created_at)) return false;
      if (filters.channel.length && !filters.channel.includes(getOrderChannelLabel(o))) return false;
      if (filters.head.length && !filters.head.includes(head.name)) return false;
      if (filters.due === "open" ? !isOpen(rowTab) : filters.due && due !== filters.due) return false;
      if (filters.size.length && !itemsOf(o).some((it) => it.size && filters.size.includes(sizeLabel(it.size)))) return false;
      if (filters.category && !itemsOf(o).some((it) => getItemCategory(it) === filters.category)) return false;
      if (filters.by && o.salesperson !== filters.by) return false;
      return true;
    });
  }, [rows, search, filters, p.range, p.inPeriod]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = useMemo(() => scoped.filter((r) => tab === "all" || r.tab === tab).sort((a, b) => {
    if (sort === "delivery") return new Date(a.order.delivery_date || "9999-12-31") - new Date(b.order.delivery_date || "9999-12-31");
    const diff = new Date(b.order.created_at) - new Date(a.order.created_at) || String(b.order.order_no).localeCompare(String(a.order.order_no));
    return sort === "oldest" ? -diff : diff;
  }), [scoped, tab, sort]);
  useEffect(() => { setPage(1); }, [search, filters, tab, sort, p.range]);

  const qtyOf = (rs) => rs.reduce((s, r) => s + r.qty, 0);
  const running = rows.filter((r) => isOpen(r.tab));
  const inProduction = rows.filter((r) => r.tab === "production");
  const overdue = rows.filter((r) => r.due === "overdue");
  const week = rows.filter((r) => r.due === "week");
  const active = filters.channel.length + filters.head.length + filters.size.length + (filters.due ? 1 : 0) + (filters.category ? 1 : 0) + (filters.by ? 1 : 0) + (p.period !== "all" ? 1 : 0);
  const clear = () => { setFilters(NO_FILTERS); p.reset(); };
  // A tile shows exactly the orders it counted.
  const show = (nextTab, due = "") => { clear(); setSearch(""); setTab(nextTab); if (due) set("due", due); };

  const openPdf = async (e, order) => {
    e.stopPropagation();
    setPdfBusy(order.id);
    try { await downloadWarehousePdf(order, null, true); } catch (err) { console.error("Warehouse PDF failed:", err); } finally { setPdfBusy(null); }
  };
  const exportCsv = () => downloadCsv({
    filename: `stock_orders_${new Date().toISOString().slice(0, 10)}`,
    headers: ["Order No", "Stock For", "Design", "SKU", "Size", "Quantity", "Top", "Top Colour", "Bottom", "Bottom Colour", "Dupatta", "Dupatta Colour", "Status", "Production Head", "Raised By", "Order Date", "Delivery Date", "Overdue", "Notes"],
    rows: list.flatMap((r) => (itemsOf(r.order).length ? itemsOf(r.order) : [{}]).map((it) => [
      r.order.order_no || "", getOrderChannelLabel(r.order), it.product_name || "", it.sku_id || "", it.size || "", Number(it.quantity) || 1,
      it.top || "", colour(it.top_color) || colour(it.color), it.bottom || "", colour(it.bottom_color), it.dupatta_type || "", colour(it.dupatta_color),
      r.progress, r.head.name, r.order.salesperson || "", formatDate(r.order.created_at), r.order.delivery_date ? formatDate(r.order.delivery_date) : "", r.due === "overdue" ? "Yes" : "", it.notes || r.order.comments || "",
    ])),
  });

  return (
    <div className="ceo-page">
      <PageHead title="Stock Orders" desc="Garments being made for our own stock. They are not sales, so they are not counted in any sales figure.">
        <FilterButton count={active} onClick={() => setDrawer(true)} />
        <button type="button" className="ceo-btn" onClick={exportCsv} disabled={!list.length || !ready}><Icon name="download" />CSV</button>
      </PageHead>
      <div className="ceo-tiles">
        <Tile icon="orders" label="Open Stock Orders" value={ready ? num(running.length) : "…"} note={ready ? `${num(qtyOf(running))} outfits to make` : ""} onClick={() => show("all", "open")} info="Stock orders not yet completed, delivered or cancelled." />
        <Tile icon="integrity" label="In Production" value={ready ? num(inProduction.length) : "…"} note="Work has started" onClick={() => show("production")} />
        <Tile icon="alert" tone="warn" label="Overdue" value={ready ? num(overdue.length) : "…"} note="Past delivery date, not completed" onClick={() => show("all", "overdue")} />
        <Tile icon="receive" label="Due in 7 Days" value={ready ? num(week.length) : "…"} note="Not completed yet" onClick={() => show("all", "week")} />
      </div>
      {failed && <p className="ceo-foot">The production stages could not be loaded, so statuses may be behind. Please press Refresh.</p>}
      <Card>
        <div className="ceo-tools">
          <SearchBox value={search} onChange={setSearch} placeholder="Search by order number, design, SKU or who raised it" />
          <Select label="Sort" value={sort} onChange={setSort} options={SORTS} search={false} />
        </div>
        <div className="ceo-tools">
          <Seg label="Status" value={tab} onChange={setTab} options={STOCK_STATUS_TABS.map((t) => ({ ...t, count: waiting ? undefined : scoped.filter((r) => t.value === "all" || r.tab === t.value).length }))} />
        </div>
        <Table
          rowKey={(r) => r.id}
          rows={list.slice((page - 1) * PAGE, page * PAGE)}
          empty={waiting ? "Loading stock orders. This can take up to a minute." : rows.length ? "No stock orders match." : "No stock orders have been placed yet."}
          onRow={(r) => open({ type: "order", order: r.order })}
          columns={[
            {
              key: "order", label: "Order",
              render: ({ order: o }) => (
                <span className="ceo-ocell">
                  <Thumb src={itemsOf(o)[0]?.image_url} alt="" />
                  <span><b>{o.order_no}</b><small title={itemsOf(o)[0]?.product_name}>{itemsOf(o)[0]?.product_name || "–"}{itemsOf(o).length > 1 ? ` +${itemsOf(o).length - 1} more` : ""}</small></span>
                </span>
              ),
            },
            { key: "size", label: "Size", render: ({ order: o }) => [...new Set(itemsOf(o).map((it) => it.size && sizeLabel(it.size)).filter(Boolean))].join(", ") || "–" },
            { key: "qty", label: "Quantity", right: true, hide: true, render: (r) => num(r.qty) },
            { key: "channel", label: "Stock For", hide: true, tab: true, render: (r) => getOrderChannelLabel(r.order) },
            { key: "head", label: "Production Head", hide: true, lap: true, render: (r) => r.head.name || "–" },
            { key: "status", label: "Status", render: (r) => <i className={`ceo-pill is-${TONE[r.tab]}`}>{ready ? r.progress : "…"}</i> },
            { key: "date", label: "Order Date", right: true, hide: true, lap: true, render: (r) => formatDate(r.order.created_at) },
            { key: "delivery", label: "Delivery Date", right: true, hide: true, render: (r) => <span className={r.due === "overdue" ? "ceo-text-crit" : undefined}>{r.order.delivery_date ? formatDate(r.order.delivery_date) : "–"}</span> },
            {
              key: "pdf", label: "", right: true, hide: true,
              render: (r) => <button type="button" className="ceo-btn is-small" title="Warehouse PDF" onClick={(e) => openPdf(e, r.order)} disabled={pdfBusy === r.id}>{pdfBusy === r.id ? "…" : "PDF"}</button>,
            },
          ]}
        />
        <Pager page={page} pages={Math.ceil(list.length / PAGE)} onChange={setPage} />
      </Card>
      {drawer && (
        <Drawer title="Filters" sub="Narrow the stock order list" onClose={() => setDrawer(false)} footer={<FilterFooter count={list.length} noun="orders" onClear={clear} onClose={() => setDrawer(false)} />}>
          <FilterGroup label="Stock For"><Chips options={lists.channels.map((v) => ({ value: v, label: v }))} value={filters.channel} onChange={(v) => set("channel", v)} /></FilterGroup>
          <FilterGroup label="Delivery"><Chips options={DUE} value={filters.due} onChange={(v) => set("due", v)} /></FilterGroup>
          <FilterGroup label="Production Head"><Chips options={lists.heads.map((v) => ({ value: v, label: v }))} value={filters.head} onChange={(v) => set("head", v)} /></FilterGroup>
          <PeriodFacet p={p} />
          <FilterGroup label="Size"><Chips options={lists.sizes.map((v) => ({ value: v, label: v }))} value={filters.size} onChange={(v) => set("size", v)} /></FilterGroup>
          <FilterGroup label="Category"><Chips options={["Women", "Kids"].map((v) => ({ value: v, label: v }))} value={filters.category} onChange={(v) => set("category", v)} /></FilterGroup>
          {lists.by.length > 0 && <FilterGroup label="Raised By"><Select label="Raised By" value={filters.by} onChange={(v) => set("by", v)} options={[{ value: "", label: "Everyone" }, ...lists.by.map((v) => ({ value: v, label: v }))]} /></FilterGroup>}
        </Drawer>
      )}
    </div>
  );
}

// ------------------------------------------------------------ ONE STOCK ORDER
// The delivery date can be changed for 36 hours while nothing has started: the
// same rule as the inventory dashboard's Stock Orders page.
const EDIT_HOURS = 36;
const measuresOf = (m) => Object.entries(m || {}).filter(([, v]) => v && typeof v === "object")
  .map(([group, v]) => [group.replace(/([a-z])([A-Z])/g, "$1 / $2"), Object.entries(v).filter(([, x]) => x !== "" && x != null).map(([k, x]) => `${k} ${x}`).join(", ")])
  .filter(([, text]) => text);

function DeliveryDateEdit({ order, ctx }) {
  const [date, setDate] = useState(String(order.delivery_date || "").slice(0, 10));
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    const patch = { delivery_date: date, updated_at: new Date().toISOString() };
    const { data, error } = await supabase.from("orders").update(patch).eq("id", order.id).select("id");
    setSaving(false);
    if (error || !data?.length) ctx.showPopup({ title: "Not saved", message: "The delivery date was not changed. Please refresh and try again.", type: "error" });
    else ctx.syncOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, ...patch } : o)));
  };
  return (
    <span className="ceo-stockdate">
      <input type="date" aria-label="Delivery date" value={date} min={new Date().toLocaleDateString("en-CA")} onChange={(e) => setDate(e.target.value)} />
      <button type="button" className="ceo-btn is-small is-primary" onClick={save} disabled={saving || !date || date === String(order.delivery_date || "").slice(0, 10)}>{saving ? "Saving" : "Save"}</button>
    </span>
  );
}

/** The middle of the order panel for a stock order (CeoDetail draws the buttons under it). */
export function StockOrderBody({ order: o, ctx, open }) {
  const [pieces, setPieces] = useState(null);
  useEffect(() => {
    let dead = false;
    setPieces(null);
    supabase.from("order_components").select("id, item_index, component_type, component_label, barcode, current_stage, cancelled_at").eq("order_id", o.id).order("item_index").order("barcode")
      .then(({ data, error }) => { if (!dead) setPieces(error ? false : data || []); });
    return () => { dead = true; };
  }, [o.id, o.status]);

  const [row] = stockRows([o], pieces ? { [o.id]: pieces } : {});
  const head = stockHeadOf(o);
  const canEditDate = normalizeOrderStatus(o.status) === "order_received" && (Date.now() - new Date(o.created_at).getTime()) / 36e5 <= EDIT_HOURS;
  return (
    <>
      <div className="ceo-dstats">
        <div className="ceo-dstat"><small>Stock For</small><b>{getOrderChannelLabel(o)}</b></div>
        <div className="ceo-dstat"><small>Quantity</small><b>{num(stockQty(o))}</b></div>
        <div className="ceo-dstat"><small>Status</small><b className={row?.due === "overdue" ? "is-warn" : undefined}>{pieces === null ? "…" : row?.progress}</b></div>
      </div>
      <div className="ceo-dblock">
        <span className="ceo-label">What Is Being Made</span>
        {itemsOf(o).map((it, i) => (
          <React.Fragment key={`${it.product_name}-${i}`}>
            <div className="ceo-ditems">
              <button type="button" onClick={() => open({ type: "design", name: it.product_name })}>
                <Thumb src={it.image_url} alt={it.product_name} />
                <span><b>{it.product_name || "–"}</b><small>{[it.size && sizeText(it.size), `Qty ${Number(it.quantity) || 1}`, it.sku_id, getItemCategory(it)].filter(Boolean).join(" · ")}</small></span>
                <Icon name="chevron" width={1.6} />
              </button>
            </div>
            <dl className="ceo-dl">
              {it.top && <><dt>{topLabel(it)}</dt><dd>{[it.top, colour(it.top_color) || colour(it.color)].filter(Boolean).join(", ")}</dd></>}
              {it.bottom && <><dt>Bottom</dt><dd>{[it.bottom, colour(it.bottom_color)].filter(Boolean).join(", ")}</dd></>}
              {(it.dupatta_type || it.includes_dupatta) && <><dt>Dupatta</dt><dd>{[it.dupatta_type || "Included", colour(it.dupatta_color)].filter(Boolean).join(", ")}</dd></>}
              {it.fabric && <><dt>Fabric</dt><dd>{it.fabric}</dd></>}
              {(it.extras || []).some((x) => x?.name) && <><dt>Extras</dt><dd>{it.extras.filter((x) => x?.name).map((x) => [x.name, colour(x.color)].filter(Boolean).join(", ")).join(" · ")}</dd></>}
              {measuresOf(it.measurements).map(([group, text]) => <React.Fragment key={group}><dt>{group}</dt><dd>{text}</dd></React.Fragment>)}
              {it.notes && <><dt>Notes</dt><dd>{it.notes}</dd></>}
            </dl>
          </React.Fragment>
        ))}
      </div>
      <div className="ceo-dblock">
        <span className="ceo-label">Where Each Piece Is</span>
        {pieces === null && <p className="ceo-foot">Loading the pieces…</p>}
        {pieces === false && <p className="ceo-foot">The pieces could not be loaded. Please close this and open it again.</p>}
        {pieces && !pieces.length && <p className="ceo-foot">No barcodes have been made for this order yet.</p>}
        {pieces && pieces.length > 0 && (
          <dl className="ceo-dl">
            {pieces.map((c) => <React.Fragment key={c.id}><dt>{c.component_label || c.component_type}</dt><dd>{c.cancelled_at ? "Taken off production" : getStageLabel(c.current_stage)}<small className="ceo-stockcode">{c.barcode}</small></dd></React.Fragment>)}
          </dl>
        )}
      </div>
      <div className="ceo-dblock">
        <span className="ceo-label">Order Details</span>
        <dl className="ceo-dl">
          {head.name && <><dt>Production Head</dt><dd>{head.name}</dd></>}
          {o.salesperson && <><dt>Raised By</dt><dd>{o.salesperson}</dd></>}
          <dt>Order Date</dt><dd>{formatDate(o.created_at)}</dd>
          <dt>Delivery Date</dt><dd>{canEditDate ? <DeliveryDateEdit key={o.delivery_date} order={o} ctx={ctx} /> : <>{o.delivery_date ? formatDate(o.delivery_date) : "–"}{row?.due === "overdue" ? <em className="ceo-text-crit"> · overdue</em> : null}</>}</dd>
          {o.mode_of_delivery && <><dt>Goes To</dt><dd>{storeNameOf(o.mode_of_delivery)}</dd></>}
          {o.order_flag === "Urgent" && <><dt>Priority</dt><dd>Urgent{o.urgent_reason ? ` (${o.urgent_reason})` : ""}</dd></>}
          {o.delivered_at && <><dt>Delivered On</dt><dd>{formatDate(o.delivered_at)}</dd></>}
          {(o.comments || o.delivery_notes) && <><dt>Comments</dt><dd>{[o.comments, o.delivery_notes].filter(Boolean).join(" · ")}</dd></>}
          {o.cancellation_reason && <><dt>Cancellation Reason</dt><dd>{o.cancellation_reason === "stock_cancellation" ? "Stock order cancelled" : o.cancellation_reason}</dd></>}
        </dl>
      </div>
    </>
  );
}
