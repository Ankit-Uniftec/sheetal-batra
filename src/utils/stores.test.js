import { storeByName, storeByPickup, storeByPrefix, salespersonStoreIs, DELIVERY_CHOICES, storeNameOf, storeNamesIn, deliveryChoicesFor } from "./stores";
import { normalizeStore, isProductVisibleForStore, listingName, listingFrom } from "./storeCategory";
import { classifyBarcode, BARCODE_KIND } from "./barcodeKind";

test("store names, old and new spellings", () => {
  ["Delhi", "DLC", "Delhi Store", "GK Delhi Store", "GK Delhi"].forEach((n) => expect(storeByName(n)?.key).toBe("delhi"));
  ["Ambawatta", "Ambawatta Store", "Ambawata", "AMB"].forEach((n) => expect(storeByName(n)?.key).toBe("ambawatta"));
  ["Ludhiana", "Ludhiana Store", "ldhc", "llc"].forEach((n) => expect(storeByName(n)?.key).toBe("ludhiana"));
  // Ambawatta is in New Delhi: it must never fall under GK Delhi.
  expect(storeByName("Ambawatta Delhi")?.key).toBe("ambawatta");
  ["", "B2B", "Exhibition", "COMMS", "Private"].forEach((n) => expect(storeByName(n)).toBeNull());
});

test("order-number codes", () => {
  expect(storeByPrefix("GK2")?.label).toBe("GK Delhi Store");
  expect(storeByPrefix("dlc")?.label).toBe("GK Delhi Store");
  expect(storeByPrefix("AMB")?.label).toBe("Ambawatta Store");
  expect(storeByPrefix("B2B")).toBeNull();
  expect(classifyBarcode("SB-GK2-1226-000001")).toBe(BARCODE_KIND.MASTER);
  expect(classifyBarcode("GK2-000001-TOP")).toBe(BARCODE_KIND.COMPONENT);
  expect(classifyBarcode("AMB-000001-DUP")).toBe(BARCODE_KIND.COMPONENT);
});

test("pickup values and filters", () => {
  expect(storeByPickup("Delhi Store")?.key).toBe("delhi");
  expect(storeByPickup("GK Delhi Store")?.key).toBe("delhi");
  expect(storeByPickup("Home Delivery")).toBeNull();
  expect(DELIVERY_CHOICES).toEqual(["Home Delivery", "GK Delhi Store", "Ambawatta Store", "Ludhiana Store"]);
  expect(salespersonStoreIs({ salesperson_store: "Delhi Store" }, "GK Delhi Store")).toBe(true);
  expect(salespersonStoreIs({ salesperson_store: "Ambawatta Store" }, "GK Delhi Store")).toBe(false);
  expect(salespersonStoreIs({ salesperson_store: "B2B" }, "B2B")).toBe(true);
});

test("product store category", () => {
  expect(normalizeStore("GK Delhi Store")).toBe("Delhi");
  expect(normalizeStore("Ambawatta Store")).toBe("Ambawatta");
  expect(isProductVisibleForStore({ store_category: "Delhi" }, "Ambawatta")).toBe(false);
  expect(isProductVisibleForStore({ store_category: "Ambawatta" }, "Ambawatta")).toBe(true);
  expect(isProductVisibleForStore({ store_category: "All Stores" }, "Ambawatta")).toBe(true);
});

describe("one name for old and new saved values", () => {
  test("old store name reads as GK Delhi Store, others unchanged", () => {
    ["Delhi Store", " delhi store ", "GK Delhi Store", "GK Delhi store"].forEach((v) => expect(storeNameOf(v)).toBe("GK Delhi Store"));
    ["WH Delhi", "B2B", "Exhibition", "Home Delivery", "Ludhiana Store", "Delhi"].forEach((v) => expect(storeNameOf(v)).toBe(v));
    [null, undefined, ""].forEach((v) => expect(storeNameOf(v)).toBe(""));
    expect(storeNamesIn("Delhi Store, Website")).toBe("GK Delhi Store, Website");
  });
  test("an edit form shows the store once and keeps the saved value", () => {
    const old = deliveryChoicesFor("Delhi Store").filter((c) => c.label === "GK Delhi Store");
    expect(old).toEqual([{ value: "Delhi Store", label: "GK Delhi Store" }]);
    expect(deliveryChoicesFor("").map((c) => c.value)).toEqual(DELIVERY_CHOICES);
    expect(deliveryChoicesFor("WH Delhi").at(-1)).toEqual({ value: "WH Delhi", label: "WH Delhi" });
  });
  test("product store listing", () => {
    expect(listingName("Delhi")).toBe("GK Delhi"); expect(listingName(null)).toBe("All Stores"); expect(listingName("Factory One")).toBe("Factory One");
    ["Delhi", "gk delhi", "GK Delhi Store"].forEach((v) => expect(listingFrom(v)).toBe("Delhi")); expect(listingFrom("Mumbai")).toBe(null);
  });
});
