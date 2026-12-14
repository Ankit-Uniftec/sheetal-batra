import { creditChanges, creditCounted } from "./partnerCredit";

jest.mock("../lib/supabaseClient", () => ({ supabase: {} }));
const order = (x = {}) => ({ vendor_id: "a", b2b_order_type: "Buyout", approval_status: "approved", grand_total: 1000, grand_total_after_discount: 700, ...x });

test("an approved Buyout order counts at what the partner pays", () => {
  expect(creditCounted(order())).toBe(700);
  expect(creditCounted(order({ approval_status: "pending" }))).toBe(0);
  expect(creditCounted(order({ b2b_order_type: "Consignment" }))).toBe(0);
  expect(creditCounted(order({ vendor_id: null }))).toBe(0);
  expect(creditCounted(null)).toBe(0);
});
test("a new approved order, an approval and an edit", () => {
  expect(creditChanges(null, order())).toEqual([{ vendorId: "a", delta: 700 }]);
  expect(creditChanges(order({ approval_status: "pending" }), order())).toEqual([{ vendorId: "a", delta: 700 }]);
  expect(creditChanges(order(), order({ grand_total_after_discount: 500 }))).toEqual([{ vendorId: "a", delta: -200 }]);
  expect(creditChanges(order(), order())).toEqual([]);
});
test("a change of partner or type moves it", () => {
  expect(creditChanges(order(), order({ vendor_id: "b" }))).toEqual([{ vendorId: "a", delta: -700 }, { vendorId: "b", delta: 700 }]);
  expect(creditChanges(order(), order({ b2b_order_type: "Consignment" }))).toEqual([{ vendorId: "a", delta: -700 }]);
});
test("a payment takes its amount off, and cancelling takes off only the rest", () => {
  expect(creditChanges(order(), order({ total_paid: 300 }))).toEqual([{ vendorId: "a", delta: -300 }]);
  expect(creditChanges(order({ total_paid: 300 }), null)).toEqual([{ vendorId: "a", delta: -400 }]);
  expect(creditCounted(order({ total_paid: 900 }))).toBe(0);
});
