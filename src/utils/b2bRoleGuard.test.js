import { B2B_SENIOR, checkB2bRole, skipsApproval } from "./b2bRoleGuard";

let mockRow = null;
jest.mock("../lib/supabaseClient", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { email: "A@sb.com" } } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: mockRow, error: null }) }) }) }),
  },
}));

const one = [{ quantity: 1 }];
const rule = (o) => skipsApproval({ role: "executive", senior: true, items: one, ...o });

describe("which orders skip approval", () => {
  test("a senior executive's new order of one piece", () => expect(rule()).toBe(true));
  test("a charge line is not a piece", () => expect(rule({ items: [...one, { is_charge: true, quantity: 1 }] })).toBe(true));
  test.each([["two products", { items: [...one, ...one] }], ["two of one product", { items: [{ quantity: 2 }] }], ["no products", { items: [] }],
    ["an edit", { editing: true }], ["any other executive", { senior: false }], ["production", { role: "production", senior: false }]])("%s needs approval", (_, o) => expect(rule(o)).toBe(false));
  test("a merchandiser and a stock order always do", () => {
    expect(skipsApproval({ role: "merchandiser", editing: true, items: [...one, ...one] })).toBe(true);
    expect(skipsApproval({ role: "executive", stock: true, items: [...one, ...one] })).toBe(true);
  });
});

describe("who may open the merchandiser dashboard", () => {
  const open = async (row, roles = ["merchandiser", B2B_SENIOR]) => { mockRow = row; const r = await checkB2bRole(roles); return r.ok; };
  test("a merchandiser and the senior executive", async () => {
    expect(await open({ role: "merchandiser" })).toBe(true);
    expect(await open({ role: "executive", designation: "Senior B2B Executive" })).toBe(true);
  });
  test("not another executive, nor another role with that designation", async () => {
    expect(await open({ role: "executive", designation: "B2B Executive" })).toBe(false);
    expect(await open({ role: "salesperson", designation: "Senior B2B Executive" })).toBe(false);
  });
  test("deciding an order stays with merchandisers", async () => expect(await open({ role: "executive", designation: "Senior B2B Executive" }, ["merchandiser"])).toBe(false));
});
