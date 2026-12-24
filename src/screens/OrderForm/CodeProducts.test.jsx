import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import CodeProducts, { codesProblem, noLines } from "./CodeProducts";

const items = [
  { product_name: "Lehenga", price: 50000, quantity: 1, size: "M" },
  { product_name: "Kurta", price: 20000, quantity: 1, size: "S" },
  { product_name: "Shipping", price: 500, is_charge: true },
];
const codes = [{ code: "SB10", label: "SB10 · 10% off" }, { code: "SBBIRTHDAY", label: "SBBIRTHDAY · 5% off" }];

test("a button per code under each product (charge lines left out)", () => {
  const onToggle = jest.fn();
  render(<CodeProducts open codes={codes} items={items} skip={{ SB10: [0], SBBIRTHDAY: [1] }} onToggle={onToggle} onClose={() => {}} />);
  expect(screen.queryByText("Shipping")).toBeNull();
  expect(screen.getByLabelText("SB10 on Kurta").getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByLabelText("SB10 on Lehenga").getAttribute("aria-pressed")).toBe("false");
  expect(screen.getByLabelText("SBBIRTHDAY on Lehenga").getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByLabelText("SB10 on Lehenga"));
  expect(onToggle).toHaveBeenCalledWith("SB10", 0);
});

test("type a code and apply it without leaving the window; remove a code", async () => {
  const onApply = jest.fn().mockResolvedValue(true);
  const onRemove = jest.fn();
  render(<CodeProducts open codes={codes.slice(0, 1)} items={items} skip={{}} onToggle={() => {}} onApply={onApply} onRemove={onRemove} onClose={() => {}} />);
  fireEvent.change(screen.getByLabelText("Code"), { target: { value: "sbbirthday" } });
  fireEvent.click(screen.getByText("Apply"));
  await waitFor(() => expect(onApply).toHaveBeenCalledWith("SBBIRTHDAY"));
  await waitFor(() => expect(screen.getByLabelText("Code").value).toBe(""));
  fireEvent.click(screen.getByLabelText("Remove SB10"));
  expect(onRemove).toHaveBeenCalledWith("SB10");
});

test("a new code starts on no product, and must be put on one", () => {
  const skip = { SB10: noLines(items) };
  expect(skip.SB10).toEqual([0, 1]);
  expect(codesProblem(items, [{ code: "SB10" }], skip, null, 0)).toMatch(/Choose at least one product for SB10/);
  expect(codesProblem(items, [{ code: "SB10" }], { SB10: [0] }, null, 0)).toBe("");
  const flat = { code: "SHOPMORE28K", minSpend: 28000 };
  expect(codesProblem(items, [{ code: "SHOPMORE28K" }], { SHOPMORE28K: [0] }, flat, 20000)).toMatch(/needs ₹28,000/);
});

test("All products: one tap puts a code on every product, another takes it off", () => {
  const onAll = jest.fn();
  const show = (skip) => <CodeProducts open codes={codes.slice(0, 1)} items={items} skip={skip} onToggle={() => {}} onAll={onAll} onClose={() => {}} />;
  const { rerender } = render(show({ SB10: [0] }));
  fireEvent.click(screen.getByLabelText("SB10 on all products"));
  expect(onAll).toHaveBeenLastCalledWith("SB10", true);
  rerender(show({}));
  fireEvent.click(screen.getByLabelText("SB10 on all products"));
  expect(onAll).toHaveBeenLastCalledWith("SB10", false);
});
