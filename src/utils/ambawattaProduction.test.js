/**
 * Ambawatta production split (utils/ambawattaProduction.js).
 *
 * What must never break, silently:
 *   * the Ambawatta Production Head sees every Ambawatta order — store orders,
 *     ready stock, stock orders raised by the Ambawatta SA, and bulk / picker
 *     stock orders assigned to her — and nothing else;
 *   * no other production designation sees any of them (exclusive, unlike the
 *     additive stock-head override in stockProductionHead.js);
 *   * production alerts about them reach her only; management alerts stay.
 */
import {
  AMBAWATTA_HEAD_DESIGNATION as AMB_HEAD,
  isAmbawattaHead,
  isAmbawattaProductionOrder,
  ambawattaProductionScope,
  routeAlertRecipients,
} from "./ambawattaProduction";
import { scopeOrdersToDesignation, getOrderChannelKey, getOrderChannelLabel } from "./barcodeService";
import { STOCK_HEAD_OPTIONS, isValidStockHeadDesignation } from "./stockProductionHead";

const OFFLINE = "Offline Production Head";
const ONLINE = "Online Production Head";
const B2B = "B2B Production Head";

// Ambawatta orders, one per way an order becomes one.
const ambStore = { id: "a1", order_no: "SB-AMB-1226-000001", salesperson_store: "Ambawatta Store" };
const ambLxrts = { id: "a2", order_no: "SB-AMB-1226-000002", salesperson_store: "Ambawatta Store", items: [{ sync_enabled: true }] };
const ambSaStock = { id: "a3", order_no: "SB-STOCK-1226-000003", is_stock_order: true, salesperson_store: "Ambawatta Store" };
const ambBulkStock = { id: "a4", order_no: "SB-STOCK-1226-000004", is_stock_order: true, production_head_designation: AMB_HEAD };
const ambB2bStock = { id: "a5", order_no: "SB-B2BSTOCK-1226-000005", is_stock_order: true, is_b2b: true, production_head_designation: AMB_HEAD };
// The Ambawatta stock channel: the number alone is enough, whatever else the row says.
const ambChannelStock = { id: "a6", order_no: "SB-AMBSTOCK-1226-000012", is_stock_order: true };

// Everyone else's.
const gkStore = { id: "o1", order_no: "SB-GK2-1226-000006", salesperson_store: "GK Delhi Store" };
const oldDelhi = { id: "o2", order_no: "SB-DLC-1126-000007", salesperson_store: "Delhi Store" };
const plainStock = { id: "o3", order_no: "SB-STOCK-1226-000008", is_stock_order: true, salesperson_store: "GK Delhi Store" };
const offlineStock = { id: "o4", order_no: "SB-STOCK-1226-000009", is_stock_order: true, production_head_designation: OFFLINE };
const website = { id: "o5", order_no: "SB-WEB-1226-000010", items: [{ sync_enabled: true }] };
const b2bOrder = { id: "o6", order_no: "SB-B2B-1226-000011", is_b2b: true };

const AMB = [ambStore, ambLxrts, ambSaStock, ambBulkStock, ambB2bStock, ambChannelStock];
const OTHERS = [gkStore, oldDelhi, plainStock, offlineStock, website, b2bOrder];
const ALL = [...AMB, ...OTHERS];
const ids = (list) => list.map((o) => o.id).sort();

test("every way an order becomes Ambawatta is recognised", () => {
  AMB.forEach((o) => expect(isAmbawattaProductionOrder(o)).toBe(true));
  OTHERS.forEach((o) => expect(isAmbawattaProductionOrder(o)).toBe(false));
  expect(isAmbawattaProductionOrder(null)).toBe(false);
});

test("an Ambawatta store name on a NON-stock order of another store does not count", () => {
  // Only stock orders are matched by store: a customer order is matched by its
  // number, which is what generate_order_no gives the store.
  expect(isAmbawattaProductionOrder({ order_no: "SB-GK2-1226-1", salesperson_store: "Ambawatta Store" })).toBe(false);
});

test("the head designation on a non-stock order is ignored", () => {
  expect(isAmbawattaProductionOrder({ order_no: "SB-GK2-1226-1", production_head_designation: AMB_HEAD })).toBe(false);
});

test("the Ambawatta head sees every Ambawatta order and nothing else", () => {
  expect(ids(ambawattaProductionScope(ALL, AMB_HEAD))).toEqual(ids(AMB));
  expect(ids(scopeOrdersToDesignation(ALL, AMB_HEAD))).toEqual(ids(AMB));
  expect(isAmbawattaHead("  ambawatta production head ")).toBe(true);
});

test("no other production designation sees any Ambawatta order", () => {
  [OFFLINE, ONLINE, B2B, "Offline Production Assistant", "", null].forEach((d) => {
    const seen = ids(scopeOrdersToDesignation(ALL, d));
    AMB.forEach((o) => expect(seen).not.toContain(o.id));
  });
});

test("everyone else's orders are scoped exactly as before", () => {
  // Same results as without Ambawatta orders in the list at all.
  [OFFLINE, ONLINE, B2B].forEach((d) => {
    expect(ids(scopeOrdersToDesignation(ALL, d))).toEqual(ids(scopeOrdersToDesignation(OTHERS, d)));
  });
  expect(ids(scopeOrdersToDesignation(ALL, OFFLINE))).toEqual(["o1", "o2", "o3", "o4"]);
});

test("Mehreen can be picked as a stock-order head", () => {
  expect(STOCK_HEAD_OPTIONS.map((h) => h.designation)).toContain(AMB_HEAD);
  expect(isValidStockHeadDesignation(AMB_HEAD)).toBe(true);
});

// ── Alerts ────────────────────────────────────────────────────────────
const ORDER_PLACED = [
  { designation: "Offline Production Head", channel: "in_app" },
  { designation: "Offline Production Assistant", channel: "in_app" },
];
const DUE_TODAY = [
  { designation: "Production Manager", channel: "both" },
  { designation: "Offline Production Head", channel: "both" },
  { role: "coo", channel: "both" },
  { email: "sa@example.com", channel: "in_app" },
];

test("production alerts about an Ambawatta order go to the Ambawatta head only", () => {
  expect(routeAlertRecipients(ORDER_PLACED, ambStore)).toEqual([{ designation: AMB_HEAD, channel: "in_app" }]);
  const due = routeAlertRecipients(DUE_TODAY, ambBulkStock);
  expect(due).toEqual([
    { role: "coo", channel: "both" },
    { email: "sa@example.com", channel: "in_app" },
    { designation: AMB_HEAD, channel: "both" },
  ]);
});

test("alerts about other orders are unchanged", () => {
  expect(routeAlertRecipients(ORDER_PLACED, gkStore)).toBe(ORDER_PLACED);
  expect(routeAlertRecipients(DUE_TODAY, plainStock)).toBe(DUE_TODAY);
});

test("an Ambawatta alert with no production recipient is unchanged", () => {
  const mgmt = [{ role: "admin", channel: "in_app" }, { designation: "Sales Manager", channel: "in_app" }];
  expect(routeAlertRecipients(mgmt, ambStore)).toBe(mgmt);
});

test("Ambawatta stock has its own channel key and label", () => {
  expect(getOrderChannelKey(ambChannelStock)).toBe("ambawatta_stock");
  expect(getOrderChannelLabel(ambChannelStock)).toBe("Ambawatta Stock");
  // A stock order still numbered SB-STOCK-… stays retail stock.
  expect(getOrderChannelKey(ambBulkStock)).toBe("retail_stock");
});