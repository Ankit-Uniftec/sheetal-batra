import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import NameWindow from "./NameWindow";
import ProfileWindow, { latestDob } from "./ProfileWindow";
import { changeOrderName, checkOrderName, checkProfile, updateProfile } from "../../utils/clientName";

jest.mock("../../utils/clientName", () => ({ changeOrderName: jest.fn(), checkOrderName: jest.fn(), checkProfile: jest.fn(), updateProfile: jest.fn() }));
beforeEach(() => jest.clearAllMocks());

const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const pick = (name) => fireEvent.click(screen.getByRole("radio", { name }));
const button = (name) => screen.getByRole("button", { name });
const NOW = {
  success: true, name: "Mehr", email: "Old@x.com", gender: "Female", dob: "1990-03-04", phone: "+919800000001", email_used: false,
  orders: { name: 3, name_others: 1, email: 2, email_others: 0, both: 4, both_others: 1, behind: 0, behind_others: 0 },
};
const open = async (now = NOW) => {
  checkProfile.mockResolvedValue(now);
  const onDone = jest.fn();
  render(<ProfileWindow profileId="c1" onClose={() => {}} onDone={onDone} />);
  await screen.findByLabelText("Name");
  return onDone;
};

test("an order: no other orders offered, and a refusal stays in the window", async () => {
  checkOrderName.mockResolvedValue({ success: true, name: "Mehr" });
  changeOrderName.mockResolvedValue({ success: false, message: "This order is delivered." });
  const onDone = jest.fn();
  render(<NameWindow order={{ id: "o1", order_no: "SB-1", delivery_name: "Mehr" }} onClose={() => {}} onDone={onDone} />);
  expect(await screen.findByText(/Only order SB-1 changes/)).toBeInTheDocument();
  pick("Other"); type("Reason in words", "Gift");
  expect(button("Change name")).toBeDisabled(); // same name
  type("New name", "Asha");
  fireEvent.click(button("Change name"));
  expect(await screen.findByText("This order is delivered.")).toBeInTheDocument();
  expect(onDone).not.toHaveBeenCalled();
});

test("the profile is filled in, the phone is locked, and nothing changed can not be saved", async () => {
  await open();
  expect(screen.getByLabelText("Name")).toHaveValue("Mehr");
  expect(screen.getByLabelText("Date of birth")).toHaveValue("1990-03-04");
  expect(screen.getByRole("radio", { name: "Female" })).toHaveAttribute("aria-checked", "true");
  expect(screen.getByLabelText(/Phone/)).toBeDisabled();
  pick("Spelling mistake");
  expect(button("Save profile")).toBeDisabled();
});

test("gender and birthday: saved without asking about old orders", async () => {
  const onDone = await open();
  updateProfile.mockResolvedValue({ success: true, name: "Mehr" });
  pick("Others"); type("Date of birth", "1991-03-04"); pick("Spelling mistake");
  expect(screen.queryByText(/Future orders only/)).toBeNull();
  fireEvent.click(button("Save profile"));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(updateProfile).toHaveBeenCalledWith({ profileId: "c1", details: { name: "Mehr", email: "Old@x.com", gender: "Others", dob: "1991-03-04" }, reason: "Spelling mistake", oldOrders: false });
});

test("a new name: old or future orders must be chosen, with the right count", async () => {
  await open();
  type("Name", " Mehar "); pick("Spelling mistake");
  expect(button("Save profile")).toBeDisabled();
  expect(screen.getByText(/3 old orders with this client's name/)).toBeInTheDocument();
  type("Email", "new@x.com");
  expect(screen.getByText(/4 old orders with this client's name or email/)).toBeInTheDocument();
  pick(/Future and old orders/);
  expect(screen.getByText(/1 of these is by another sales associate/)).toBeInTheDocument();
  expect(button("Save profile")).toBeEnabled();
});

test("another client's email warns first, and is saved only on the second yes", async () => {
  await open();
  type("Email", "Shared@x.com"); pick("Client asked for it"); pick(/Future orders only/);
  checkProfile.mockResolvedValue({ ...NOW, email_used: true });
  fireEvent.click(button("Save profile"));
  expect(await screen.findByText(/Another client already has this email/)).toBeInTheDocument();
  expect(updateProfile).not.toHaveBeenCalled();
  updateProfile.mockResolvedValue({ success: true });
  fireEvent.click(button("Save anyway"));
  await waitFor(() => expect(updateProfile).toHaveBeenCalledWith(expect.objectContaining({ details: expect.objectContaining({ name: "Mehr", email: "shared@x.com" }), oldOrders: false })));
});

test("a birthday this recent and a broken email are stopped", async () => {
  await open();
  pick("Spelling mistake");
  type("Date of birth", "2026-01-01");
  expect(screen.getByText(/at least 10 years old/)).toBeInTheDocument();
  expect(button("Save profile")).toBeDisabled();
  type("Date of birth", ""); type("Email", "abc");
  expect(screen.getByText(/valid email/)).toBeInTheDocument();
  expect(latestDob(new Date(2026, 11, 28))).toBe("2016-12-28");
});

test("old orders left behind earlier can be brought along without another change", async () => {
  await open({ ...NOW, orders: { ...NOW.orders, behind: 2 } });
  updateProfile.mockResolvedValue({ success: true });
  pick(/Update old orders too/); pick("Client asked for it");
  fireEvent.click(button("Save profile"));
  await waitFor(() => expect(updateProfile).toHaveBeenCalledWith(expect.objectContaining({ oldOrders: true })));
});

test("someone who may not update sees why, and no save button", async () => {
  checkProfile.mockResolvedValue({ success: false, message: "You can update only your own clients." });
  render(<ProfileWindow profileId="c1" onClose={() => {}} onDone={() => {}} />);
  expect(await screen.findByText(/only your own clients/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Save profile" })).toBeNull();
});
