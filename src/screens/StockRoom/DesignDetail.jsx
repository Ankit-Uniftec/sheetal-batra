import React, { useMemo, useState } from "react";
import { Modal, StockBadge, Badge, Icon, SizeSummary, Thumb, SaleSwitch, Seg } from "./StockRoomUi";
import { formatUnits, formatInr, sizeLabel, sortSizes, comboLabel, collectionLabel, saleState } from "./stockRoomModel";
import { valueOf } from "./designStockRows";
import { SaleBadge } from "./StockScreen";
import { allCelebs, wornByText } from "../../utils/catalogue/celebrities";
import { listingName } from "../../utils/storeCategory";

// ============================================================
// A design's overview (11 Dec 2026), the counterpart of ProductDetail for an
// old product: what it holds, where, in which colour and combination, with
// the same actions (Print labels, Receive, Transfer, Mark sold, Recount) on
// the combination chosen in "Acting on", and Edit design.
// Each combination opens its own detail (stock by location and size, history).
// ============================================================

export default function DesignDetail({ group, view, onClose, openAction, openProduct, openEditor, openLabels, canWrite, canEditProducts, setSale, openArchive }) {
  const [by, setBy] = useState("colour");
  const p = group.product;
  const ledger = view.ledger;
  const combos = group.combos;
  // Actions start on the combination with most ready pieces; the form lists only this design's combinations to change it.
  const byStock = [...combos].sort((a, b) => b.stock.total - a.stock.total);
  const first = byStock[0];
  const collections = (ledger?.collectionsByProduct?.[group.id] || []).map((id) => ledger.collectionsById[id]).filter(Boolean);
  const colourCount = new Set(combos.map((c) => c.product.design_colour).filter(Boolean)).size;
  const colours = useMemo(() => {
    const groups = {};
    combos.forEach((c) => {
      const mix = c.product.combo;
      const mixName = [mix.fabric, mix.top, mix.bottom, mix.dupatta, mix.extra].filter(Boolean).join(", ") || "No options";
      const k = by === "colour" ? c.product.design_colour || "Any colour" : mixName;
      const e = groups[k] || (groups[k] = { colour: k, image: by === "colour" ? c.product.image_url : null, combos: 0, rows: [], units: 0, value: 0, sold: 0, bySize: {},
        pick: by === "colour" ? { colourId: mix.colour_id } : { combo: mix } });
      e.combos += 1;
      e.rows.push(c);
      e.units += c.stock.total;
      e.value += c.value;
      e.sold += c.sold90;
      Object.entries(c.stock.bySize || {}).forEach(([s, n]) => { e.bySize[s] = (e.bySize[s] || 0) + n; });
    });
    return Object.values(groups).sort((a, b) => b.units - a.units || a.colour.localeCompare(b.colour));
  }, [combos, by]);
  const stateOf = (rows) => { const off = rows.filter((c) => c.product.combo_paused).length; return !off ? "on" : off === rows.length ? "off" : "part"; };
  const state = saleState({ product: p });
  const designOff = p.sale_paused || p.is_draft;

  // Units per location, all combinations together.
  const locations = useMemo(() => {
    if (!ledger?.installed) return [];
    const by = {};
    combos.forEach((c) => {
      const pl = ledger.placementById[c.id];
      if (!pl) return;
      Object.entries(pl.byLocation).forEach(([loc, sizes]) => {
        const n = Object.values(sizes).reduce((a, x) => a + x, 0);
        if (n) by[loc] = { units: (by[loc]?.units || 0) + n, value: (by[loc]?.value || 0) + valueOf(c.product, sizes) };
      });
    });
    return Object.entries(by).map(([id, x]) => ({ id, name: ledger.locationsById[id]?.name || (id === ledger.transitId ? "In transit" : "Unknown"), ...x }))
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
      <Badge tone="plain">{p.accessory_type ? `Accessory · ${p.accessory_type}` : "Design"}</Badge>
      <Badge tone="plain">{listingName(p.store_category)}</Badge>
      <StockBadge status={group.status} />
      <SaleBadge row={group} />
      <span className="sr-muted">{colourCount} colour{colourCount === 1 ? "" : "s"} · {combos.length} combination{combos.length === 1 ? "" : "s"}</span>
      {[...(p.genders || []), ...(p.categories || [])].map((t) => <Badge key={`tag-${t}`} tone="plain">{t}</Badge>)}
      {collections.map((c) => <Badge key={c.id} tone="gold">{collectionLabel(c)}</Badge>)}
      {allCelebs(p).length > 0 && <span className="sr-celeb-badge" title={allCelebs(p).join(", ")}>★ {wornByText(allCelebs(p), 3)}</span>}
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
        {canEditProducts && <button type="button" className="sr-btn" onClick={() => openEditor(designId)}><Icon name="edit" width={1.7} />{p.accessory_type ? "Edit accessory" : "Edit design"}</button>}
        {canEditProducts && <button type="button" className="sr-btn" onClick={() => openArchive(p, true)}>Archive</button>}
      </div>
      <div className="sr-stock-hint" style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
        {p.is_draft
          ? <><span style={{ flex: 1, minWidth: 220 }}><b>Draft.</b> Saved, but not on the order forms yet.</span>
            {canEditProducts && <button type="button" className="sr-btn sr-btn-primary" onClick={() => setSale({ id: designId, name: p.name, draft: true }, true)}>Put on sale</button>}</>
          : <><span style={{ flex: 1, minWidth: 220 }}>{p.sale_paused
            ? <><b>Switched off.</b> This design is not on any order form. Its stock stays here; switch it on to sell it again.</>
            : <><b>On the order forms.</b> Switch off to take the whole design off every order form for now. Its stock stays here.</>}</span>
            <SaleSwitch state={state} label={`${p.name} on the order forms`} disabled={!canEditProducts} onChange={(on) => setSale({ id: designId, name: p.name }, on)} /></>}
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
          {group.price > 0 && <span className="sr-muted" style={{ fontSize: 12 }}>{group.priceMax > group.price ? `${formatInr(group.price)} to ${formatInr(group.priceMax)}` : formatInr(group.price)} each</span>}</div>
      </div>

      <div className="sr-section-head"><h3>What is sold</h3><Seg label="Group by" value={by} onChange={setBy} options={[{ value: "colour", label: "By colour" }, { value: "mix", label: "By combination" }]} /></div>
      <div className="sr-scroller" style={{ marginBottom: 20 }}>
        <table className="sr-table" style={{ "--sr-table-min": "0px" }}>
          <thead><tr><th>{by === "colour" ? "Colour" : "Combination"}</th><th className="n">{by === "colour" ? "Combinations" : "Colours"}</th><th>Sizes</th><th className="n">On hand</th><th className="n">Stock value</th><th className="n">Sold 90d</th><th>Order forms</th></tr></thead>
          <tbody>
            {colours.map((c) => (
              <tr key={c.colour}>
                <td><span className="sr-prodcell">{by === "colour" && <Thumb src={c.image} />}<span className="sr-prodcell-text"><b style={{ whiteSpace: "normal" }}>{c.colour}</b></span></span></td>
                <td className="n">{formatUnits(c.combos)}</td>
                <td><SizeSummary sizes={sortSizes(Object.keys(c.bySize))} stock={c.units > 0 ? { bySize: c.bySize, sizes: sortSizes(Object.keys(c.bySize)), invalidSizes: [] } : undefined} /></td>
                <td className="n"><b>{formatUnits(c.units)}</b></td>
                <td className="n">{c.value ? formatInr(c.value) : "—"}</td>
                <td className="n">{formatUnits(c.sold)}</td>
                <td>{designOff || (by === "colour" && !c.pick.colourId) ? <span className="sr-muted">{p.is_draft ? "Draft" : designOff ? "Design is off" : "—"}</span>
                  : <SaleSwitch state={stateOf(c.rows)} label={`${c.colour} on the order forms`} disabled={!canEditProducts}
                      onChange={(on) => setSale({ id: designId, name: `${p.name} - ${c.colour}`, pick: c.pick }, on)} />}</td>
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
              <thead><tr><th>Location</th><th className="n">Units</th><th className="n">Stock value</th></tr></thead>
              <tbody>
                {locations.map((l) => <tr key={l.id}><td>{l.name}</td><td className="n">{formatUnits(l.units)}</td><td className="n">{formatInr(l.value)}</td></tr>)}
                {unassigned > 0 && <tr><td>Not placed yet</td><td className="n">{formatUnits(unassigned)}</td><td className="n">{formatInr(combos.reduce((a, c) => a + valueOf(c.product, ledger.placementById[c.id]?.unassignedBySize), 0))}</td></tr>}
                {!locations.length && !unassigned && <tr><td colSpan={3} className="sr-empty">No ready pieces of this design anywhere: every order is made to order.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div className="sr-section-head"><h3>Combinations</h3><span className="sr-muted">Open one for its stock by location and size, and its history.</span></div>
      <div className="sr-scroller">
        <table className="sr-table sr-rtable" style={{ "--sr-table-min": "900px" }}>
          <thead><tr><th>Combination</th><th>Sizes</th><th className="n">On hand</th><th className="n">MRP</th><th className="n">Stock value</th><th className="n">Sold 90d</th><th>Status</th><th>Order forms</th></tr></thead>
          <tbody>
            {combos.map((c) => (
              <tr key={c.id} className="is-link" onClick={() => openProduct(c.id)}>
                <td className="is-primary" style={{ whiteSpace: "normal" }}><b>{comboLabel(c)}</b><div className="sr-muted" style={{ fontSize: 12 }}>{c.product.sku_id || "No SKU"}</div></td>
                <td data-label="Sizes" className="is-wide"><SizeSummary sizes={c.stock.sizes} stock={c.stock.total > 0 ? c.stock : undefined} /></td>
                <td data-label="On hand" className="n">{formatUnits(c.stock.total)}</td>
                <td data-label="MRP" className="n">{c.price ? formatInr(c.price) : "—"}</td>
                <td data-label="Stock value" className="n">{c.value ? formatInr(c.value) : "—"}</td>
                <td data-label="Sold 90d" className="n">{formatUnits(c.sold90)}</td>
                <td data-label="Status"><StockBadge status={c.status} /></td>
                <td data-label="Order forms" onClick={(e) => e.stopPropagation()}>{designOff || c.product.switched_off ? <span className="sr-muted">{p.is_draft ? "Draft" : c.product.switched_off ? "Not sold any more" : "Design is off"}</span>
                  : <SaleSwitch state={saleState(c)} label={`${comboLabel(c)} on the order forms`} disabled={!canEditProducts}
                      onChange={(on) => setSale({ id: designId, name: `${p.name} - ${comboLabel(c)}`, pick: { combo: c.product.combo, colourId: c.product.combo.colour_id } }, on)} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}
