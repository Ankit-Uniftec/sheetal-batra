import {
  EXCHANGE_REASONS, reasonOf, exchangeEligibility, inExchangeWindow, returnedValue, exchangeMoney,
  exchangeOrderNo, buildSameProductOrder, isExchangeOrder, nonReturnableReasons, cleanError,
} from "./exchange";
import { getBarcodeRoot } from "./barcodeService";
import { isSaleOrder, isRevenueOrder } from "./revenue";

jest.mock("../lib/supabaseClient", () => ({ supabase: {} }));

const NOW = new Date("2026-12-10T12:00:00Z").getTime();
const hoursAgo = (h) => new Date(NOW - h * 36e5).toISOString();
const delivered = (over = {}) => ({
  status: "delivered", delivered_at: hoursAgo(10), created_at: hoursAgo(24 * 20), delivery_country: "India",
  net_total: 18000, grand_total: 20000,
  items: [{ product_name: "Aabisah", size: "S", price: 18000, quantity: 1 }, { product_name: "Potli", price: 2000 }],
  ...over,
});

test("reasons: the current ones are kept and the new ones added, with two our-fault reasons", () => {
  const codes = EXCHANGE_REASONS.map((r) => r.value);
  ["fit_not_meet_expectations", "style_preference_changed", "fabric_or_finish_concern", "color_variation",
    "client_not_like_product", "client_not_like_quality", "other"].forEach((c) => expect(codes).toContain(c));
  ["size_issue", "defect_damage", "wrong_item"].forEach((c) => expect(codes).toContain(c));
  expect(EXCHANGE_REASONS.filter((r) => r.ourFault).map((r) => r.value)).toEqual(["defect_damage", "wrong_item"]);
  expect(reasonOf("nope")).toBe(null);
});

test("window: 72 hours after delivery; gifting 30 days from purchase; only delivered orders", () => {
  expect(inExchangeWindow(delivered(), NOW)).toBe(true);
  expect(inExchangeWindow(delivered({ delivered_at: hoursAgo(73) }), NOW)).toBe(false);
  expect(inExchangeWindow(delivered({ is_gifting: true, delivered_at: hoursAgo(200), created_at: hoursAgo(24 * 29) }), NOW)).toBe(true);
  expect(inExchangeWindow(delivered({ is_gifting: true, created_at: hoursAgo(24 * 31) }), NOW)).toBe(false);
  expect(inExchangeWindow(delivered({ status: "dispatched" }), NOW)).toBe(false);
});

test("eligibility: outside the rules only our-fault exchanges, with the reasons listed", () => {
  expect(exchangeEligibility(delivered(), NOW)).toMatchObject({ canOpen: true, normalOk: true, problems: [] });
  const late = exchangeEligibility(delivered({ delivered_at: hoursAgo(100), payment_order_type: "Custom" }), NOW);
  expect(late.canOpen).toBe(true);
  expect(late.normalOk).toBe(false);
  expect(late.problems).toEqual(["Custom order", "More than 72 hours since delivery"]);
  expect(exchangeEligibility(delivered({ status: "order_received" }), NOW).canOpen).toBe(false);
  expect(nonReturnableReasons(delivered({ delivery_country: "UAE", store_credit_used: 10 }))).toEqual(["International order", "Store credit order"]);
});

test("returned value: the items' share of what was paid (after discount)", () => {
  expect(returnedValue(delivered(), [0])).toBe(16200);
  expect(returnedValue(delivered(), [1])).toBe(1800);
  expect(returnedValue(delivered(), [0, 1])).toBe(18000);
  expect(returnedValue(delivered(), [])).toBe(0);
  expect(returnedValue(delivered(), [5])).toBe(0);
});

test("money: dearer pays the difference, cheaper leaves store credit", () => {
  expect(exchangeMoney(25000, 16200)).toEqual({ used: 16200, payable: 8800, leftOver: 0 });
  expect(exchangeMoney(12000, 16200)).toEqual({ used: 12000, payable: 0, leftOver: 4200 });
  expect(exchangeMoney(16200, 16200)).toEqual({ used: 16200, payable: 0, leftOver: 0 });
});

test("numbers and barcodes: -E, -E2, and an alteration of an exchange", () => {
  expect(exchangeOrderNo("SB-DLC-0726-003625", 1)).toBe("SB-DLC-0726-003625-E");
  expect(exchangeOrderNo("SB-DLC-0726-003625", 2)).toBe("SB-DLC-0726-003625-E2");
  expect(getBarcodeRoot("SB-DLC-0726-003625-E")).toEqual({ storeCode: "DLC", seqPart: "003625E" });
  expect(getBarcodeRoot("SB-LDHC-0726-000012-E2")).toEqual({ storeCode: "LDHC", seqPart: "000012E2" });
  expect(getBarcodeRoot("SB-DLC-0726-003625-E-A")).toEqual({ storeCode: "DLC", seqPart: "003625EA" });
  // unchanged
  expect(getBarcodeRoot("SB-DLC-0726-003625")).toEqual({ storeCode: "DLC", seqPart: "003625" });
  expect(getBarcodeRoot("SB-DLC-0726-003625-A2")).toEqual({ storeCode: "DLC", seqPart: "003625A2" });
  expect(isExchangeOrder({ order_no: "SB-DLC-0726-003625-E2" })).toBe(true);
  expect(isExchangeOrder({ order_no: "SB-DLC-0726-003625-A" })).toBe(false);
});

test("same-product exchange order: chosen items in their new size, the original's client and delivery", () => {
  const o = buildSameProductOrder({ ...delivered(), delivery_name: "Client", salesperson: "Old SA", salesperson_store: "GK Delhi Store" },
    [0], { 0: "M" }, { name: "New SA", email: "SA@X.COM", store: "GK Delhi Store" });
  expect(o.items).toEqual([{ product_name: "Aabisah", size: "M", price: 18000, quantity: 1, exchanged_from_size: "S" }]);
  expect(o).toMatchObject({ delivery_name: "Client", salesperson: "New SA", salesperson_email: "sa@x.com", total_quantity: 1 });
});

test("an exchange order counts its difference in revenue but is not a new sale", () => {
  const ex = { status: "order_received", is_exchange: true, order_no: "SB-DLC-0726-003625-E", net_total: 8800 };
  expect(isRevenueOrder(ex)).toBe(true);
  expect(isSaleOrder(ex)).toBe(false);
});

test("database errors are shown without the PL/pgSQL context", () => {
  expect(cleanError({ message: "Choose a reason.\nCONTEXT: PL/pgSQL function" })).toBe("Choose a reason.");
});
