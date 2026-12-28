import { useMemo } from "react";
import {
  buildVariantIndex, stockFor, stockStatus, sizesOut, sortSizes, salesSummary,
  integrityFindings, integrityCount, isOpenStockOrder, productType, sizeLabel,
  buildPlacementIndex, placementFor, saleCandidates, assignedOrderLines, groupTransfers, receiptsByOrder,
  TYPE_LXRTS, TYPE_CUSTOM, TYPE_MTO, isDesignRow, groupDesignRows,
} from "./stockRoomModel";
import { unitPrice, valueOf } from "./designStockRows";

// ============================================================
// One memoised view over the loaded rows, shared by every screen so the
// Overview, Stock and Products screens can never disagree about a number.
// ============================================================

export default function useStockRoomView(data, salesDays, ledger) {
  const base = useMemo(() => {
    if (!data) return null;
    const variantIndex = buildVariantIndex(data.variants);
    const sales90 = salesSummary(data.recentOrders, { days: 90 });
    const productsById = {};

    const rows = data.products.map((product) => {
      productsById[product.id] = product;
      const stock = stockFor(product, variantIndex);
      const price = unitPrice(product);
      return {
        id: product.id,
        product,
        type: stock.type,
        stock,
        status: stockStatus(stock, { design: product.design_combo === true }),
        sizesOut: sizesOut(stock),
        sold90: sales90.byProduct[product.id]?.units || 0,
        price,
        value: !stock.tracked || stock.unlimited ? 0 : stock.bySize ? valueOf(product, stock.bySize) : stock.total * price,
      };
    }).sort((a, b) => String(a.product.name).localeCompare(String(b.product.name)));

    const rowsById = {};
    rows.forEach((r) => { rowsById[r.id] = r; });
    const tracked = rows.filter((r) => r.stock.tracked);
    const counted = tracked.filter((r) => !r.stock.unlimited);

    const lxrtsSizes = sortSizes(
      rows.filter((r) => r.type === TYPE_LXRTS).flatMap((r) => r.stock.sizes)
    );

    // Keyed by display label, so XXL/2XL, CUSTOM/Custom and anything above 6XL
    // each chart as one size.
    const heldBySize = {};
    rows.forEach((r) => {
      if (!r.stock.bySize) return;
      Object.entries(r.stock.bySize).forEach(([s, q]) => { const l = sizeLabel(s); heldBySize[l] = (heldBySize[l] || 0) + q; });
    });

    const variantsByProduct = {};
    (data.variants || []).forEach((v) => { (variantsByProduct[v.product_id] || (variantsByProduct[v.product_id] = [])).push(v); });

    const findings = integrityFindings(data.products, variantIndex, data.variants);

    // Old Warehouses-tab records: product + warehouse + quantity, no size.
    const legacyByWarehouse = {};
    const legacyByProduct = {};
    (data.warehouseStock || []).forEach((ws) => {
      const qty = Number(ws.quantity) || 0;
      if (!ws.warehouse_id || !ws.product_id || qty === 0) return;
      (legacyByWarehouse[ws.warehouse_id] || (legacyByWarehouse[ws.warehouse_id] = [])).push(ws);
      (legacyByProduct[ws.product_id] || (legacyByProduct[ws.product_id] = [])).push(ws);
    });

    // Design combinations count per size like LXRTS, but are reported as designs.
    const count = (type) => rows.filter((r) => r.type === type && !isDesignRow(r)).length;
    // Sales of a design whose combination is not known, or is not listed any more, count on the design.
    const designSales = {};
    Object.entries(sales90.byProduct).forEach(([key, p]) => {
      if (rowsById[key]) return;
      const id = key.split("~")[0];
      designSales[id] = (designSales[id] || 0) + p.units;
    });
    const grouped = (list) => {
      const out = groupDesignRows(list);
      out.forEach((g) => { if (g.isDesignGroup) g.sold90 += designSales[g.id] || 0; });
      return out;
    };
    const designRows = rows.filter(isDesignRow);
    const rowsGrouped = grouped(rows);
    const designGroups = rowsGrouped.filter((r) => r.isDesignGroup);
    const trackedGrouped = grouped(tracked);

    return {
      rows,
      rowsById,
      archived: data.archived || [],
      tags: data.tags || { ready: false, categories: [] }, // Gender and Category (r60_01)
      tracked,
      trackedGrouped,
      rowsGrouped,
      productsById,
      variantIndex,
      variantsByProduct,
      lxrtsSizes,
      heldBySize,
      findings,
      integrityTotal: integrityCount(findings),
      legacyByWarehouse,
      legacyByProduct,
      totals: {
        designs: rows.length,
        lxrts: count(TYPE_LXRTS),
        custom: count(TYPE_CUSTOM),
        mto: count(TYPE_MTO),
        trackedUnits: counted.reduce((a, r) => a + r.stock.total, 0),
        lxrtsUnits: counted.filter((r) => r.type === TYPE_LXRTS && !isDesignRow(r)).reduce((a, r) => a + r.stock.total, 0),
        designModels: designGroups.length,
        designCombos: designRows.length,
        designUnits: designRows.reduce((a, r) => a + r.stock.total, 0),
        designsWithStock: designGroups.filter((g) => g.stock.total > 0).length,
        drafts: designGroups.filter((g) => g.product.is_draft).length,
        customUnits: counted.filter((r) => r.type === TYPE_CUSTOM).reduce((a, r) => a + r.stock.total, 0),
        value: counted.reduce((a, r) => a + r.value, 0),
        out: counted.filter((r) => r.status === "out").length,
        low: counted.filter((r) => r.status === "low").length,
      },
      openStockOrders: data.stockOrders.filter(isOpenStockOrder),
    };
  }, [data]);

  const sales = useMemo(() => {
    if (!data || !base) return null;
    const summary = salesSummary(data.recentOrders, { days: salesDays });
    // Only designs the Stock Room tracks; Made to order sales are not stock.
    const trackedIds = new Set(base.tracked.map((r) => r.id));
    let trackedUnits = 0;
    const trackedBySize = {};
    const designIds = new Set(base.trackedGrouped.filter((g) => g.isDesignGroup).map((g) => g.id));
    Object.entries(summary.byProduct).forEach(([pid, p]) => {
      if (!trackedIds.has(pid)) {
        if (designIds.has(pid.split("~")[0])) trackedUnits += p.units;
        return;
      }
      trackedUnits += p.units;
      if (productType(base.productsById[pid]) !== TYPE_LXRTS) return;
      Object.entries(p.bySize).forEach(([s, q]) => { const l = sizeLabel(s); trackedBySize[l] = (trackedBySize[l] || 0) + q; });
    });
    return { ...summary, trackedUnits, trackedBySize };
  }, [data, base, salesDays]);

  // Where units are, from the Stock Room's own tables. `installed: false` when
  // the SQL has not been run on this database: every screen then shows totals
  // only, exactly as before location tracking existed.
  const ledgerView = useMemo(() => {
    if (!base) return null;
    if (!ledger || !ledger.installed) return { installed: false, ready: !!ledger };

    const index = buildPlacementIndex(ledger.placed);
    const locationsById = {};
    ledger.locations.forEach((l) => { locationsById[l.id] = l; });
    // The "In transit" row holds units between a send and a receive. It is not
    // a place anyone picks, so every list of locations leaves it out.
    const transit = ledger.locations.find((l) => l.kind === "transit");
    const transitId = transit ? transit.id : null;
    const locations = ledger.locations.filter((l) => l.is_active && l.kind !== "transit");

    const placementById = {};
    let unassignedUnits = 0;
    let toAssignUnits = 0;
    const toAssign = [];
    const assignedKeys = assignedOrderLines(ledger.movements);

    base.tracked.forEach((r) => {
      const p = placementFor(r.id, r.stock, index);
      placementById[r.id] = p;
      unassignedUnits += p.unassigned;
      toAssignUnits += p.toAssign;
      if (!p.toAssign) return;
      const isCustom = r.type === TYPE_CUSTOM;
      const sizes = isCustom ? [""] : Object.keys(p.toAssignBySize);
      sizes.forEach((size) => {
        toAssign.push({
          row: r,
          size,
          qty: isCustom ? p.toAssign : p.toAssignBySize[size],
          candidates: saleCandidates({ productId: r.id, size, isCustom }, data.recentOrders, assignedKeys, locations),
        });
      });
    });

    // What each place holds: pieces, their value at MRP, designs, and one-off
    // pieces. `hidden` are units recorded on a product that was archived since.
    const archivedById = {};
    (data.archived || []).forEach((p) => { archivedById[p.id] = p; });
    const designOf = (id) => base.productsById[id]?.design_product_id || String(id).split("~")[0];
    const statsAt = (loc) => {
      const designs = new Set();
      let units = 0; let value = 0; let hidden = 0;
      Object.entries(index.byLocation[loc] || {}).forEach(([pid, sizes]) => {
        const n = Object.values(sizes).reduce((a, q) => a + q, 0);
        if (!n) return;
        units += n;
        designs.add(designOf(pid));
        const row = base.rowsById[pid];
        if (!row) hidden += n;
        value += row ? valueOf(row.product, sizes) : n * (Number(archivedById[String(pid).split("~")[0]]?.base_price) || 0);
      });
      const pieces = (ledger.customPieces || []).filter((p) => p.location_id === loc);
      return { units, value, hidden, designs: designs.size, pieces: pieces.length, pieceValue: pieces.reduce((a, p) => a + (Number(p.price) || 0), 0) };
    };
    const locationStats = {};
    locations.forEach((l) => { locationStats[l.id] = statsAt(l.id); });
    const transitStats = transitId ? statsAt(transitId) : { units: 0, value: 0, hidden: 0, designs: 0, pieces: 0, pieceValue: 0 };
    const customPieces = ledger.customPieces || [];

    const collectionsById = {};
    (ledger.collections || []).forEach((c) => { collectionsById[c.id] = c; });
    const collectionsByProduct = {};
    (ledger.productCollections || []).forEach((pc) => {
      (collectionsByProduct[pc.product_id] || (collectionsByProduct[pc.product_id] = [])).push(pc.collection_id);
    });
    // A design's collections belong to each of its combination rows too.
    base.rows.forEach((r) => {
      if (isDesignRow(r) && collectionsByProduct[r.product.design_product_id]) collectionsByProduct[r.id] = collectionsByProduct[r.product.design_product_id];
    });

    let inTransitUnits = 0;
    if (transitId) {
      Object.values(index.byLocation[transitId] || {}).forEach((sizes) => Object.values(sizes).forEach((q) => { inTransitUnits += q; }));
    }

    return {
      installed: true,
      ready: true,
      index,
      transitId,
      locations,
      locationsById,
      locationStats,
      transitStats,
      archivedById,
      customPieces,
      groups: ledger.groups || [],
      groupsReady: ledger.groupsReady === true,
      placementById,
      toAssign: toAssign.sort((a, b) => (b.candidates[0] ? new Date(b.candidates[0].order.created_at) : 0)
        - (a.candidates[0] ? new Date(a.candidates[0].order.created_at) : 0)),
      assignedKeys,
      movements: ledger.movements,
      // Sizes that were ever kept ready: "row|size".
      everHeld: new Set(ledger.movements.filter((m) => m.delta > 0).map((m) => `${m.product_id}|${sizeLabel(m.size)}`)),
      transfers: groupTransfers(ledger.movements, transitId),
      receipts: receiptsByOrder(ledger.movements),
      shopifyUnsent: ledger.movements.filter((m) => ["pending", "not_sent", "failed"].includes(m.shopify_status)),
      collections: ledger.collections || [],
      collectionsById,
      collectionsByProduct,
      totals: {
        placedUnits: Object.values(locationStats).reduce((a, s) => a + s.units, 0),
        inTransitUnits,
        unassignedUnits,
        toAssignUnits,
        placedValue: Object.values(locationStats).reduce((a, s) => a + s.value, 0),
        customPieces: customPieces.length,
        customPieceValue: customPieces.reduce((a, p) => a + (Number(p.price) || 0), 0),
      },
      loadedAt: ledger.loadedAt,
    };
  }, [base, ledger, data]);

  return base ? { ...base, sales, ledger: ledgerView } : null;
}
