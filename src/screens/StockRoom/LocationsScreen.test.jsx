import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import LocationsScreen from "./LocationsScreen";

jest.mock("../../lib/supabaseClient", () => ({ supabase: {} }));
jest.mock("./LocationDrawer", () => ({ __esModule: true, default: () => null, UNASSIGNED: "u", TRANSIT: "t", SOLD: "s" }));
jest.mock("./WarehousesScreen", () => ({ __esModule: true, default: () => null }));

const view = {
  tracked: [],
  ledger: {
    installed: true, groupsReady: true, transfers: [], customPieces: [], locationStats: {}, transitStats: {}, locationsById: {}, totals: {},
    groups: [{ id: "b2b", name: "B2B" }, { id: "og", name: "Ogaan", parent_id: "b2b" }],
    locations: [{ id: "k", name: "Ogaan Kolkata", kind: "warehouse", group_id: "og" }],
  },
};
function BrowserBack() { const nav = useNavigate(); return <button type="button" onClick={() => nav(-1)}>browser back</button>; }
const title = () => screen.getByRole("heading", { level: 1 }).textContent;

test("the browser's Back goes up one channel at a time", () => {
  render(<MemoryRouter initialEntries={["/stock-room?view=locations"]}><BrowserBack /><LocationsScreen view={view} go={() => {}} openAction={() => {}} openProduct={() => {}} /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: /^B2B/ }));
  expect(title()).toBe("B2B");
  fireEvent.click(screen.getByRole("button", { name: /^Ogaan/ }));
  expect(title()).toBe("Ogaan");
  expect(screen.getByRole("button", { name: /Ogaan Kolkata/ })).toBeTruthy();
  fireEvent.click(screen.getByText("browser back"));
  expect(title()).toBe("B2B");
  fireEvent.click(screen.getByText("browser back"));
  expect(title()).toBe("Locations");
});

test("opens at a channel from the address", () => {
  render(<MemoryRouter initialEntries={["/stock-room?view=locations&in=b2b,og"]}><LocationsScreen view={view} go={() => {}} openAction={() => {}} openProduct={() => {}} /></MemoryRouter>);
  expect(title()).toBe("Ogaan");
});
