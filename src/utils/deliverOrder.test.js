import { canMarkDelivered } from "./deliverOrder";

jest.mock("../lib/supabaseClient", () => ({ supabase: {} }));
jest.mock("./barcodeService", () => ({ markShipmentDelivered: jest.fn() }));
jest.mock("./paymentProofs", () => ({ uploadPaymentProof: jest.fn() }));

// SB-LDHC-1126-014441: returned for store credit, but still offered "Mark Delivered".
test.each(["return_store_credit", "Return_store_credit", "partial_return", "returned", "refund_requested"])(
  "a %s order was already delivered, so it cannot be marked delivered again",
  (status) => expect(canMarkDelivered({ status })).toBe(false)
);

test.each(["delivered", "cancelled", "exchange_return", "revoked"])("a %s order stays closed", (status) =>
  expect(canMarkDelivered({ status })).toBe(false));

test.each(["order_received", "pending", "in_production", "completed", "dispatched"])("a %s order can still be handed over", (status) =>
  expect(canMarkDelivered({ status })).toBe(true));

test("no order", () => expect(canMarkDelivered(null)).toBe(false));
