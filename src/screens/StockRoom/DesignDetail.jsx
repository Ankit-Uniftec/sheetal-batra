import React, { useMemo } from "react";
import { Modal, StockBadge, Badge, Icon, SizeSummary, Thumb } from "./StockRoomUi";
import { formatUnits, formatInr, sizeLabel, sortSizes, comboLabel, collectionLabel } from "./stockRoomModel";

// ============================================================
// A design's overview (11 Dec 2026), the counterpart of ProductDetail for an
// old product: what it holds, where, in which colour and combination, with
// the same actions (Print labels, Receive, Transfer, Mark sold, Recount) on
// the combination chosen in "Acting on", and Edit design.
// Each combination opens its own detail (stock by location and size, history).
// ============================================================

export default function DesignDetail({ group, view, onClose, openAction, openProduct, openEditor, openLabels, canWrite, canEditProducts }) {
  const p = group.product;
  const ledger = view.ledger;
  const combos = group.combos;
  // Actions start on the combination with most ready pieces; the form lists only this design's combinations to change it.
  const byStock = [...combos].sort((a, b) => b.stock.total - a.stock.total);
  const first = byStock[0];
  const collections = (ledger?.collectionsByProduct?.[group.id] || []).map((id) => ledger.collectionsById[id]).filter(Boolean);
  const colours = useMemo(() => {
    const by = {};
    combos.forEach((c) => {
      const k = c.product.design_colour || "No colour";
      const e = by[k] || (by[k] = { colour: k, image: c.product.image_url, combos: 0, units: 0, bySize: {} });
      e.combos += 1;
      e.units += c.stock.total;
      Object.entries(c.stock.bySize || {}).forEach(([s, n]) => { e.bySize[s] = (e.bySize[s] || 0) + n; });
    });
    return Object.values(by).sort((a, b) => b.units - a.units || a.colour.localeCompare(b.colour));
  }, [combos]);

  // Units per location, all combinations together.
  const locations = useMemo(() => {
    if (!ledger?.installed) return [];
    const by = {};
    combos.forEach((c) => {
      const pl = ledger.placementById[c.id];
      if (!pl) return;
      Object.entries(pl.byLocation).forEach(([loc, sizes]) => {
        const n = Object.values(sizes).reduce((a, x) => a + x, 0);
        if (n) by[loc] = (by[loc] || 0) + n;
      });
    });
    return Object.entries(by).map(([id, units]) => ({ id, name: ledger.locationsById[id]?.name || (id === ledger.transitId ? "In transit" : "Unknown"), units }))
      .sort((a, b) => b.units - a.units);
  }, [combos, ledger]);
  const unassigned = ledger?.installed ? combos.reduce((a, c) => a + (ledger.placementById[c.id]?.unassigned || 0), 0) : 0;

  const offered = new Set(group.stock.sizes.map(sizeLabel));
  const held = new Set(Object.entries(group.stock.bySize).filter(([, n]) => n > 0).map(([s]) => sizeLabel(s)));

  const firstSize = (bySize) => sortSizes(Object.keys(bySize || {}).filter((x) => bySize[x] > 0))[0] || "";
  // A combination with ready pieces in a location (Transfer / Mark sold start there).
  const placed = ledger?.installed ? byStock.map((c) => {
    const loc = Object.entries(ledger.placementById[c.id]?.byLocation || {})
      .find(([id, sizes]) => id !== ledger.transitId && Object.values(sizes).some((n) => n > 0));
    return loc ? { combo: c, locId: loc[0], size: firstSize(loc[1]) } : null;
  }).find(Boolean) : null;
  const designId = group.id;
  const noStock = "No ready pieces of this design in any location yet";
  const line = (c, size) => ({ productId: c.id, size: size || "", qty: 1 });
  const meta = (
    <>
      <span>{p.sku_id || "No SKU"}</span>
      <Badge tone="plain">Design</Badge>
      <Badge tone="plain">{(p.store_category || "").trim() || "All Stores"}</Badge>
      <StockBadge status={group.status} />
      <span className="sr-muted">{colours.length} colour{colours.length === 1 ? "" : "s"} · {combos.length} combination{combos.length === 1 ? "" : "s"}</span>
      {collections.map((c) => <Badge key={c.id} tone="gold">{collectionLabel(c)}</Badge>)}
    </>
  );

  return (
    <Modal title={p.name} meta={meta} thumb={p.image_url} onClose={onClose}>
      <div className="sr-detail-actions">
        {openLabels && first && <button type="button" className="sr-btn" onClick={() => openLabels(first.id)}>Print labels</button>}
        {canWrite && first && (
          <>
            <button type="button" className="sr-btn sr-btn-primary" onClick={() => openAction("receive", { designId, lines: [line(first, first.stock.sizes[0])] })}><Icon name="plus" width={2} />Receive</button>
            {unassigned > 0 && (
              <button type="button" className="sr-btn" onClick={() => {
                const c = byStock.find((x) => ledger.placementById[x.id]?.unassigned > 0) || first;
                openAction("place", { designId, lines: [line(c, firstSize(ledger.placementById[c.id]?.unassignedBySize))] });
              }}>Place</button>
            )}
            <button type="button" className="sr-btn" disabled={!placed} title={placed ? undefined : noStock}
              onClick={() => openAction("transfer", { designId, fromId: placed.locId, lines: [line(placed.combo, placed.size)] })}>Transfer</button>
            <button type="button" className="sr-btn" disabled={!placed} title={placed ? undefined : noStock}
              onClick={() => openAction("sell", { designId, locationId: placed.locId, lines: [line(placed.combo, placed.size)] })}>Mark sold</button>
            <button type="button" className="sr-btn" onClick={() => openAction("adjust", { designId, locationId: "", lines: [{ productId: first.id, size: first.stock.sizes[0] || "" }] })}>Recount</button>
          </>
        )}
        {canEditProducts && <button type="button" className="sr-btn" onClick={() => openEditor(designId)}><Icon name="edit" width={1.7} />Edit design</button>}
      </div>
      <p className="sr-help" style={{ margin: "-4px 0 14px" }}>
        This is the whole design. The forms ask which combination; or open a combination below for its own stock and actions.
      </p>

      <div className="sr-mk">
        <div className="sr-mk-item"><span className="sr-label">On hand</span><span className="sr-mk-v">{formatUnits(group.stock.total)}</span>
          <span className="sr-muted" style={{ fontSize: 12 }}>{group.withStock ? `in ${group.withStock} of ${combos.length} combinations` : "made to order"}</span></div>
        <div className="sr-mk-item"><span className="sr-label">Sold, 90 days</span><span className="sr-mk-v">{formatUnits(group.sold90)}</span></div>
        <div className="sr-mk-item"><span className="sr-label">Sizes held</span><span className="sr-mk-v">{offered.size ? `${held.size} of ${offered.size}` : "—"}</span></div>
        <div className="sr-mk-item"><span className="sr-label">Stock value</span><span className="sr-mk-v">{formatInr(group.value)}</span>
          {group.price > 0 && <span className="sr-muted" style={{ fontSize: 12 }}>from {formatInr(group.price)} each</span>}</div>
      </div>

      <div className="sr-section-head"><h3>By colour</h3></div>
      <div className="sr-scroller" style={{ marginBottom: 20 }}>
        <table className="sr-table" style={{ "--sr-table-min": "0px" }}>
          <thead><tr><th>Colour</th><th className="n">Combinations</th><th>Sizes</th><th className="n">On hand</th></tr></thead>
          <tbody>
            {colours.map((c) => (
              <tr key={c.colour}>
                <td><span className="sr-prodcell"><Thumb src={c.image} /><span className="sr-prodcell-text"><b>{c.colour}</b></span></span></td>
                <td className="n">{formatUnits(c.combos)}</td>
                <td><SizeSummary sizes={sortSizes(Object.keys(c.bySize))} stock={c.units > 0 ? { bySize: c.bySize, sizes: sortSizes(Object.keys(c.bySize)), invalidSizes: [] } : undefined} /></td>
                <td className="n"><b>{formatUnits(c.units)}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {ledger?.installed && (
        <>
          <div className="sr-section-head"><h3>Where it is</h3></div>
          <div className="sr-scroller" style={{ marginBottom: 20 }}>
            <table className="sr-table" style={{ "--sr-table-min": "0px" }}>
              <thead><tr><th>Location</th><th className="n">Units</th></tr></thead>
              <tbody>
                {locations.map((l) => <tr key={l.id}><td>{l.name}</td><td className="n">{formatUnits(l.units)}</td></tr>)}
                <tr><td>Unassigned</td><td className="n">{formatUnits(unassigned)}</td></tr>
                {!locations.length && !unassigned && <tr><td colSpan={2} className="sr-empty">No ready pieces of this design anywhere: every order is made to order.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div className="sr-section-head"><h3>Combinations</h3><span className="sr-muted">Open one for its stock by location and size, and its history.</span></div>
      <div className="sr-scroller">
        <table className="sr-table sr-rtable" style={{ "--sr-table-min": "640px" }}>
          <thead><tr><th>Combination</th><th>Sizes</th><th className="n">On hand</th><th className="n">Sold 90d</th><th>Status</th></tr></thead>
          <tbody>
            {combos.map((c) => (
              <tr key={c.id} className="is-link" onClick={() => openProduct(c.id)}>
                <td className="is-primary" style={{ whiteSpace: "normal" }}><b>{comboLabel(c)}</b><div className="sr-muted" style={{ fontSize: 12 }}>{c.product.sku_id || "No SKU"}</div></td>
                <td><SizeSummary sizes={c.stock.sizes} stock={c.stock.total > 0 ? c.stock : undefined} /></td>
                <td className="n">{formatUnits(c.stock.total)}</td>
                <td className="n">{formatUnits(c.sold90)}</td>
                <td><StockBadge status={c.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}
