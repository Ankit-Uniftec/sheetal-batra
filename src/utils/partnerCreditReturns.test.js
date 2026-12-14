import { updatePartnerCredit } from "./partnerCredit";

// A partner with 1,000 of credit used, and an order of 700 from which 200 came back.
let mockUsed; let mockReturns;
jest.mock("../lib/supabaseClient", () => {
  const answer = (value) => { const q = { eq: () => q, select: () => q, single: () => q, then: (ok) => Promise.resolve(value()).then(ok) }; return q; };
  return { supabase: { from: (table) => ({
    select: () => answer(() => (table === "vendors" ? { data: { current_credit_used: mockUsed } } : mockReturns)),
    update: (row) => { mockUsed = row.current_credit_used; return answer(() => ({ error: null })); },
  }) } };
});
const order = (x = {}) => ({ id: "o", vendor_id: "v", b2b_order_type: "Buyout", approval_status: "approved", grand_total: 700, total_paid: 0, ...x });
beforeEach(() => { mockUsed = 1000; mockReturns = { data: [{ returned_amount: 200 }] }; });

test("a payment after a return takes off only what still counted", async () => {
  await updatePartnerCredit(order(), order({ total_paid: 100 }));
  expect(mockUsed).toBe(900);
  await updatePartnerCredit(order({ total_paid: 100 }), order({ total_paid: 700 }));
  expect(mockUsed).toBe(500);
});
test("a cancelled order gives back only what was not returned", async () => {
  await updatePartnerCredit(order(), null);
  expect(mockUsed).toBe(500);
});
test("the return itself", async () => {
  await updatePartnerCredit(order({ returned_amount: 0 }), order({ returned_amount: 200 }));
  expect(mockUsed).toBe(800);
});
test("before the database update nothing is returned; a failed read is reported", async () => {
  mockReturns = { error: { code: "42703", message: "no column" } };
  expect(await updatePartnerCredit(order(), null)).toBe("");
  expect(mockUsed).toBe(300);
  mockReturns = { error: { message: "no connection" } };
  expect(await updatePartnerCredit(order(), null)).toMatch(/no connection/);
  expect(mockUsed).toBe(300);
});
