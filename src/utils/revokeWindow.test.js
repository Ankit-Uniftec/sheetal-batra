import { deliveryDateOf, revokeDay, revokeLastDay, revokeWindowOver } from "./revokeWindow";

const at = (d, h = 12) => new Date(2027, 0, d, h).getTime();

test("delivery date 1 Jan: open through 16 Jan, closed from 17 Jan", () => {
  const o = { delivery_date: "2027-01-01" };
  expect(revokeDay(revokeLastDay(o))).toBe("16 Jan 2027");
  expect(revokeWindowOver(o, at(1))).toBe(false);
  expect(revokeWindowOver(o, at(16, 23))).toBe(false);
  expect(revokeWindowOver(o, at(17, 0))).toBe(true);
});

test("no date on the order: the latest of its products; none at all: no limit", () => {
  expect(deliveryDateOf({ items: [{ delivery_date: "2027-01-01" }, { delivery_date: "2027-02-01" }, {}] }).getMonth()).toBe(1);
  expect(revokeLastDay({ items: [{}] })).toBeNull();
  expect(revokeWindowOver({}, at(30))).toBe(false);
  expect(revokeWindowOver(null)).toBe(false);
});
