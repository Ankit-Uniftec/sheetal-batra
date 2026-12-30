import { revokeBoard, revokedIn, revokeRows } from "./ceoRevokeBoard";
import { commsBoard, commsList } from "./ceoCommsBoard";
import { consignmentBoard } from "./ceoConsignmentBoard";
import { targetCoach } from "./ceoOwner";
import { fileOf } from "./ceoLists";
import { infoFor } from "./ceoDefinitions";

const always = () => true;
const line = (name, price, more = {}) => ({ product_name: name, price, quantity: 1, ...more });

test("revoked: by the day it was revoked, put-back orders left out, stock kept apart", () => {
  const orders = [
    { id: 1, status: "revoked", revoked_at: "2026-12-10T10:00:00Z", created_at: "2026-11-30T10:00:00Z", net_total: 5000, salesperson: "Asha", order_no: "SB-LDHC-1", items: [line("Zoya", 5000)], warehouse_stage: "order_received", cancellation_reason: "Sizing issue " },
    { id: 2, status: "delivered", revoked_at: "2026-12-10T10:00:00Z", created_at: "2026-12-01T10:00:00Z", net_total: 900, items: [] },
    { id: 3, status: "revoked", revoked_at: "2026-12-11T10:00:00Z", created_at: "2026-12-01T10:00:00Z", is_stock_order: true, order_no: "SB-STOCK-1", total_quantity: 4, items: [] },
    { id: 4, status: "revoked", revoked_at: "2026-10-11T10:00:00Z", created_at: "2026-10-01T10:00:00Z", net_total: 700, items: [] },
  ];
  const list = revokedIn(orders, (d) => d >= "2026-12-01");
  expect(list.map((o) => o.id)).toEqual([3, 1]);
  const rows = revokeRows(list, { stages: { 1: ["embroidery_completed"] }, who: { 1: "Khushi" } });
  expect(rows[1]).toMatchObject({ value: 5000, days: 10, stage: "In production", cancelledBy: "Khushi", reasonKey: "Sizing issue", stock: false });
  expect(rows[0]).toMatchObject({ stock: true, pieces: 4 });
  expect(revokeBoard(list, (o) => o.salesperson)).toMatchObject([{ name: "Asha", count: 1, value: 5000 }]);
});

test("comms: the Comms dashboard's rules", () => {
  const o = (id, eng, more = {}) => ({ id, comms_engagement_type: eng, created_at: "2026-12-05T10:00:00Z", status: "order_received", approval_status: "approved", delivery_name: "Mira", items: [line("Raha", 1000)], ...more });
  const orders = [
    o(1, "Barter"), o(2, "Sourcing", { comms_outfit_return_date: "2026-12-10", delivery_name: "mira " }), o(3, "Sourcing", { comms_return_status: "Returned", comms_return_condition: "Perfect" }),
    o(4, "Gifting", { status: "cancelled" }), o(5, "Personal order"), o(6, "Barter", { approval_status: "pending_approval" }), o(7, "Barter", { approval_status: "rejected" }),
  ];
  const b = commsBoard(orders, [{ order_id: 1, outfit_used: true, outcome_impact: "High" }], always, new Date("2026-12-20T12:00:00"));
  expect(b.placed.map((x) => x.id)).toEqual([1, 2, 3, 5, 6]);
  expect(b.notional).toBe(5000);
  expect(b.engagements.map((e) => [e.name, e.value])).toEqual([["Barter", 2], ["Sourcing", 2], ["Personal order", 1]]);
  expect(b.overdue.map((x) => x.id)).toEqual([2]);
  expect(b.recipients).toMatchObject([{ value: 5 }]);
  expect(b.waiting.map((x) => x.id)).toEqual([6]);
  expect(b.used.length).toBe(1);
  expect(b.months[11].total).toBe(5);
  expect(fileOf(commsList(b.placed, b.pr)).rows[0]).toContain("Captured");
});

test("consignment: collected, still to collect and its age, returns; rejected orders owe nothing", () => {
  const o = (id, more = {}) => ({ id, is_b2b: true, b2b_order_type: "Consignment", vendor_id: "v1", net_total: 1000, total_paid: 0, status: "completed", approval_status: "approved", created_at: "2026-12-01T10:00:00Z", items: [line("Raha", 1000, { quantity: 2 })], ...more });
  const b = consignmentBoard([o(1), o(2, { total_paid: 400, created_at: "2026-08-01T10:00:00Z" }), o(3, { status: "order_received" }), o(4, { status: "order_received", approval_status: "rejected" }), o(5, { b2b_order_type: "Buyout" })], {
    returns: [{ order_id: 1, returned_items: [{ quantity: 1 }], returned_amount: 500 }], partnerOf: () => "Aza", now: new Date("2026-12-20T12:00:00"),
  });
  expect(b).toMatchObject({ value: 4000, sent: 4, received: 400, toCollect: 2600, returnedPieces: 1, returnedValue: 500 });
  expect(b.ages.map((a) => a.value)).toEqual([1000, 0, 0, 600, 0]);
  expect(b.partners).toMatchObject([{ name: "Aza", orders: 4, toCollect: 2600, returned: 1 }]);
});

test("a store's own target replaces the sum of its people's, with all the store's sales", () => {
  const people = [{ store: "GK Delhi Store", target: 100, sold: 40 }, { store: "Ludhiana Store", target: 50, sold: 50 }];
  const c = targetCoach(people, new Date(2026, 11, 10), { "GK Delhi Store": { target: 300, sold: 90 }, "Ambawatta Store": { target: 80, sold: 0 } });
  expect(c.stores.map((s) => [s.name, s.target, s.sold, !!s.own])).toEqual([["GK Delhi Store", 300, 90, true], ["Ludhiana Store", 50, 50, false], ["Ambawatta Store", 80, 0, true]]);
  expect(c.team.target).toBe(150);
});

test("definitions: found by the name on screen, whatever is added to it", () => {
  expect(infoFor("Cancelled Orders (12)", "card")).toBeTruthy();
  expect(infoFor("Top 10 Designs", "card")).toBe(infoFor("Top 4 Designs", "card"));
  expect(infoFor("Total Discount Given")).toBeTruthy();
  expect(infoFor("Sales, This month")).toBe(infoFor("Sales"));
  expect(infoFor("Something Else")).toBeUndefined();
});
