import React, { useMemo, useState } from "react";
import { matchesSearch, productSearchText } from "../../utils/searchText";
import { Drawer, ProductCell, Badge, SearchField, SearchSelect, Icon, usePaged } from "./StockRoomUi";
import { formatUnits, formatInr, formatDay, sizeLabel, sortSizes, orderPrefix, TYPE_CUSTOM, TYPE_LABELS } from "./stockRoomModel";
import { unitPrice, valueOf } from "./designStockRows";
import { SizeChips, QtyChips } from "./StockScreen";
import { buildCsv, downloadCsv } from "../../components/AddProduct/csvHelpers";

// ============================================================
// What one card of the Locations page holds, in a side drawer:
// a location, pieces on the way, pieces not placed yet, or pieces sold
// while still counted somewhere.
// ============================================================

export const UNASSIGNED = "__unassigned__";
export const TRANSIT = "__transit__";
export const SOLD = "__sold__";

const total = (bySize) => Object.values(bySize || {}).reduce((a, n) => a + n, 0);
const plural = (n, word) => `${formatUnits(n)} ${word}${Number(n) === 1 ? "" : "s"}`;
const firstSize = (bySize) => sortSizes(Object.keys(bySize || {}).filter((s) => bySize[s] > 0))[0] ?? "";
const finds = (r, q) => matchesSearch(productSearchText(r.product), q);
const SORTS = [
  { value: "units", label: "Most units first" },
  { value: "oldest", label: "Here the longest" },
  { value: "slow", label: "Sold least in 90 days" },
];

function Stats({ items }) {
  return (
    <div className="sr-mk">
      {items.map(([label, value, note]) => (
        <div key={label} className="sr-mk-item sr-stat"><span className="sr-label">{label}</span><span className="sr-mk-v">{value}</span>{note && <span className="sr-muted">{note}</span>}</div>
      ))}
    </div>
  );
}

