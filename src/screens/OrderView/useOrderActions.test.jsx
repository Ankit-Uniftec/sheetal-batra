import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import useOrderActions, { OrderButtons, canEditOwn } from "./useOrderActions";
import { cancelOrder } from "../../utils/cancelOrder";

jest.mock("../../lib/supabaseClient", () => ({ supabase: { rpc: async () => ({ data: null }) } }));
jest.mock("../../utils/cancelOrder", () => ({ __esModule: true, cancelOrder: jest.fn() }));
jest.mock("../../utils/notificationService", () => ({ NOTIFICATION_TYPES: {}, sendNotification: () => Promise.resolve() }));
jest.mock("../../utils/whatsappService", () => ({ WA_TEMPLATES: {}, sendWhatsApp: () => Promise.resolve() }));

const hoursAgo = (h) => new Date(Date.now() - h * 3600000).toISOString();
const orderOf = (hours, status = "order_received") => ({ id: "o1", order_no: "SB-1", status, created_at: hoursAgo(hours), items: [{ product_name: "Raha" }], net_total: 1000 });

function Harness({ order, ceo, changed, popup }) {
  const actions = useOrderActions({
    setOrders: (fn) => changed(fn([order])), staff: true, noExchange: ceo, askRevokeReason: ceo, showPopup: popup,
  });
  return (
    <>
      <OrderButtons set={actions.buttons(order)} openAll />
      <button type="button" onClick={() => popup({ started: actions.startCancel(order) })}>status cancelled</button>
      {actions.windows}
    </>
  );
}
const show = (props) => {
  const changed = jest.fn(); const popup = jest.fn();
  render(<Harness changed={changed} popup={popup} {...props} />);
  return { changed, popup };
};
beforeEach(() => { cancelOrder.mockReset(); cancelOrder.mockResolvedValue({ cancelledComponents: 1 }); });

