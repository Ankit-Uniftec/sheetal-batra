import { birthdayIn, summariseCustomer, usualSize } from "./customerInsights";

const order = (over = {}) => ({ status: "delivered", items: [], ...over });

describe("usualSize", () => {
  it("is the most ordered size, without kids and custom lines", () => {
    expect(usualSize([
      order({ items: [{ size: "L" }, { size: "Custom" }, { size: "4-6", isKids: true }] }),
      order({ items: [{ size: "M" }] }), order({ items: [{ size: "M" }] }),
    ])).toBe("M");
  });
  it("takes the latest on a tie", () => expect(usualSize([order({ items: [{ size: "L" }] }), order({ items: [{ size: "S" }] })])).toBe("L"));
  it("is empty without orders", () => expect(usualSize([])).toBe(""));
});

describe("birthdayIn", () => {
  const now = new Date(2026, 11, 28);
  it("counts across the new year", () => expect(birthdayIn("1990-01-03", 15, now)).toBe(6));
  it("is negative when it has just passed", () => expect(birthdayIn("1990-12-25", 15, now)).toBe(-3));
  it("is null when far away or missing", () => {
    expect(birthdayIn("1990-06-01", 15, now)).toBeNull();
    expect(birthdayIn(null, 15, now)).toBeNull();
  });
});

describe("summariseCustomer", () => {
  const now = new Date(2026, 11, 14);
  it("leaves out cancelled orders and expired credit", () => {
    const r = summariseCustomer({ full_name: "A", store_credit: 5000, store_credit_expiry: "2026-12-01" },
      [order({ status: "cancelled" }), order({ order_no: "X" })], null, now);
    expect(r.orderCount).toBe(1);
    expect(r.last.order_no).toBe("X");
    expect(r.storeCredit).toBe(0);
  });
  it("keeps credit that runs out today", () => {
    expect(summariseCustomer({ store_credit: 5000, store_credit_expiry: "2026-12-14" }, [], null, now).storeCredit).toBe(5000);
  });
  it("only reuses a home delivery address", () => {
    const addr = { delivery_address: "1 Road", delivery_city: "Delhi", delivery_pincode: "110001" };
    expect(summariseCustomer({}, [order({ ...addr, mode_of_delivery: "GK Delhi Store" })], null, now).lastAddress).toBeNull();
    expect(summariseCustomer({}, [order({ ...addr, mode_of_delivery: "Home Delivery" })], null, now).lastAddress).toMatchObject({ city: "Delhi", country: "India" });
  });
});
