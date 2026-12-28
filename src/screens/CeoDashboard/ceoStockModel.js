import { LOW_STOCK_BELOW, canonicalSize, comboLabel, sizeLabel, sortSizes } from "../StockRoom/stockRoomModel";
import { valueOf } from "../StockRoom/designStockRows";

// ============================================================
// The CEO's Stock page, from the Stock Room's own view (useStockRoomView), so
// a number here can never differ from the Stock Room. One row per design: its
// colours and combinations are added together and listed inside it.
// ============================================================

export const TRANSIT = "transit";
export const NOT_PLACED = "not-placed";

const add = (into, key, sizes) => {
  const at = into[key] || (into[key] = {});
  Object.entries(sizes || {}).forEach(([size, n]) => { if (n) at[size] = (at[size] || 0) + n; });
};
export const unitsOf = (sizes) => Object.values(sizes || {}).reduce((a, n) => a + (Number(n) || 0), 0);

/** Where one Stock Room row's pieces are: { place id: { size: pieces } }. */
function placesOf(row, ledger) {
  const out = {};
  const p = ledger?.installed ? ledger.placementById[row.id] : null;
  if (!p) return out;
  Object.entries(p.byLocation).forEach(([loc, sizes]) => add(out, loc === ledger.transitId ? TRANSIT : loc, sizes));
  if (p.unassigned) add(out, NOT_PLACED, row.stock.bySize ? p.unassignedBySize : { "": p.unassigned });
  return out;
}

/**
 * "ok" 5 pieces or more, "low" 1 to 4, "out" had ready pieces before and has
 * none now, "mto" never kept ready (made when it is ordered).
 */
export function levelOf({ units, oneOffs, kept }) {
  if (units >= LOW_STOCK_BELOW) return "ok";
  if (units > 0) return "low";
  if (oneOffs > 0) return "ok";
  return kept ? "out" : "mto";
}

/** One row per design: { id, name, sku, image, units, value, oneOffs, level, places, combos }. */
export function stockDesigns(view) {
  if (!view) return [];
  const { ledger } = view;
  const keptIds = new Set([...(ledger?.everHeld || [])].map((k) => String(k).split("|")[0]));
  const piecesOf = {};
  (ledger?.customPieces || []).forEach((p) => { (piecesOf[p.product_id] || (piecesOf[p.product_id] = [])).push(p); });

  return view.trackedGrouped.filter((g) => !g.stock.unlimited).map((g) => {
    const rows = g.isDesignGroup ? g.combos : [g];
    const places = {};
    const combos = rows.map((r) => {
      const own = placesOf(r, ledger);
      Object.entries(own).forEach(([loc, sizes]) => add(places, loc, sizes));
      return { id: r.id, name: g.isDesignGroup ? comboLabel(r) : "", image: r.product.image_url, units: r.stock.total, value: r.value, bySize: r.stock.bySize || { "": r.stock.total }, places: own, row: r };
    }).filter((c) => c.units > 0 || Object.keys(c.places).length);
    const oneOffList = piecesOf[g.id] || [];
    const row = {
      id: g.id, name: g.product.name, sku: g.product.sku_id || "", image: g.product.image_url, draft: !!g.product.is_draft,
      units: g.stock.total, value: g.value, places, combos, oneOffList, oneOffs: oneOffList.length,
    };
    // An old product is only listed as stock when it is counted, so it was always kept ready.
    return { ...row, level: levelOf({ ...row, kept: !g.isDesignGroup || rows.some((r) => keptIds.has(r.id)) }) };
  });
}

/** The pieces of a design at one place and their value; every place when none is chosen. */
export function heldAt(design, place) {
  if (!place) return { units: design.units, value: design.value, oneOffs: design.oneOffs };
  let units = 0; let value = 0;
  design.combos.forEach((c) => { units += unitsOf(c.places[place]); value += valueOf(c.row.product, c.places[place]); });
  return { units, value, oneOffs: design.oneOffList.filter((p) => p.location_id === place).length };
}

/** Every place that holds something, or is a store, with its pieces and value; pieces with no settled place last. */
export function stockPlaces(view) {
  const ledger = view?.ledger;
  if (!ledger?.installed) return [];
  const groupName = Object.fromEntries((ledger.groups || []).map((g) => [g.id, g.name]));
  const list = ledger.locations.map((l) => {
    const s = ledger.locationStats[l.id] || {};
    return { id: l.id, name: l.name, note: [groupName[l.group_id], l.city].filter(Boolean).join(" · "), store: l.kind === "store", units: s.units || 0, value: s.value || 0, designs: s.designs || 0, oneOffs: s.pieces || 0, hidden: s.hidden || 0 };
  }).sort((a, b) => b.units - a.units || Number(b.store) - Number(a.store) || String(a.name).localeCompare(String(b.name)));
  const loose = [];
  if (ledger.totals.inTransitUnits) loose.push({ id: TRANSIT, name: "On the Way", note: "Sent between locations, not received yet", units: ledger.totals.inTransitUnits, value: ledger.transitStats.value, designs: ledger.transitStats.designs, oneOffs: 0, hidden: 0 });
  if (ledger.totals.unassignedUnits) {
    const rows = view.tracked.filter((r) => ledger.placementById[r.id]?.unassigned);
    const value = rows.reduce((a, r) => { const p = ledger.placementById[r.id]; return a + valueOf(r.product, r.stock.bySize ? p.unassignedBySize : { "": p.unassigned }); }, 0);
    loose.push({ id: NOT_PLACED, name: "Not Placed Yet", note: "Counted, but no location chosen", units: ledger.totals.unassignedUnits, value, designs: new Set(rows.map((r) => r.product.design_product_id || r.id)).size, oneOffs: 0, hidden: 0 });
  }
  return [...list, ...loose];
}

/** { size: pieces } → [["S", 2], ["2XL", 1]] in size order, XXL and 2XL as one size. */
export function sizeList(sizes) {
  const out = {};
  Object.entries(sizes || {}).forEach(([s, n]) => {
    if (!n) return;
    const label = s ? sizeLabel(canonicalSize(s) === "CUSTOM" ? "Custom" : s) : "No size recorded";
    out[label] = (out[label] || 0) + n;
  });
  return sortSizes(Object.keys(out)).map((s) => [s, out[s]]);
}
