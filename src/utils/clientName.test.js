import { canRenameOrder, changeLines, changeOrderName, changeScope, checkProfile, fetchProfileNames, savedPopup, updateProfile, withNewDetails } from "./clientName";
import { supabase } from "../lib/supabaseClient";

jest.mock("../lib/supabaseClient", () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));

test("what is sent: one order, or the whole profile without a phone number", async () => {
  supabase.rpc.mockResolvedValue({ data: { success: true } });
  await changeOrderName({ orderId: "o1", name: "A B", reason: "Spelling mistake" });
  expect(supabase.rpc).toHaveBeenLastCalledWith("change_order_client_name", { p_order_id: "o1", p_name: "A B", p_reason: "Spelling mistake", p_check: false });
  await updateProfile({ profileId: "c1", details: { name: "A B", email: "", gender: "Female", dob: "" }, reason: "x", oldOrders: true });
  expect(supabase.rpc).toHaveBeenLastCalledWith("update_client_profile", { p_profile_id: "c1", p_name: "A B", p_email: "", p_gender: "Female", p_dob: null, p_reason: "x", p_old_orders: true, p_check: false });
  await checkProfile("c1");
  expect(supabase.rpc.mock.calls[2][1].p_check).toBe(true);
});

test("a failed or refused connection says so in plain words", async () => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  supabase.rpc.mockResolvedValue({ data: null, error: { message: "x" } });
  expect(await changeOrderName({ orderId: "o1" })).toMatchObject({ success: false, message: expect.stringMatching(/could not be saved/) });
  supabase.rpc.mockRejectedValue(new Error("offline"));
  expect(await checkProfile("c1")).toMatchObject({ success: false, message: expect.stringMatching(/could not be loaded/) });
});

test("which orders can be renamed", () => {
  expect(canRenameOrder({ status: "order_received" })).toBe(true);
  expect(canRenameOrder({ status: "delivered" })).toBe(false);
  expect(canRenameOrder({ status: "order_received", delivered_at: "2026-12-01" }, true)).toBe(true);
  expect(canRenameOrder({ status: "revoked" }, true)).toBe(false);
});

test("each order gets only what was changed on it, and loses its old PDFs", () => {
  const list = [1, 2, 3].map((id) => ({ id, delivery_name: "Old", delivery_email: "o@x.com", customer_url: "u" }));
  const [a, b, c] = withNewDetails(list, { name: "New", email: "n@x.com", name_ids: [1], email_ids: [1, 2] });
  expect(a).toMatchObject({ delivery_name: "New", delivery_email: "n@x.com", customer_url: null });
  expect(b).toMatchObject({ delivery_name: "Old", delivery_email: "n@x.com", customer_url: null });
  expect(c).toBe(list[2]);
});

test("clients with a recorded change show their profile's name, each read once", async () => {
  const asked = [];
  supabase.from.mockImplementation(() => {
    const q = { select: () => q, not: async () => ({ data: [{ profile_id: "c" }, { profile_id: "c" }] }), in: async (_, ids) => { asked.push(ids); return { data: [{ id: "c", full_name: "Mehar" }] }; } };
    return q;
  });
  expect(await fetchProfileNames()).toEqual({ c: "Mehar" });
  expect(asked).toEqual([["c"]]);
});

test("what a change covered", () => {
  expect(changeScope({ scope: "order", orders: [{ order_no: "SB-1" }] })).toBe("Only order SB-1");
  expect(changeScope({ scope: "client", new_name: "A", orders: [] })).toBe("Profile and future orders");
  expect(changeScope({ scope: "client", changes: [{ field: "gender" }], orders: [] })).toBe("Profile");
  expect(changeScope({ scope: "client", new_name: "A", orders: [{}, {}] })).toBe("Profile and 2 old orders");
  expect(savedPopup({ name: "A", orders: 1 }).message).toBe("The profile of A is saved, and 1 old order is updated.");
});

test("the history lists every detail, without the year of birth", () => {
  const r = { old_name: "Mehr", new_name: "Mehar", orders: [{ id: "o1", old_name: "MEHR" }], changes: [
    { field: "email", old: null, new: "m@x.com" }, { field: "gender", old: "Male", new: "Female" }, { field: "dob", old: "2026-05-01", new: "1990-05-01" }] };
  expect(changeLines(r).map((l) => l.text)).toEqual(["Mehr → Mehar", "Not given → m@x.com", "Male → Female", "1 May, year of birth corrected"]);
  expect(changeLines(r, "o1")).toEqual([{ label: "Name", text: "MEHR → Mehar" }]);
  expect(changeLines({ changes: [{ field: "dob", old: "1990-05-01", new: null }] })[0].text).toBe("1 May → Not given");
  expect(changeLines({ orders: [{ id: "o1", old_name: "Mehr" }] })[0].text).toBe("Old orders brought up to date");
});