/** One-off pieces kept on a design. They are never part of the unit counts. */
function CustomPieces({ pieces, designs }) {
  if (!pieces.length) return null;
  return (
    <>
      <div className="sr-section-head"><h3>Custom pieces</h3></div>
      <p className="sr-card-sub">One-off pieces kept on a design, each with its own price. Change them in the design form, under Custom pieces.</p>
      <div className="sr-scroller">
        <table className="sr-table sr-rtable" style={{ "--sr-table-min": "700px" }}>
          <thead><tr><th>Design</th><th>Made as</th><th>Size</th><th className="n">Price</th><th>Status</th></tr></thead>
          <tbody>
            {pieces.map((p) => (
              <tr key={p.id}>
                <td className="is-primary"><ProductCell product={{ name: designs[p.product_id]?.name || "Design", image_url: p.photo_url || designs[p.product_id]?.image_url }} meta={p.code} /></td>
                <td data-label="Made as" className="wrap is-wide">{[p.colour, p.fabric, p.top, p.bottom, p.dupatta, p.extra].filter(Boolean).join(", ")}</td>
                <td data-label="Size">{p.size || "—"}</td>
                <td data-label="Price" className="n tot">{formatInr(p.price)}</td>
                <td data-label="Status"><Badge tone={p.status === "held" ? "low" : "ok"}>{p.status === "held" ? "Being sold" : "In stock"}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

const piecesAt = (view, id, designs, q) => view.ledger.customPieces.filter((p) => p.location_id === id)
  .filter((p) => !q || `${designs[p.product_id]?.name || ""} ${p.code} ${p.colour || ""}`.toLowerCase().includes(q));
const designsOf = (view) => Object.fromEntries(view.rowsGrouped.map((r) => [r.id, r.product]));

function LocationBody({ location, view, q, openProduct, openAction, canWrite }) {
  const ledger = view.ledger;
  const [now] = useState(() => Date.now());
  const [sort, setSort] = useState("");
  const stats = ledger.locationStats[location.id] || { units: 0, value: 0, designs: 0, pieces: 0, pieceValue: 0 };

  // When the newest piece of a row arrived here.
  const arrived = useMemo(() => {
    const out = {};
    ledger.movements.forEach((m) => {
      if (m.location_id !== location.id || m.delta <= 0) return;
      const t = new Date(m.occurred_at).getTime();
      if (!(out[m.product_id] >= t)) out[m.product_id] = t;
    });
    return out;
  }, [ledger.movements, location.id]);

  const all = useMemo(() => Object.entries(ledger.index.byLocation[location.id] || {})
    .map(([pid, bySize]) => {
      const row = view.rowsById[pid];
      return { id: pid, row, bySize, units: total(bySize), value: row ? valueOf(row.product, bySize) : 0, days: arrived[pid] ? Math.floor((now - arrived[pid]) / 86400000) : null };
    }).filter((x) => x.units > 0), [ledger.index, view.rowsById, location.id, arrived, now]);

  const rows = useMemo(() => {
    const order = {
      units: (a, b) => b.units - a.units,
      oldest: (a, b) => (b.days ?? -1) - (a.days ?? -1),
      slow: (a, b) => a.row.sold90 - b.row.sold90 || b.value - a.value,
    }[sort] || ((a, b) => b.value - a.value);
    return all.filter((x) => x.row && finds(x.row, q)).sort(order);
  }, [all, q, sort]);

  const designs = useMemo(() => designsOf(view), [view]);
  const pieces = piecesAt(view, location.id, designs, q);
  const hidden = all.filter((x) => !x.row);
  const legacy = location.warehouse_id ? (view.legacyByWarehouse[location.warehouse_id] || []) : [];
  const [visible, more] = usePaged(rows, 50, `${location.id}|${q}|${sort}`);
  const share = Math.round((stats.units / Math.max(1, ledger.totals.placedUnits)) * 100);
  const old = all.filter((x) => x.days > 180).reduce((a, x) => a + x.units, 0);

  const exportCsv = () => downloadCsv(`stock-${location.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${new Date().toISOString().slice(0, 10)}.csv`,
    buildCsv(["sku_id", "design", "size", "units", "mrp", "stock_value"], [
      ...rows.flatMap((x) => Object.entries(x.bySize).filter(([, n]) => n > 0).map(([size, n]) => {
        const mrp = unitPrice(x.row.product, size);
        return { sku_id: x.row.product.sku_id || "", design: x.row.product.name, size: size ? sizeLabel(size) : "", units: n, mrp, stock_value: n * mrp };
      })),
      ...pieces.map((p) => ({ sku_id: p.code, design: `${designs[p.product_id]?.name || "Design"} (custom piece)`, size: p.size, units: 1, mrp: Number(p.price) || 0, stock_value: Number(p.price) || 0 })),
    ]));

  return (
    <>
      <Stats items={[
        ["Units", formatUnits(stats.units), `${share}% of placed stock`],
        ["Stock value", formatInr(stats.value), "at MRP"],
        ["Designs", formatUnits(stats.designs), stats.units ? `${formatInr(stats.value / stats.units)} average piece` : "none yet"],
        stats.pieces
          ? ["Custom pieces", formatUnits(stats.pieces), `${formatInr(stats.pieceValue)}, not in the units`]
          : ["Here over 180 days", formatUnits(old), "units"],
      ]} />
      <div className="sr-section-head"><h3>Pieces here</h3>
        <span className="sr-actions">
          <span style={{ width: 210 }}><SearchSelect options={SORTS} value={sort} onChange={setSort} placeholder="Highest value first" label="Sort by" /></span>
          <button type="button" className="sr-btn" onClick={exportCsv} disabled={!rows.length && !pieces.length}><Icon name="download" width={1.7} />Export CSV</button>
        </span>
      </div>
      <div className="sr-scroller">
        <table className="sr-table sr-rtable" style={{ "--sr-table-min": "900px" }}>
          <thead><tr><th>Design</th><th>Sizes here</th><th className="n">Units</th><th className="n">MRP</th><th className="n">Stock value</th><th className="n">Sold 90d</th><th className="n">Here for</th><th /></tr></thead>
          <tbody>
            {visible.map(({ row, bySize, units, value, days }) => {
              const size = firstSize(bySize);
              const line = { productId: row.id, size, qty: 1 };
              return (
                <tr key={row.id} className="is-link" onClick={() => openProduct(row.id)}>
                  <td className="is-primary"><ProductCell product={row.product} /></td>
                  <td data-label="Sizes here" className="is-wide"><QtyChips bySize={bySize} /></td>
                  <td data-label="Units" className="n tot">{formatUnits(units)}</td>
                  <td data-label="MRP" className="n">{row.price ? formatInr(value / units) : "—"}</td>
                  <td data-label="Stock value" className="n tot">{formatInr(value)}</td>
                  <td data-label="Sold 90d" className="n">{formatUnits(row.sold90)}</td>
                  <td data-label="Here for" className="n">{days == null ? "—" : days === 0 ? "Today" : plural(days, "day")}</td>
                  <td onClick={(e) => e.stopPropagation()}>
                    {canWrite && (
                      <span style={{ whiteSpace: "nowrap" }}>
                        <button type="button" className="sr-rowbtn" onClick={() => openAction("sell", { locationId: location.id, lines: [line] })}>Sell</button>
                        <button type="button" className="sr-rowbtn" onClick={() => openAction("transfer", { fromId: location.id, lines: [line] })}>Move</button>
                        <button type="button" className="sr-rowbtn" onClick={() => openAction("adjust", { locationId: location.id, lines: [{ productId: row.id, size }], counted: bySize[size] })}>Recount</button>
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={8} className="sr-empty">{q ? "Nothing here matches that search." : "Nothing is placed here yet."}</td></tr>}
          </tbody>
        </table>
      </div>
      {more}

      <CustomPieces pieces={pieces} designs={designs} />

      {hidden.length > 0 && (
        <>
          <div className="sr-section-head"><h3>On archived products</h3><Badge tone="low">{plural(hidden.reduce((a, x) => a + x.units, 0), "unit")}</Badge></div>
          <p className="sr-card-sub">
            These are counted here, but on an old product that has been archived, so no other list shows them.
          </p>
          <table className="sr-table" style={{ "--sr-table-min": "0px" }}>
            <tbody>
              {hidden.map((x) => {
                const p = ledger.archivedById[String(x.id).split("~")[0]];
                return <tr key={x.id}><td className="wrap">{p?.name || "Removed product"}<div className="sr-muted">{p?.sku_id || ""}</div></td><td><QtyChips bySize={x.bySize} /></td><td className="n tot">{formatUnits(x.units)}</td></tr>;
              })}
            </tbody>
          </table>
        </>
      )}

      {legacy.length > 0 && (
        <details style={{ marginTop: 18 }}>
          <summary className="sr-linkbtn" style={{ cursor: "pointer" }}>
            The old Warehouses tab records {formatUnits(legacy.reduce((a, ws) => a + (Number(ws.quantity) || 0), 0))} units here, without sizes
          </summary>
          <p className="sr-note">For reference only. The Stock Room does not use these records.</p>
          <table className="sr-table" style={{ "--sr-table-min": "0px", marginTop: 8 }}>
            <tbody>
              {legacy.map((ws) => <tr key={ws.id}><td>{(designs[ws.product_id] || ledger.archivedById[ws.product_id])?.name || "Product"}</td><td className="n">{formatUnits(ws.quantity)}</td></tr>)}
            </tbody>
          </table>
        </details>
      )}
    </>
  );
}

function UnassignedBody({ view, q, openProduct, openAction, canWrite }) {
  const ledger = view.ledger;
  const rows = useMemo(() => view.tracked.filter((r) => (ledger.placementById[r.id]?.unassigned || 0) > 0 && finds(r, q)), [view.tracked, ledger, q]);
  const [visible, more] = usePaged(rows, 50, q);
  return (
    <>
      <p className="sr-card-sub">These pieces are in the stock count, but nobody has said where they are kept. Choose Place to put one in a location.</p>
      <div className="sr-scroller">
        <table className="sr-table sr-rtable" style={{ "--sr-table-min": "760px" }}>
          <thead><tr><th>Design</th><th>Sizes</th><th className="n">Units</th><th className="n">MRP</th><th className="n">Stock value</th><th /></tr></thead>
          <tbody>
            {visible.map((r) => {
              const p = ledger.placementById[r.id];
              const custom = r.type === TYPE_CUSTOM;
              return (
                <tr key={r.id} className="is-link" onClick={() => openProduct(r.id)}>
                  <td className="is-primary"><ProductCell product={r.product} /></td>
                  <td data-label="Sizes" className="is-wide">{custom ? <SizeChips stock={r.stock} compact /> : <QtyChips bySize={p.unassignedBySize} />}</td>
                  <td data-label="Units" className="n tot">{formatUnits(p.unassigned)}</td>
                  <td data-label="MRP" className="n">{r.price ? formatInr(r.price) : "—"}</td>
                  <td data-label="Stock value" className="n">{formatInr(custom ? p.unassigned * r.price : valueOf(r.product, p.unassignedBySize))}</td>
                  <td onClick={(e) => e.stopPropagation()}>{canWrite && (
                    <button type="button" className="sr-rowbtn" onClick={() => openAction("place", {
                      lines: [{ productId: r.id, size: custom ? (r.stock.sizes[0] || "") : firstSize(p.unassignedBySize), qty: 1 }],
                    })}>Place</button>
                  )}</td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={6} className="sr-empty">{q ? "Nothing matches that search." : "Every piece is in a location."}</td></tr>}
          </tbody>
        </table>
      </div>
      {more}
    </>
  );
}

function SoldBody({ view, q, openAction, openReceiveTransfer, canWrite }) {
  const ledger = view.ledger;
  const rows = ledger.toAssign.filter((t) => finds(t.row, q));
  // Sold while still on the way: no location holds it until the transfer is received.
  const onTheWay = (t) => {
    const held = (bySize) => (t.row.type === TYPE_CUSTOM ? total(bySize) : bySize?.[t.size] || 0);
    if (ledger.locations.some((l) => held(ledger.index.byLocation[l.id]?.[t.row.id]) > 0)) return null;
    return ledger.transfers.find((x) => x.status === "transit" && x.lines.some((l) => l.product_id === t.row.id && (t.row.type === TYPE_CUSTOM || (l.size || "") === t.size)));
  };
  const [visible, more] = usePaged(rows, 50, q);
  return (
    <>
      <p className="sr-card-sub">
        These pieces were sold on an order or the website, so the stock count is already lower. They still show at a location because nobody has said which one they left from.
        Choose the location and its count becomes right too.
      </p>
      <div className="sr-scroller">
        <table className="sr-table sr-rtable" style={{ "--sr-table-min": "820px" }}>
          <thead><tr><th>Design</th><th>Size</th><th className="n">Units</th><th>Latest matching order</th><th>Suggested location</th><th /></tr></thead>
          <tbody>
            {visible.map((t) => {
              const c = t.candidates[0];
              const sent = onTheWay(t);
              const suggested = c?.suggestedLocationId && ledger.locationsById[c.suggestedLocationId];
              const there = suggested ? ledger.index.byLocation[suggested.id]?.[t.row.id] : null;
              const holds = suggested && (t.row.type === TYPE_CUSTOM ? total(there) > 0 : (there?.[t.size] || 0) > 0);
              return (
                <tr key={`${t.row.id}|${t.size}`}>
                  <td className="is-primary"><ProductCell product={t.row.product} /></td>
                  <td data-label="Size">{t.size ? sizeLabel(t.size) : TYPE_LABELS[t.row.type]}</td>
                  <td data-label="Units" className="n tot">{formatUnits(t.qty)}</td>
                  <td data-label="Latest matching order">{c ? <>{c.order.order_no}<span className="sr-muted"> · {formatDay(c.order.created_at)}</span></> : <span className="sr-muted">No recent order found</span>}</td>
                  <td data-label="Suggested location">{sent ? `On the way to ${ledger.locationsById[sent.to]?.name || "a location"}` : suggested ? `${suggested.name}${holds ? "" : " (holds none)"}` : c ? <span className="sr-muted">{orderPrefix(c.order.order_no) || "—"} · choose</span> : "—"}</td>
                  <td>{canWrite && sent && <button type="button" className="sr-rowbtn" onClick={() => openReceiveTransfer(sent)}>Receive it first</button>}
                  {canWrite && !sent && (
                    <button type="button" className="sr-rowbtn" onClick={() => openAction("assign", {
                      lines: [{ productId: t.row.id, size: t.size, qty: Math.min(t.qty, c?.qty || t.qty) }],
                      locationId: holds ? suggested.id : "", candidateKey: c ? `${c.order.id}|${c.line}` : "",
                    })}>Choose location</button>
                  )}</td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={6} className="sr-empty">{q ? "Nothing matches that search." : "Nothing to sort out here."}</td></tr>}
          </tbody>
        </table>
      </div>
      {more}
    </>
  );
}

function TransitBody({ view, q, openReceiveTransfer, canWrite }) {
  const ledger = view.ledger;
  const nameOf = (id) => view.productsById[id]?.name || ledger.archivedById[String(id).split("~")[0]]?.name || "Product";
  const names = (t) => t.lines.map((l) => `${nameOf(l.product_id)}${l.size ? ` (${sizeLabel(l.size)})` : ""} × ${l.qty}`).join(", ");
  const designs = useMemo(() => designsOf(view), [view]);
  const rows = ledger.transfers.filter((t) => t.status === "transit" && (!q || names(t).toLowerCase().includes(q)));
  return (
    <>
      <p className="sr-card-sub">Sent from one location and not yet received at the other. They count at neither until someone receives them.</p>
      <div className="sr-scroller">
        <table className="sr-table sr-rtable" style={{ "--sr-table-min": "720px" }}>
          <thead><tr><th>Route</th><th>Sent</th><th>Pieces</th><th className="n">Units</th><th /></tr></thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id}>
                <td className="is-primary wrap">{ledger.locationsById[t.from]?.name || "Closed location"} → {ledger.locationsById[t.to]?.name || "Closed location"}</td>
                <td data-label="Sent">{formatDay(t.occurred_at)}</td>
                <td data-label="Pieces" className="wrap is-wide">{names(t)}</td>
                <td data-label="Units" className="n tot">{formatUnits(t.units)}</td>
                <td>{canWrite && <button type="button" className="sr-rowbtn" onClick={() => openReceiveTransfer(t)}>Receive</button>}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={5} className="sr-empty">{q ? "Nothing matches that search." : "Nothing is on the way."}</td></tr>}
          </tbody>
        </table>
      </div>
      <CustomPieces pieces={piecesAt(view, ledger.transitId, designs, q)} designs={designs} />
    </>
  );
}

const BODIES = { [UNASSIGNED]: UnassignedBody, [SOLD]: SoldBody, [TRANSIT]: TransitBody };

export default function LocationDrawer({ id, view, channelName, onClose, onEditLocation, openAction, canWrite, go, ...rest }) {
  const ledger = view.ledger;
  const [search, setSearch] = useState("");
  const location = ledger.locationsById[id];
  const t = ledger.totals;
  const Body = BODIES[id] || (location ? LocationBody : null);
  if (!Body) return null;
  const [title, sub] = {
    [UNASSIGNED]: ["Not placed yet", plural(t.unassignedUnits, "unit")],
    [SOLD]: ["Sold, location not chosen", plural(t.toAssignUnits, "unit")],
    [TRANSIT]: ["On the way", `${plural(t.inTransitUnits, "unit")} · ${formatInr(ledger.transitStats.value)} at MRP`],
  }[id] || [location.name, [channelName, location.kind === "store" ? "Store" : "Warehouse", location.city,
    location.order_prefixes?.length ? `orders ${location.order_prefixes.join(", ")}` : ""].filter(Boolean).join(" · ")];
  const tools = (
    <>
      <SearchField value={search} onChange={setSearch} placeholder="Design or SKU" label="Search these pieces" />
      {id === TRANSIT && <button type="button" className="sr-btn" onClick={() => go("transfers")}>All transfers</button>}
      {canWrite && id === UNASSIGNED && t.unassignedUnits > 0 && <button type="button" className="sr-btn sr-btn-primary" onClick={() => openAction("place")}>Place stock</button>}
      {canWrite && Body === LocationBody && (
        <>
          <button type="button" className="sr-btn sr-btn-primary" onClick={() => openAction("receive", { locationId: id })}><Icon name="plus" width={2} />Receive</button>
          <button type="button" className="sr-btn" onClick={() => openAction("place", { locationId: id })}>Place here</button>
          <button type="button" className="sr-btn" onClick={() => openAction("transfer", { fromId: id })}>Transfer out</button>
          <button type="button" className="sr-btn" onClick={() => openAction("sell", { locationId: id })}>Mark sold</button>
          <button type="button" className="sr-btn" onClick={() => onEditLocation(location)}><Icon name="edit" width={1.7} />Edit</button>
        </>
      )}
    </>
  );
  return (
    <Drawer title={title} sub={sub} onClose={onClose} tools={tools}>
      <Body location={location} view={view} q={search.trim().toLowerCase()} openAction={openAction} canWrite={canWrite} go={go} {...rest} />
    </Drawer>
  );
}
