import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import AccessoryEditor from "./AccessoryEditor";
import { saveDesign, setDesignOnSale } from "../../utils/catalogue/designData";
import { receiveStock } from "./stockRoomData";

jest.mock("../../lib/supabaseClient", () => ({ supabase: {} }));
jest.mock("./stockRoomShopify", () => ({ ...jest.requireActual("./stockRoomShopify"), COUNT_CHANGES_ON: true }));
jest.mock("./stockRoomData", () => ({
  checkStockRoomLogin: jest.fn(), createCollection: jest.fn(), setProductCollections: jest.fn(), receiveStock: jest.fn(), newRequestId: () => "r1",
}));
jest.mock("../../utils/catalogue/productTagsData", () => ({ loadCategoryList: jest.fn() }));
jest.mock("../../utils/catalogue/designData", () => ({
  loadDesign: jest.fn(), loadDesignOptions: jest.fn(), saveDesign: jest.fn(), setDesignOnSale: jest.fn(),
}));

const ledger = { installed: true, collections: [], collectionsByProduct: {}, locations: [{ id: "L1", name: "GK Delhi Store", is_active: true }], locationsById: { L1: { name: "GK Delhi Store" } }, transitId: null };

beforeEach(() => {
  window.HTMLElement.prototype.scrollIntoView = () => {};
  const data = require("../../utils/catalogue/designData");
  data.loadDesignOptions.mockResolvedValue({ colors: [{ name: "Red", hex: "#f00" }, { name: "Blue", hex: "#00f" }], designNames: [] });
  data.loadDesign.mockResolvedValue({ colours: [{ id: "c1", colour: "Red" }], variations: [{ id: "v1", colour_id: "c1" }] });
  data.saveDesign.mockResolvedValue({ id: "p1", sku: "SKU-9" });
  require("../../utils/catalogue/productTagsData").loadCategoryList.mockResolvedValue({ ready: false, categories: [] });
});

function pick(label, option) {
  fireEvent.focus(screen.getByLabelText(label));
  fireEvent.mouseDown(screen.getByRole("option", { name: option }));
}

async function fill(props) {
  const onDone = jest.fn();
  render(<div className="sr"><AccessoryEditor productId={null} user={{ email: "x" }} canSave ledger={ledger} onClose={() => {}} onDone={onDone} {...props} /></div>);
  fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Red Rose Potli" } });
  fireEvent.change(screen.getByLabelText(/^Price/), { target: { value: "5500" } });
  pick("Type", "Potli");
  fireEvent.click(screen.getByRole("button", { name: "Colours" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /Red/ }));
  return onDone;
}

test("asks for no top, bottom or measurements", async () => {
  render(<div className="sr"><AccessoryEditor productId={null} user={{}} canSave ledger={ledger} onClose={() => {}} onDone={() => {}} /></div>);
  await screen.findByLabelText("Name");
  expect(screen.queryByText(/^(Top|Bottom|Measurements)$/)).toBeNull();
});

test("saves the accessory; opening stock that fails is reported and not saved twice", async () => {
  receiveStock.mockRejectedValue(new Error("No connection."));
  const onDone = await fill();
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  pick("Opening stock at", "GK Delhi Store");
  fireEvent.change(screen.getByLabelText("Red at GK Delhi Store"), { target: { value: "3" } });
  fireEvent.click(screen.getByRole("button", { name: "Save accessory" }));
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  expect(saveDesign).toHaveBeenCalledTimes(1);
  expect(saveDesign.mock.calls[0][0]).toMatchObject({ accessoryType: "Potli", sizes: ["Free Size"], options: { top: ["Potli"] } });
  expect(setDesignOnSale).toHaveBeenCalledWith("p1", true);
  expect(receiveStock.mock.calls[0][0]).toMatchObject({ locationId: "L1", lines: [{ size: "Free Size", qty: 3 }] });
  expect(onDone.mock.calls[0][0]).toMatchObject({ tone: "crit", text: expect.stringMatching(/saved \(SKU-9\).*GK Delhi Store was not saved, add it with Receive: No connection/) });
});
