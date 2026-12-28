import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import SaMeasurements, { sameMeasurements } from "./SaMeasurements";

jest.mock("../../lib/supabaseClient", () => ({ supabase: {} }));
const row = (id, measurements) => ({ id, created_at: `2026-12-${10 + id}T10:00:00`, measurements, orders: { order_no: `SB-${id}` } });

test("orders with the same measurements share one entry, whatever order they were typed in", () => {
  const list = sameMeasurements([row(4, { Blouse: { Bust: "38", Waist: 32 } }), row(3, { Blouse: { Waist: 32, Bust: 38 } }), row(2, { Blouse: { Bust: 40 } }), row(1, { Blouse: {} })]);
  expect(list.map((m) => [m.order, m.also.map((a) => a.order)])).toEqual([["SB-4", ["SB-3"]], ["SB-2", []]]);
});

test("the latest three are shown first, the rest on request", () => {
  render(<SaMeasurements rows={[5, 4, 3, 2, 1].map((n) => row(n, { Blouse: { Bust: 30 + n } }))} />);
  expect(screen.getAllByText("Blouse")).toHaveLength(3);
  expect(screen.getAllByText("Latest")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Show all 5 sets of measurements" }));
  expect(screen.getAllByText("Blouse")).toHaveLength(5);
});

test("nothing saved says so", () => {
  render(<SaMeasurements rows={[row(1, {})]} />);
  expect(screen.getByText("No saved measurements.")).toBeInTheDocument();
});
