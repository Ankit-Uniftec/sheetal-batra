import React, { useState } from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MultiSelect } from "./ProductFormUi";
import DesignEditor from "./DesignEditor";

jest.mock("../../lib/supabaseClient", () => ({ supabase: {} }));
jest.mock("../../utils/catalogue/designData", () => ({
  loadDesign: () => Promise.resolve(null),
  loadDesignOptions: async () => ({
    lists: { fabric: ["Velvet", "Silk"], top: ["Long Kurta With A Very Long Name That Must Wrap", "Short Kurta", "Anarkali"], bottom: ["Palazzo", "Dhoti"], dupatta: ["Light Dupatta", "Without Dupatta"], extra: [] },
    colors: [{ name: "Green", hex: "#0a0" }],
    designNames: [],
  }),
  saveDesign: () => Promise.resolve({}),
}));
jest.mock("../../utils/catalogue/catalogueSettings", () => ({ loadCatalogueSettings: async () => ({}) }));

function Harness({ initial = [] }) {
  const [values, setValues] = useState(initial);
  return (
    <>
      <MultiSelect id="t" label="Top" options={["A", "B", "C", "D"].map((v) => ({ value: v, label: v }))} values={values} onChange={setValues}
        createLabel="Add top" onCreate={(t) => setValues((x) => [...x, t])} />
      <output data-testid="v">{values.join(",")}</output>
    </>
  );
}

test("checkbox dropdown: select all, clear, shift-click range, search and add", () => {
  render(<Harness />);
  const v = () => screen.getByTestId("v").textContent;
  fireEvent.click(screen.getByRole("button", { name: "Top" }));
  fireEvent.click(screen.getByRole("button", { name: "Select all" }));
  expect(v()).toBe("A,B,C,D");
  fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
  expect(v()).toBe("");
  const boxes = screen.getAllByRole("checkbox");
  fireEvent.click(boxes[0]);
  fireEvent.click(boxes[2], { shiftKey: true });
  expect(v()).toBe("A,B,C");
  fireEvent.change(screen.getByLabelText("Search Top"), { target: { value: "Zari" } });
  fireEvent.click(screen.getByRole("button", { name: /Add top “Zari”/ }));
  expect(v()).toBe("A,B,C,Zari");
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(screen.getByText("A, B +2 more")).toBeInTheDocument();
});

test("design form: steps, Next / Back, options as checkboxes, every combination offered", async () => {
  render(<div className="sr"><DesignEditor productId={null} user={{ email: "x" }} canSave={false} ledger={null} onClose={() => {}} onDone={() => {}} /></div>);
  await waitFor(() => expect(screen.getByRole("navigation", { name: "Design form steps" })).toBeInTheDocument());
  // a new design has 6 steps (Worn by added in r49) (stock and custom pieces come after the first save)
  expect(screen.getAllByRole("button", { name: /Design|Colours|Options|Prices|Worn by|Advance/ }).filter((b) => b.className.includes("sr-step"))).toHaveLength(6);
  expect(screen.getByText("Step 1 of 6 · Design")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Next: Colours/ }));
  expect(screen.getByText("Step 2 of 6 · Colours")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Next: Options/ }));

  // Tops: Select all ticks every top
  fireEvent.click(screen.getByRole("button", { name: "Top" }));
  fireEvent.click(screen.getByRole("button", { name: "Select all" }));
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  // 15 Dec: every combination is offered; there is nothing to untick
  expect(screen.getByText(/Combinations: 3, all offered/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Untick all" })).not.toBeInTheDocument();
  // the long name is shown in full
  expect(screen.getAllByText("Long Kurta With A Very Long Name That Must Wrap").length).toBeGreaterThan(0);
  // extras never make combinations: no "Extra with its own stock" on a new design
  expect(screen.queryByRole("button", { name: /Extra with its own stock/ })).not.toBeInTheDocument();
  // default top and bottom are chosen here
  expect(screen.getByLabelText("Default top")).toBeInTheDocument();
  expect(screen.getByLabelText("Default bottom")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: /Back/ }));
  expect(screen.getByText("Step 2 of 6 · Colours")).toBeInTheDocument();

  // Save with errors jumps to the step that needs a fix (the name, on step 1)
  fireEvent.click(screen.getByRole("button", { name: "Save design" }));
  expect(screen.getByText("Step 1 of 6 · Design")).toBeInTheDocument();
  expect(screen.getAllByText("needs a fix").length).toBeGreaterThan(0);
});
