import { openStep } from "./useOrderStep";

jest.mock("react-router-dom", () => ({ useNavigate: () => () => {} }), { virtual: true });
const finish = (n) => sessionStorage.setItem("sb-order-step-store", String(n));
beforeEach(() => sessionStorage.clear());

test("a page opens after the one before it was finished, and again on refresh", () => {
  openStep("store", 1); finish(2);
  expect(openStep("store", 2)).toBe(true);
  expect(openStep("store", 2)).toBe(true);
});
test("Back, then Forward: the later page does not open with the old order", () => {
  openStep("store", 1); finish(2); openStep("store", 2); finish(3); openStep("store", 3);
  openStep("store", 1);
  expect(openStep("store", 3)).toBe(false);
  expect(openStep("store", 2)).toBe(false);
  finish(2);
  expect(openStep("store", 2)).toBe(true);
  expect(openStep("store", 3)).toBe(false);
});
test("an order open since before this was added still opens", () => {
  expect(openStep("store", 3)).toBe(true);
});
test("an order that starts on a later page always opens there; the flows are separate", () => {
  openStep("b2b", 1);
  expect(openStep("b2b", 2, true)).toBe(true);
  expect(openStep("store", 2)).toBe(true);
});
