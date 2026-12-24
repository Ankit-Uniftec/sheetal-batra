import { canUseComms, isCeoInComms } from "./commsAccess";

test("Comms team and CEO may use the Comms screens, no one else", () => {
  expect(canUseComms({ role: "comms" })).toBe(true);
  expect(canUseComms({ role: "ceo" })).toBe(true);
  for (const role of ["salesperson", "admin", "coo", "ceo_assistant", "production_manager", undefined]) {
    expect(canUseComms({ role })).toBe(false);
  }
  expect(canUseComms(null)).toBe(false);
});

test("only the CEO is offered the way back", () => {
  expect(isCeoInComms({ role: "ceo" })).toBe(true);
  expect(isCeoInComms({ role: "comms" })).toBe(false);
  expect(isCeoInComms(null)).toBe(false);
});