test("CEO, first 24 hours: choosing Cancelled asks for a reason and saves it", async () => {
  const { changed, popup } = show({ order: orderOf(2), ceo: true });
  expect(screen.queryByRole("button", { name: "Revoke order" })).toBeNull();
  fireEvent.click(screen.getByText("status cancelled"));
  expect(screen.getByRole("dialog", { name: "Cancel this order?" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Cancel the order" }));
  expect(cancelOrder).not.toHaveBeenCalled(); // no reason yet
  fireEvent.click(screen.getByRole("radio", { name: "Other" }));
  fireEvent.change(screen.getByLabelText("Reason in words"), { target: { value: "Client called" } });
  fireEvent.click(screen.getByRole("button", { name: "Cancel the order" }));
  await waitFor(() => expect(changed).toHaveBeenCalled());
  expect(cancelOrder.mock.calls[0][1]).toBe("Other: Client called");
  expect(cancelOrder.mock.calls[0][2].status).toBeUndefined(); // cancelled, not revoked
  expect(changed.mock.results.length).toBe(1);
  expect(changed.mock.calls[0][0][0]).toMatchObject({ status: "cancelled", cancellation_reason: "Other: Client called" });
  expect(popup).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Order Cancelled" }));
});

test("CEO, after 24 hours: a revoke needs a reason too", async () => {
  const { changed } = show({ order: orderOf(30), ceo: true });
  fireEvent.click(screen.getByText("status cancelled"));
  fireEvent.click(screen.getByRole("button", { name: "Revoke the order" }));
  expect(cancelOrder).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("radio", { name: "Cannot make it in time" }));
  fireEvent.click(screen.getByRole("button", { name: "Revoke the order" }));
  await waitFor(() => expect(changed).toHaveBeenCalled());
  expect(cancelOrder.mock.calls[0][1]).toBe("Cannot make it in time");
  expect(cancelOrder.mock.calls[0][2].status).toBe("revoked");
});

test("SA: a revoke is as before, no question and the fixed reason", async () => {
  const { changed } = show({ order: orderOf(30), ceo: false });
  fireEvent.click(screen.getByRole("button", { name: "Revoke order" }));
  expect(screen.queryByRole("radio")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Revoke the order" }));
  await waitFor(() => expect(changed).toHaveBeenCalled());
  expect(cancelOrder.mock.calls[0][1]).toBe("Brand-Initiated (Pre-Delivery) - Unable to fulfil order");
});

test("a delivered order cannot be cancelled", async () => {
  const first = show({ order: orderOf(30, "delivered"), ceo: true });
  fireEvent.click(screen.getByText("status cancelled"));
  expect(first.popup).toHaveBeenCalledWith({ started: false });
});

test("a cancel the database refuses is not shown as done", async () => {
  cancelOrder.mockRejectedValue(new Error("The order was not changed."));
  const { changed, popup } = show({ order: orderOf(2), ceo: true });
  fireEvent.click(screen.getByText("status cancelled"));
  fireEvent.click(screen.getByRole("radio", { name: "New order placed" }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel the order" }));
  await waitFor(() => expect(popup).toHaveBeenCalledWith(expect.objectContaining({ title: "Error" })));
  expect(changed).not.toHaveBeenCalled();
});

test("CEO, stock order: only what applies to stock, and no word about a client's money", async () => {
  function Stock() {
    const actions = useOrderActions({ setOrders: () => {}, staff: true, noExchange: true, askRevokeReason: true, stockRules: true, showPopup: () => {} });
    return <><OrderButtons set={actions.buttons({ ...orderOf(30), is_stock_order: true, net_total: 0 })} openAll />{actions.windows}</>;
  }
  render(<Stock />);
  expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Mark delivered", "Warehouse PDF", "Revoke order"]);
  fireEvent.click(screen.getByRole("button", { name: "Revoke order" }));
  expect(screen.queryByText(/refunded/)).toBeNull();
  expect(screen.queryByText(/₹/)).toBeNull();
});

test("Change client name: open orders for the SA, delivered ones only for the CEO or store manager, never cancelled, stock or B2B", () => {
  const seen = (order, after) => {
    let set;
    const Probe = () => { set = useOrderActions({ setOrders: () => {}, staff: true, nameAfterDelivery: after, showPopup: () => {} }).buttons(order); return null; };
    render(<Probe />);
    return set.more.some((b) => b.key === "name");
  };
  expect(seen(orderOf(2))).toBe(true);
  expect(seen(orderOf(2, "delivered"))).toBe(false);
  expect(seen(orderOf(2, "delivered"), true)).toBe(true);
  expect(seen(orderOf(2, "cancelled"), true)).toBe(false);
  expect(seen({ ...orderOf(2), is_stock_order: true })).toBe(false);
  expect(seen({ ...orderOf(2), is_b2b: true })).toBe(false);
});

test("Revoke: from 24 hours after the order until 15 days after the delivery date, then shown as closed", () => {
  const day = (n) => new Date(Date.now() + n * 86400000).toLocaleDateString("en-CA");
  const revoke = (over) => {
    let set;
    const Probe = () => { set = useOrderActions({ setOrders: () => {}, staff: true, stockRules: true, showPopup: () => {} }).buttons({ ...orderOf(24 * 60), ...over }); return null; };
    render(<Probe />);
    const b = set.more.find((x) => x.key === "revoke");
    return !b ? "none" : b.disabled ? "closed" : "open";
  };
  expect(revoke({ delivery_date: day(5) })).toBe("open");
  expect(revoke({ delivery_date: day(-14) })).toBe("open");
  expect(revoke({ delivery_date: day(-16) })).toBe("closed");
  expect(revoke({ delivery_date: day(-3), status: "delivered" })).toBe("open");
  expect(revoke({ delivery_date: day(-3), status: "delivered", is_stock_order: true })).toBe("none");
  expect(revoke({ delivery_date: day(-3), status: "delivered", exchange_requested_at: "2026-01-01" })).toBe("none");
  ["cancelled", "revoked", "return_store_credit", "refund_requested"].forEach((status) => expect(revoke({ delivery_date: day(-3), status })).toBe("none"));
  expect(revoke({ delivery_date: day(5), created_at: hoursAgo(5) })).toBe("none");
});

test("the General Manager edits only their own client orders, for 36 hours, before production", () => {
  const mine = { ...orderOf(2), salesperson_email: "GM@sb.com " };
  expect(canEditOwn(mine, "gm@sb.com")).toBe(true);
  expect(canEditOwn(mine, "sa@sb.com")).toBe(false);
  expect(canEditOwn(mine, "")).toBe(false);
  expect(canEditOwn({ ...mine, created_at: hoursAgo(37) }, "gm@sb.com")).toBe(false);
  expect(canEditOwn({ ...mine, status: "in_production" }, "gm@sb.com")).toBe(false);
  expect(canEditOwn({ ...mine, is_b2b: true }, "gm@sb.com")).toBe(false);
  expect(canEditOwn({ ...mine, is_stock_order: true }, "gm@sb.com")).toBe(false);
});
