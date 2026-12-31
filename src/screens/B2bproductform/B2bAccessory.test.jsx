import React from "react";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import B2bProductForm from "./B2bproductform";

// Accessories on the B2B order form: in the product list like a design, found by name or SKU.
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

beforeAll(() => { window.HTMLElement.prototype.scrollIntoView = () => {}; });
const list = async (box) => { fireEvent.focus(box); fireEvent.click(box); };

const pick = async (box, name) => {
  await list(box);
  const row = await screen.findByText(name);
  fireEvent.mouseDown(row); fireEvent.click(row);
};

test("B2B: an accessory is picked from the product list and added on its own", async () => {
  sessionStorage.setItem("b2bVendorData", JSON.stringify({ vendor: { id: "v", store_brand_name: "Test" } }));
  render(<MemoryRouter><B2bProductForm /></MemoryRouter>);
  const box = await screen.findByPlaceholderText(/^Search a product/, {}, { timeout: 8000 });
  expect(screen.queryByText(/Add accessory|Only an accessory/)).toBeNull();
  await list(box);
  expect(await screen.findByText("Raha")).toBeInTheDocument();
  expect(screen.getByText("SKU-0423 · Accessory: Potli")).toBeInTheDocument();
  fireEvent.change(box, { target: { value: "sku0423" } });
  expect(screen.queryByText("Raha")).toBeNull();
  await pick(box, "Separate Potli");
  // its colour is asked for; the one size is filled in; no measurements
  await screen.findByPlaceholderText("Choose colour");
  expect(screen.getByRole("status", { name: "" })).toHaveTextContent("Still needed: colour, delivery date");
  expect(screen.queryByTestId("measurements")).toBeNull();
  await pick(screen.getByPlaceholderText("Choose colour"), "Red");
  fireEvent.change(screen.getByLabelText("Delivery date"), { target: { value: "2099-01-01" } });
  fireEvent.click(screen.getByRole("button", { name: "Add and choose another" }));
  expect(await screen.findByText("Separate Potli - Red")).toBeInTheDocument();
  expect(screen.getByText("Accessory · Free Size · Qty 1")).toBeInTheDocument();
}, 20000);

test("B2B: a kids piece asks for boy or girl, an accessory does not", async () => {
  sessionStorage.clear();
  sessionStorage.setItem("b2bVendorData", JSON.stringify({ vendor: { id: "v", store_brand_name: "Test" } }));
  render(<MemoryRouter><B2bProductForm /></MemoryRouter>);
  await pick(await screen.findByPlaceholderText(/^Search a product/, {}, { timeout: 8000 }), "Raha");
  fireEvent.click(screen.getByRole("button", { name: "Kids" }));
  expect(await screen.findByText(/Still needed: boy or girl/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Girl" }));
  expect(screen.queryByText(/Still needed: boy or girl/)).toBeNull();
}, 20000);
