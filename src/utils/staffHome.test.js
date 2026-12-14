import { supabase } from "../lib/supabaseClient";
import { restoreAssociateSession } from "./restoreAssociateSession";
import { leaveSignInIfSignedIn } from "./staffHome";

jest.mock("../lib/supabaseClient", () => ({ supabase: { auth: { getSession: jest.fn() }, from: jest.fn() } }));
jest.mock("./restoreAssociateSession", () => ({ restoreAssociateSession: jest.fn() }));

const signedIn = (user) => supabase.auth.getSession.mockResolvedValue({ data: { session: user ? { user } : null } });
const rows = (byTable) => supabase.from.mockImplementation((t) => {
  const q = { select: () => q, eq: () => q, single: async () => ({ data: byTable[t] || null }), maybeSingle: async () => ({ data: byTable[t] || null }) };
  return q;
});
let now = 1e12;
beforeEach(() => { sessionStorage.clear(); jest.clearAllMocks(); now += 60_000; jest.spyOn(Date, "now").mockImplementation(() => now); });

test("not signed in: the form is shown", async () => {
  signedIn(null); const go = jest.fn();
  expect(await leaveSignInIfSignedIn(go)).toBe(false);
  expect(go).not.toHaveBeenCalled();
});
test("signed in: straight to the person's own dashboard", async () => {
  signedIn({ id: "u", email: "A@x.com" }); rows({ salesperson: { role: "merchandiser" }, profiles: { full_name: "A", store: "B2B" } });
  const go = jest.fn();
  expect(await leaveSignInIfSignedIn(go)).toBe(true);
  expect(go).toHaveBeenCalledWith("/b2b-merchandiser-dashboard", { replace: true });
  expect(JSON.parse(sessionStorage.getItem("currentSalesperson"))).toEqual({ store: "B2B", name: "A", email: "a@x.com" });
});
test("a client's login is open: the staff member is put back, behind the lock", async () => {
  signedIn({ id: "c", phone: "1" }); sessionStorage.setItem("associateSession", "{}");
  restoreAssociateSession.mockResolvedValue("/AssociateDashboard");
  expect(await leaveSignInIfSignedIn(jest.fn())).toBe(true);
  expect(restoreAssociateSession).toHaveBeenCalled();
});
test("no role, or the role could not be read: the form is shown", async () => {
  signedIn({ id: "u", email: "a@x.com" }); rows({}); const go = jest.fn();
  expect(await leaveSignInIfSignedIn(go)).toBe(false);
  expect(go).not.toHaveBeenCalled();
});
test("never an endless loop with a dashboard that sends its user back", async () => {
  signedIn({ id: "u", email: "a@x.com" }); rows({ salesperson: { role: "gm" } }); const go = jest.fn();
  for (let i = 0; i < 8; i += 1) await leaveSignInIfSignedIn(go);
  expect(go).toHaveBeenCalledTimes(5);
});
