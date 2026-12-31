// ============================================================
// AMBAWATTA PRODUCTION (December 2026)
//
// Ambawatta has its own production team, run by the Ambawatta Production Head
// (Mehreen Islam). Every Ambawatta order is produced there, so on the
// production dashboards it belongs to that head ONLY:
//
//   * the Ambawatta Production Head sees every Ambawatta order and nothing else;
//   * every other production view (Offline / Online / B2B heads, generic
//     warehouse users, the Production Manager) no longer shows them.
//
// This is deliberately EXCLUSIVE, unlike the stock-order head override in
// utils/stockProductionHead.js, which only ever adds an order to a head's
// queue. Sales, management and accounts screens are not touched: the SA who
// placed an order still sees it, and revenue still counts it.
//
// An order is an Ambawatta order when ANY of these holds:
//   1. its number says so: SB-AMB-… (every order placed at the store,
//      whatever its type, including ready-stock lines) or SB-AMBSTOCK-…
//      (Ambawatta stock, its own stock channel);
//   2. it is a stock order assigned to the Ambawatta head (the head picker on
//      the stock-order form, or older imports numbered SB-STOCK-…);
//   3. it is a stock order raised by an Ambawatta SA (salesperson_store).
//
// Mirrors db/meeting_points/r53_01_ambawatta_production_head.sql (the head
// designation, the stock-order constraint and the escalation routing) and
// r53_03_ambawatta_stock_channel.sql (the SB-AMBSTOCK-… numbers).
// ============================================================
import { salespersonStoreIs, storeByName, storeByPrefix, storeNameOf } from "./stores";

export const AMBAWATTA_HEAD_DESIGNATION = "Ambawatta Production Head";

const norm = (v) => String(v || "").trim().toLowerCase();

/** Is this designation the Ambawatta Production Head? */
export function isAmbawattaHead(designation) {
  return norm(designation) === norm(AMBAWATTA_HEAD_DESIGNATION);
}

/** The order-number code for Ambawatta stock: SB-AMBSTOCK-MMYY-NNNNNN. */
export const AMBAWATTA_STOCK_PREFIX = "AMBSTOCK";

/** The store code inside an order number: "SB-AMB-1226-000001" -> "AMB". */
const orderNoStoreCode = (orderNo) => String(orderNo || "").split("-")[1] || "";

/** Does this order belong to Ambawatta production? See the header for the rules. */
export function isAmbawattaProductionOrder(order) {
  if (!order) return false;
  const code = orderNoStoreCode(order.order_no);
  if (code.toUpperCase() === AMBAWATTA_STOCK_PREFIX) return true;
  if (storeByPrefix(code)?.key === "ambawatta") return true;
  if (!order.is_stock_order) return false;
  if (isAmbawattaHead(order.production_head_designation)) return true;
  return storeByName(order.salesperson_store)?.key === "ambawatta";
}

/**
 * The store an order belongs to, for the Store column and filter of the order
 * lists. Imported Ambawatta stock orders carry no store name, so without this
 * they were missing when "Ambawatta Store" was chosen.
 */
const AMBAWATTA_STORE = "Ambawatta Store";
export const orderStoreName = (order) => (isAmbawattaProductionOrder(order) ? AMBAWATTA_STORE : storeNameOf(order?.salesperson_store));
export const orderStoreIs = (order, label) => (isAmbawattaProductionOrder(order) ? label === AMBAWATTA_STORE : salespersonStoreIs(order, label));

// The production people a notification may name by designation. For an
// Ambawatta order they are all replaced by the Ambawatta Production Head, so
// its alerts reach Mehreen only. Sales, management and escalation contacts
// are not production and are left as they are.
const PRODUCTION_ALERT_DESIGNATIONS = [
  "Offline Production Head",
  "Offline Production Assistant",
  "Online Production Head",
  "Online Production Assistant",
  "B2B Production Head",
  "Production Manager",
].map(norm);

/** Does this recipient config name a production person by designation? */
export const isProductionAlertRecipient = (config) =>
  !!config && !config.email && PRODUCTION_ALERT_DESIGNATIONS.includes(norm(config.designation));

/**
 * The recipient configs for a notification about `order`: unchanged for any
 * other order; for an Ambawatta order every production designation becomes
 * one Ambawatta Production Head entry (on the most urgent channel asked for).
 */
export function routeAlertRecipients(configs, order) {
  if (!Array.isArray(configs) || !isAmbawattaProductionOrder(order)) return configs;
  const production = configs.filter(isProductionAlertRecipient);
  if (!production.length) return configs;
  const channel = production.some((c) => c.channel === "both") ? "both" : (production[0].channel || "in_app");
  return [
    ...configs.filter((c) => !isProductionAlertRecipient(c)),
    { designation: AMBAWATTA_HEAD_DESIGNATION, channel },
  ];
}

/**
 * The orders a production view may show for the viewer's designation:
 * only Ambawatta orders for the Ambawatta head, everything except them for
 * anyone else. Returns a new array; never mutates.
 */
export function ambawattaProductionScope(orders, designation) {
  if (!Array.isArray(orders)) return [];
  return isAmbawattaHead(designation)
    ? orders.filter(isAmbawattaProductionOrder)
    : orders.filter((o) => !isAmbawattaProductionOrder(o));
}
