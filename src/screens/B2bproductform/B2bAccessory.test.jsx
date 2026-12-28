import React from "react";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import B2bProductForm from "./B2bproductform";

// Accessories on the B2B order form (r62_01): added with a product, never in the product list.
const mockProducts = [
  { id: "p1", name: "Separate Potli", sku_id: "SKU-0423", accessory_type: "Potli", is_design: true, available_size: ["Free Size"], base_price: 4000, default_top: "Potli" },
  { id: "p2", name: "Raha", sku_id: "SKU-1", is_design: true, available_size: ["S", "M"], base_price: 20000, default_top: "Kurta", default_bottom: "Palazzo" },
];
const mockDesign = (p, top, bottom) => ({
  product: p, rules: [], stock: {}, prices: {}, links: {}, customPieces: [],
  colours: [{ id: `${p.id}c1`, colour: "Red", active: true, top_color: { name: "Red", hex: "#f00" } }, { id: `${p.id}c2`, colour: "Blue", active: true, top_color: { name: "Blue", hex: "#00f" } }],
  variations: [{ id: `${p.id}v0`, colour_id: null, fabric: "", top, bottom, dupatta: "", extra: "", active: true }],
});
jest.mock("../../lib/supabaseClient", () => {
  const q = (table) => {
    const rows = { products_live: mockProducts, products: mockProducts, colors: [{ name: "Red", hex: "#f00" }, { name: "Blue", hex: "#00f" }] }[table] || [];
    const p = new Proxy(function () {}, {
      get: (_, k) => (k === "then" ? (ok) => Promise.resolve({ data: rows, error: null, count: rows.length }).then(ok) : () => p),
      apply: () => p,
    });
    return p;
  };
  return { supabase: { from: q, rpc: () => q("rpc"), auth: { getUser: async () => ({ data: { user: { email: "x" } } }), getSession: async () => ({ data: { session: null } }) } } };
});
jest.mock("../../utils/b2bRoleGuard", () => ({ checkB2bRole: async () => ({ ok: true }) }));
jest.mock("../../utils/catalogue/designData", () => ({
  ...jest.requireActual("../../utils/catalogue/designData"),
  loadSellableDesigns: async () => ({ p1: mockDesign(mockProducts[0], "Potli", ""), p2: mockDesign(mockProducts[1], "Kurta", "Palazzo") }),
}));

const list = async (box) => { fireEvent.focus(box); fireEvent.click(box); };

test("B2B: an accessory is added with its product and named with it", async () => {
  sessionStorage.setItem("b2bVendorData", JSON.stringify({ vendor: { id: "v", store_brand_name: "Test" } }));
  render(<MemoryRouter><B2bProductForm /></MemoryRouter>);
  await screen.findByText(/Only an accessory/, {}, { timeout: 8000 });
  expect(screen.queryByRole("button", { name: "Accessories" })).toBeNull();
  await list(screen.getByPlaceholderText(/^Search a product/));
  const raha = await screen.findByText("Raha");
  expect(screen.queryByText("Separate Potli")).toBeNull();
  fireEvent.mouseDown(raha); fireEvent.click(raha);
  fireEvent.click(await screen.findByRole("button", { name: "+ Add accessory" }));

  const box = within(await screen.findByTestId("accessory-window"));
  expect(box.getByText("With Raha")).toBeInTheDocument();
  await list(box.getByPlaceholderText(/^Potli, dupatta/));
  const potli = await box.findByText("Separate Potli");
  fireEvent.mouseDown(potli); fireEvent.click(potli);
  fireEvent.change(await box.findByLabelText("Delivery date"), { target: { value: "2099-01-01" } });
  fireEvent.click(box.getByRole("button", { name: "Add accessory" }));
  expect(await box.findByRole("alert")).toHaveTextContent("choose the colour");
  await list(box.getByPlaceholderText("Choose colour"));
  const red = await box.findByText("Red");
  fireEvent.mouseDown(red); fireEvent.click(red);
  fireEvent.click(box.getByRole("button", { name: "Add accessory" }));

  expect(await screen.findByText("Separate Potli - Red")).toBeInTheDocument();
  expect(screen.queryByTestId("accessory-window")).toBeNull();
  expect(screen.getByText("With Raha")).toBeInTheDocument();
  expect(screen.getByText("Accessory · Free Size · Qty 1")).toBeInTheDocument();
}, 20000);
