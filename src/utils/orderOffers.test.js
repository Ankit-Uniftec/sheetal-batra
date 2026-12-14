import { discountExempt, spendOffers, SHOPMORE_CODES } from "./orderOffers";

describe("spendOffers", () => {
  it("offers nothing on an empty order", () => expect(spendOffers(0)).toEqual({ best: null, next: null }));
  it("says how much is missing below the first code", () => {
    const r = spendOffers(24000);
    expect(r.best).toBeNull();
    expect(r.next).toMatchObject({ code: "SHOPMORE28K", short: 4000 });
  });
  it("takes the code exactly at its minimum", () => expect(spendOffers(45000).best.code).toBe("SHOPMORE45K"));
  it("has no next code above the highest", () => {
    expect(spendOffers(200000)).toMatchObject({ best: { code: "SHOPMORE175K" }, next: null });
  });
  it("never suggests a code without a minimum", () => {
    expect(SHOPMORE_CODES.SBFIRST.minSpend).toBe(0);
    expect(spendOffers(100).best).toBeNull();
  });
});

describe("discountExempt", () => {
  it("counts extras once and the exempt part per piece, never above the price", () => {
    expect(discountExempt([
      { price: 20000, quantity: 2, discount_exempt: 4500, extras: [{ price: 2500 }] },
      { price: 1000, quantity: 1, discount_exempt: 5000 },
    ])).toBe(2500 + 9000 + 1000);
  });
});
