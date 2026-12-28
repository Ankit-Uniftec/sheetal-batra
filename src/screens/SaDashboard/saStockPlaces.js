import { placeName } from "../../utils/stockPlaces";
import { storeByName, storeByPrefix } from "../../utils/stores";

// Where a whole design is, for the inventory table and its window.

/** Locations sales associates sell from, their own store first. null when not set up. */
export function saleLocations(locations, storeName) {
  if (!locations) return null;
  const mine = storeByName(storeName)?.key;
  const keyOf = (l) => (l.order_prefixes || []).map(storeByPrefix).find(Boolean)?.key || (l.kind === "store" ? storeByName(l.name)?.key : null);
  return locations.filter((l) => l.for_orders).map((l) => ({ ...l, own: !!mine && keyOf(l) === mine })).sort((a, b) => Number(b.own) - Number(a.own));
}

/**
 * Units per location, size by size, never more than the size's total. What the
 * locations do not account for is the last entry, id null ("to confirm").
 * @returns {{ id, name, fullName, kind, own, qty, sizes: { size, qty }[] }[]}
 */
export function rowPlaces(stock, placement, locations) {
  if (!stock?.tracked || stock.unlimited || !placement) return [];
  const out = locations.map((l) => ({ id: l.id, name: placeName(l), fullName: l.name, kind: l.kind, own: l.own, qty: 0, sizes: [] }));
  const ask = { id: null, name: "", qty: 0, sizes: [] };
  const give = (to, size, qty) => { if (qty > 0) { to.qty += qty; if (size != null) to.sizes.push({ size, qty }); } };
  const fill = (total, lots) => { // lots: [place, size, units there]
    let left = Math.max(0, total);
    lots.forEach(([p, size, n]) => { const q = Math.min(Math.max(0, n || 0), left); give(p, size, q); left -= q; });
    return left;
  };
  if (stock.bySize) {
    Object.entries(stock.bySize).forEach(([size, total]) => give(ask, size, fill(total || 0, out.map((p) => [p, size, placement.byLocation[p.id]?.[size]]))));
  } else { // a custom piece: one total for the design, placed size by size
    give(ask, null, fill(stock.total || 0, out.flatMap((p) => Object.entries(placement.byLocation[p.id] || {}).map(([size, n]) => [p, size, n]))));
  }
  return [...out, ask].filter((p) => p.qty > 0);
}
