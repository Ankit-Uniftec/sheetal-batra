import React from "react";
import { render, screen, fireEvent, renderHook } from "@testing-library/react";
import StockScreen from "./StockScreen";
import ProductsScreen from "./ProductsScreen";
import useStockRoomView from "./useStockRoomView";
import { expandDesignCatalogue } from "./designStockRows";

jest.mock("../../lib/supabaseClient", () => ({ supabase: {} }));

// One design (Raha) in one colour with two combinations, plus an old LXRTS product.
function makeView() {
  const raha = { id: "d1", name: "Raha", sku_id: "SKU-1", base_price: 10000, available_size: ["S", "M"], is_design: true };
  const old = { id: "p9", name: "Old Kurta", sku_id: "OLD-1", base_price: 5000, sync_enabled: true, shopify_product_id: "gid://shopify/Product/1" };
  const { products, variants } = expandDesignCatalogue({
    products: [raha, old],
    variants: [
      { id: "r1", product_id: "d1", variation_id: "v1", size: "M", inventory: 2 },
      { id: "r2", product_id: "d1", variation_id: "v2", size: "S", inventory: 1 },
      { id: "r9", product_id: "p9", size: "L", inventory: 3 },
    ],
    designIds: ["d1"],
    designVariations: [
      { id: "v1", product_id: "d1", colour_id: "c1", top: "Kurta", bottom: "Palazzo", dupatta: "Light Dupatta", active: true },
      { id: "v2", product_id: "d1", colour_id: "c1", top: "Kurta", bottom: "Palazzo", dupatta: "Without Dupatta", active: true },
    ],
    designColours: [{ id: "c1", colour: "Green" }],
  });
  const data = { products, variants, warehouses: [], warehouseStock: [], recentOrders: [], stockOrders: [] };
  const { result } = renderHook(() => useStockRoomView(data, 30, null));
  return result.current;
}

test("view totals: one design of two combinations, plus the old product", () => {
  const view = makeView();
  expect(view.totals).toMatchObject({ designModels: 1, designCombos: 2, designUnits: 3, lxrts: 1, lxrtsUnits: 3, trackedUnits: 6 });
  expect(view.rowsGrouped.map((r) => r.id)).toEqual(["p9", "d1"]);
  expect(view.integrityTotal).toBe(0);
});

test("Stock: Designs shows one row per design; All combinations shows each", () => {
  const view = makeView();
  render(<StockScreen view={view} warehousesById={{}} openProduct={() => {}} openAction={() => {}} canWrite />);
  expect(screen.getByText("Raha")).toBeInTheDocument();
  expect(screen.getByText(/2 combinations/)).toBeInTheDocument();
  expect(screen.queryByText(/Raha - Green/)).toBeNull();

  // open the design: its combinations are listed with their own counts
  fireEvent.click(screen.getByText("Raha"));
  expect(screen.getByText("Green, Kurta, Palazzo, Light Dupatta")).toBeInTheDocument();
  expect(screen.getByText("Green, Kurta, Palazzo, Without Dupatta")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "All combinations" }));
  expect(screen.getByText("Raha - Green, Kurta, Palazzo, Light Dupatta")).toBeInTheDocument();
  expect(screen.getByText("Raha - Green, Kurta, Palazzo, Without Dupatta")).toBeInTheDocument();
  expect(screen.getByText("Old Kurta")).toBeInTheDocument();
});

test("Products: a design opens its overview; All combinations lists each combination", () => {
  const view = makeView();
  const openDesignView = jest.fn();
  const openProduct = jest.fn();
  render(<ProductsScreen view={view} openDesign={() => {}} openDesignView={openDesignView} openProduct={openProduct} canEditProducts={false} openImport={() => {}} />);
  fireEvent.click(screen.getByText("Raha"));
  expect(openDesignView).toHaveBeenCalledWith("d1");
  fireEvent.click(screen.getByRole("button", { name: "All combinations" }));
  fireEvent.click(screen.getByText("Raha - Green, Kurta, Palazzo, Without Dupatta"));
  expect(openProduct).toHaveBeenCalledWith("d1~v2");
});

test("Design overview: totals, colours, combinations and actions on the chosen combination", () => {
  // eslint-disable-next-line global-require
  const DesignDetail = require("./DesignDetail").default;
  const view = makeView();
  const group = view.rowsGrouped.find((r) => r.isDesignGroup);
  const openAction = jest.fn();
  const openProduct = jest.fn();
  const openEditor = jest.fn();
  render(<DesignDetail group={group} view={view} onClose={() => {}} openAction={openAction} openProduct={openProduct}
    openEditor={openEditor} openLabels={() => {}} canWrite canEditProducts />);
  expect(screen.getByText("1 colour · 2 combinations")).toBeInTheDocument();
  expect(screen.getByText("in 2 of 2 combinations")).toBeInTheDocument();
  // every action is there; the form lists only this design's combinations (designId)
  ["Print labels", "Recount", "Transfer", "Mark sold"].forEach((name) => expect(screen.getByRole("button", { name })).toBeInTheDocument());
  fireEvent.click(screen.getByRole("button", { name: /Receive/ }));
  expect(openAction).toHaveBeenCalledWith("receive", expect.objectContaining({ designId: "d1" }));
  fireEvent.click(screen.getByRole("button", { name: /Edit design/ }));
  expect(openEditor).toHaveBeenCalledWith("d1");
  fireEvent.click(screen.getByText("Green, Kurta, Palazzo, Light Dupatta"));
  expect(openProduct).toHaveBeenCalledWith("d1~v1");
});
