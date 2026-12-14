import { partnerPayload, partnerProblem } from "./partnerRules";

const demo = { id: "a", store_brand_name: "Demo Store", vendor_code: "VND-1", location: "Delhi" };
const list = [demo];
const form = (x = {}) => ({ legal_name: "New Co", store_brand_name: "", vendor_code: "", location: "", credit_limit: "0", credit_timeline_days: "0", advance_percent: "", default_markdown_percent: "45", contract_date: "", ...x });

test("what stops a partner from being saved", () => {
  expect(partnerProblem(form(), {}, list)).toBeNull();
  expect(partnerProblem(form({ legal_name: " " }), {}, list)).toMatch(/Legal Name/);
  expect(partnerProblem(form({ default_markdown_percent: 120 }), {}, list)).toMatch(/above 100/);
  expect(partnerProblem(form({ credit_limit: -5 }), {}, list)).toMatch(/below 0/);
  expect(partnerProblem(form({ vendor_code: "vnd-1" }), {}, list)).toMatch(/Demo Store/);
  expect(partnerProblem(form({ vendor_code: "VND-1" }), {}, list, demo)).toBeNull();
  expect(partnerProblem(form({ store_brand_name: "demo store", location: "Delhi" }), {}, list)).toMatch(/already in the list/);
  expect(partnerProblem(form({ store_brand_name: "demo store", location: "Mumbai" }), {}, list)).toBeNull();
  expect(partnerProblem(form(), { contact_email: "demo@" }, list)).toMatch(/email/);
});

test("what is saved", () => {
  expect(partnerPayload(form())).toMatchObject({ store_brand_name: "New Co", contract_date: null, credit_timeline_days: 0, advance_percent: 0, default_markdown_percent: 45 });
  expect(partnerPayload(form())).not.toHaveProperty("vendor_code");
  expect(partnerPayload(form(), { vendor_code: "VND-9" }).vendor_code).toBe("VND-9");
});
