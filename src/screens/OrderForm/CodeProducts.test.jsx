import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import CodeProducts, { codesProblem, noLines, shareNote } from "./CodeProducts";

const items = [
  { product_name: "Lehenga", price: 50000, quantity: 1, size: "M" },
  { product_name: "Kurta", price: 20000, quantity: 1, size: "S" },
  { product_name: "Shipping", price: 500, is_charge: true },
];
const codes = [{ code: "SB10", label: "SB10 · 10% off" }, { code: "SBBIRTHDAY", label: "SBBIRTHDAY · 5% off" }];

test("one code at a time: a tick list for the open code, the other in one line", () => {
  const onToggle = jest.fn();
  render(<CodeProducts open codes={codes} items={items} skip={{ SB10: [0], SBBIRTHDAY: [1] }} startCode="SB10" onToggle={onToggle} onAll={() => {}} onClose={() => {}}
    split={[{ byCode: { SBBIRTHDAY: 2500 } }, { byCode: { SB10: 2000 } }, {}]} />);
  expect(screen.queryByText("Shipping")).toBeNull();
  expect(screen.getByLabelText("SB10 on Kurta").checked).toBe(true);
  expect(screen.getByLabelText("SB10 on Lehenga").checked).toBe(false);
  expect(screen.queryByLabelText("SBBIRTHDAY on Lehenga")).toBeNull();
  expect(screen.getByLabelText("Products for SBBIRTHDAY").textContent).toMatch(/2,500.*1 of 2 products/);
  expect(screen.getByText(/ has SBBIRTHDAY/)).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("SB10 on Lehenga"));
  expect(onToggle).toHaveBeenCalledWith("SB10", 0);
  fireEvent.click(screen.getByLabelText("Products for SBBIRTHDAY"));
  expect(screen.getByLabelText("SBBIRTHDAY on Lehenga").checked).toBe(true);
  expect(screen.queryByLabelText("SB10 on Kurta")).toBeNull();
});

test("a code just added opens by itself", () => {
  const show = (list, skip) => <CodeProducts open codes={list} items={items} skip={skip} onToggle={() => {}} onAll={() => {}} onClose={() => {}} />;
  const { rerender } = render(show(codes.slice(0, 1), {}));
  expect(screen.getByLabelText("SB10 on Kurta")).toBeInTheDocument();
  rerender(show(codes, { SBBIRTHDAY: [0, 1] }));
  expect(screen.getByLabelText("SBBIRTHDAY on Kurta").checked).toBe(false);
  expect(screen.queryByLabelText("SB10 on Kurta")).toBeNull();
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

test("no complaint about a code just added until Done is tapped; then it is said on that code", () => {
  const onClose = jest.fn();
  const problem = "Choose at least one product for SBBIRTHDAY, or remove the code.";
  render(<CodeProducts open codes={codes} items={items} skip={{ SBBIRTHDAY: [0, 1] }} startCode="SB10" problem={problem} onToggle={() => {}} onAll={() => {}} onClose={onClose}
    split={[{ byCode: { SB10: 5000 } }, { byCode: { SB10: 2000 } }, {}]} />);
  expect(screen.getByText("₹7,000", { selector: ".of-code-foot dd" })).toBeInTheDocument();
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(screen.getByText("Done"));
  expect(screen.getByRole("alert").textContent).toBe(problem);
  expect(screen.getByLabelText("SBBIRTHDAY on Kurta")).toBeInTheDocument();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(2);
});

test("the footer shows the page's own amounts", () => {
  render(<CodeProducts open codes={codes.slice(0, 1)} items={items} skip={{}} onToggle={() => {}} onAll={() => {}} onClose={() => {}}
    figures={[{ label: "Order total", amount: 70000 }, { label: "Discount", amount: 7000, note: shareNote(7000, 70000) }, { label: "To pay", amount: 63000, main: true }]} />);
  expect(screen.getByLabelText("Order amounts").textContent).toBe("Order total₹70,000Discount₹7,00010% of the orderTo pay₹63,000");
  expect(shareNote(0, 70000)).toBe("");
});
