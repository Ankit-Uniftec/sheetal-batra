import { b2bState, buildPartners, canEditB2b, editHoursLeft, isB2bSale, remarksWithoutNotes } from "./b2bModel";
import { editSessionOf } from "./b2bEdit";

jest.mock("../../lib/supabaseClient", () => ({ supabase: {} }));

const NOW = new Date("2026-12-14T12:00:00Z").getTime();
const ago = (h) => new Date(NOW - h * 3600000).toISOString();
const order = (x = {}) => ({ id: "1", is_b2b: true, status: "order_received", approval_status: "approved", b2b_order_type: "Buyout", created_at: ago(5), grand_total: 1000, ...x });

describe("where an order stands", () => {
  test.each([
    [{ approval_status: "pending" }, "Awaiting Approval"],
    [{ approval_status: null }, "Awaiting Approval"],
    [{ approval_status: "rejected" }, "Rejected"],
    [{}, "Approved"],
    [{ approval_status: "approved", status: "cancelled" }, "Cancelled"],
    [{ approval_status: "approved", status: "revoked" }, "Cancelled"],
    // Orders from before approvals existed still say "pending" although they were delivered.
    [{ approval_status: "pending", status: "delivered" }, "Delivered"],
  ])("%p reads %s", (x, label) => expect(b2bState(order(x))).toBe(label));
});

describe("who can edit", () => {
  test("rejected: the executive, at any time", () => expect(canEditB2b(order({ approval_status: "rejected", created_at: ago(900) }), "executive", NOW)).toBe(true));
  test("awaiting approval: within 30 hours of submitting", () => {
    expect(canEditB2b(order({ approval_status: "pending", created_at: ago(29) }), "executive", NOW)).toBe(true);
    expect(canEditB2b(order({ approval_status: "pending", created_at: ago(31) }), "executive", NOW)).toBe(false);
    expect(canEditB2b(order({ approval_status: "pending", created_at: ago(90), submitted_for_approval_at: ago(2) }), "executive", NOW)).toBe(true);
    expect(editHoursLeft(order({ approval_status: "pending", created_at: ago(29.5) }), NOW)).toBe(1);
  });
  test("approved: merchandisers only", () => {
    expect(canEditB2b(order(), "merchandiser", NOW)).toBe(true);
    expect(canEditB2b(order(), "executive", NOW)).toBe(false);
  });
  test.each(["gm", "production", null])("%s only looks", (role) => expect(canEditB2b(order({ approval_status: "rejected" }), role, NOW)).toBe(false));
  test.each([{ status: "delivered" }, { status: "cancelled" }, { production_status: "dispatched" }, { is_stock_order: true }])("never %p", (x) =>
    expect(canEditB2b(order(x), "merchandiser", NOW)).toBe(false));
});

test("stock, gifts, consignment and cancelled orders are not sales", () => {
  expect(isB2bSale(order())).toBe(true);
  [{ is_stock_order: true }, { b2b_order_type: "Partner Gifting" }, { b2b_order_type: "Consignment" }, { status: "cancelled" }]
    .forEach((x) => expect(isB2bSale(order(x))).toBe(false));
});

test("partners add up their own orders", () => {
  const rows = buildPartners([order({ vendor_id: "a" }), order({ vendor_id: "a", b2b_order_type: "Consignment", grand_total: 300 }), order({ vendor_id: "b", grand_total: 5000, approval_status: "pending" })],
    { a: { store_brand_name: "Alpha" }, b: { store_brand_name: "Beta" } });
  expect(rows.map((r) => [r.name, r.orders, r.sales, r.consignment, r.waiting])).toEqual([["Beta", 1, 5000, 0, 1], ["Alpha", 2, 1000, 300, 0]]);
});

describe("opening an order for editing", () => {
  const partner = { id: "v1", credit_limit: 100, current_credit_used: 40 };
  test("keeps the collector discount", () => {
    const s = editSessionOf(order({ markdown_percent: 30, discount_percent: 10, discount_code: "COL10" }), partner).b2bVendorData;
    expect(s).toMatchObject({ discountPercent: 30, collectorDiscount: 10, collectorCode: "COL10", collectorApplied: true, availableCredit: 60 });
  });
  test("does not repeat the delivery note in the remarks", () => {
    expect(remarksWithoutNotes("Call first\n\nLeave at gate", "Leave at gate")).toBe("Call first");
    expect(remarksWithoutNotes("Leave at gate\n\nLeave at gate", "Leave at gate")).toBe("");
    expect(remarksWithoutNotes("Call first", "")).toBe("Call first");
    const s = editSessionOf(order({ comments: "Call first\n\nLeave at gate", delivery_notes: "Leave at gate" }), partner);
    expect([s.b2bVendorData.remarks, s.b2bOrderDetailsData.orderNotes]).toEqual(["Call first", "Leave at gate"]);
  });
  test("a gift stays a gift, with its purpose", () => {
    const s = editSessionOf(order({ b2b_order_type: "Partner Gifting", gift_recipient_name: "Test Person", comments: "Partner Gifting — Purpose: Festive gifting · POC: Asha\n\nWrap it\n\nRing bell", delivery_notes: "Ring bell" }), partner).b2bVendorData;
    expect(s).toMatchObject({ isGifting: true, purpose: "Festive gifting", pocName: "Asha", recipientName: "Test Person", remarks: "Wrap it" });
  });
});
