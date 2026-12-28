import React, { useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { TagFields } from "./TagFields";

jest.mock("../../lib/supabaseClient", () => ({ supabase: {} }));

function Form() {
  const [v, setV] = useState({ genders: [], categories: [] });
  return <><TagFields id="t" listed={["Suits"]} {...v} onChange={(c) => setV((x) => ({ ...x, ...c }))} /><output data-testid="v">{JSON.stringify(v)}</output></>;
}
const value = () => JSON.parse(screen.getByTestId("v").textContent);

test("both start empty, more than one can be picked, and a typed name uses the list's spelling", () => {
  render(<Form />);
  expect(screen.getByText(/lists it under Women and Kids, as before/)).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Gender (optional)"));
  fireEvent.click(screen.getByRole("option", { name: /Women/ }));
  fireEvent.click(screen.getByRole("option", { name: /Kids/ }));
  expect(value().genders).toEqual(["Women", "Kids"]);
  fireEvent.click(screen.getByLabelText("Category (optional)"));
  const search = screen.getByLabelText("Search Category (optional)");
  ["Capes", "suits "].forEach((t) => { fireEvent.change(search, { target: { value: t } }); fireEvent.keyDown(search, { key: "Enter" }); });
  expect(value().categories.sort()).toEqual(["Capes", "Suits"]);
});
