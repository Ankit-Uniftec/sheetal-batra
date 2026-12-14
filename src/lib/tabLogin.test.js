import { newestLogin, settleSignIn, staffEmail, tabStorage } from "./tabLogin";
import { placedAs, rememberPlaced } from "../utils/placedOnce";

const soon = Math.floor(Date.now() / 1000);
const login = (email, id, plus = 3600) => {
  const part = btoa(JSON.stringify({ session_id: id, exp: soon + plus }));
  return { access_token: `x.${part}.y`, refresh_token: `r${plus}`, expires_at: soon + plus, user: { email } };
};
// One browser (localStorage), several tabs (each its own sessionStorage).
const tabs = {};
let now = null;
const inTab = (name, job) => {
  if (now) tabs[now] = { ...sessionStorage };
  sessionStorage.clear();
  Object.entries(tabs[name] || {}).forEach(([k, v]) => sessionStorage.setItem(k, v));
  now = name;
  return job(tabStorage("main", "legacy"));
};
const who = (s) => JSON.parse(s.getItem("main") || "null")?.user?.email || null;
const signIn = (email, id, plus) => (s) => s.setItem("main", JSON.stringify(login(email, id, plus)));

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); Object.keys(tabs).forEach((k) => delete tabs[k]); now = null; });

test("signing in as someone else in another tab changes nothing here", () => {
  inTab("A", signIn("one@x", "1"));
  inTab("B", (s) => { expect(who(s)).toBe("one@x"); signIn("two@x", "2")(s); });
  inTab("A", (s) => { expect(who(s)).toBe("one@x"); expect(staffEmail()).toBe("one@x"); });
  inTab("C", (s) => expect(who(s)).toBe("two@x")); // a new tab: the last sign-in
});

test("a client's login during an order stays in its tab", () => {
  inTab("A", (s) => {
    signIn("one@x", "1")(s);
    sessionStorage.setItem("associateSession", JSON.stringify(login("one@x", "1")));
    signIn("client@x", "9")(s);
    expect([who(s), staffEmail()]).toEqual(["client@x", "one@x"]);
  });
  inTab("B", (s) => expect(who(s)).toBe("one@x"));
  expect(JSON.stringify({ ...localStorage })).not.toMatch(/client@x/);
});

test("tabs of the same login share renewed keys, also for a parked login", () => {
  inTab("A", signIn("one@x", "1"));
  inTab("B", (s) => { who(s); signIn("one@x", "1", 7200)(s); });
  inTab("A", (s) => {
    expect(JSON.parse(s.getItem("main")).refresh_token).toBe("r7200");
    expect(newestLogin(login("one@x", "1")).refresh_token).toBe("r7200");
    expect(newestLogin(login("one@x", "1", 9000)).refresh_token).toBe("r9000");
  });
});

test("signing out ends every tab of that login and no other", () => {
  inTab("A", signIn("one@x", "1"));
  inTab("A2", (s) => who(s));
  inTab("B", signIn("two@x", "2"));
  inTab("A", (s) => { s.removeItem("main"); expect(who(s)).toBeNull(); });
  inTab("A2", (s) => expect(who(s)).toBeNull());
  inTab("B", (s) => expect(who(s)).toBe("two@x"));
});

test("the login kept before this release is taken over", () => {
  localStorage.setItem("legacy", JSON.stringify(login("one@x", "1")));
  inTab("A", (s) => expect(who(s)).toBe("one@x"));
  inTab("B", (s) => expect(who(s)).toBe("one@x"));
});

test("an order left open is kept for the same person only", () => {
  inTab("A", (s) => {
    signIn("one@x", "1")(s); sessionStorage.setItem("screen4FormData", "{}");
    signIn("one@x", "3")(s); settleSignIn("one@x", "one@x");
    expect(sessionStorage.getItem("screen4FormData")).toBe("{}");
    signIn("two@x", "4")(s); settleSignIn("two@x", "one@x");
    expect(sessionStorage.getItem("screen4FormData")).toBeNull();
    expect([who(s), staffEmail()]).toEqual(["two@x", "two@x"]);
  });
});

test("the same lines are never placed twice", () => {
  const items = [{ _id: "a" }, { _id: "b" }];
  expect(placedAs(items)).toBeNull();
  rememberPlaced(items, "SB-1");
  expect([placedAs([{ _id: "b" }]), placedAs([{ _id: "c" }]), placedAs([{}])]).toEqual(["SB-1", null, null]);
});
