import { itemGroupName } from "./itemGroupName";

test("design lines group under the design; old products under their name", () => {
  expect(itemGroupName({ is_design: true, design_name: "Raha", product_name: "Raha - Emerald Green, Velvet" })).toBe("Raha");
  expect(itemGroupName({ product_name: "Nasira - Red Kurta" })).toBe("Nasira - Red Kurta");
  expect(itemGroupName({ is_design: true, product_name: "Raha - X" })).toBe("Raha - X");
  expect(itemGroupName({})).toBe("Unknown");
  expect(itemGroupName({}, "")).toBe("");
});
