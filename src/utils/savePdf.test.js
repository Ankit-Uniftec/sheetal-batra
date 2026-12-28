import savePdf from "./savePdf";
import { supabase } from "../lib/supabaseClient";

jest.mock("../lib/supabaseClient", () => ({ supabase: { storage: { from: jest.fn() } } }));
const store = (uploads, removed = { error: null }) => {
  const s = { upload: jest.fn(), remove: jest.fn(async () => removed) };
  uploads.forEach((u) => s.upload.mockResolvedValueOnce(u));
  supabase.storage.from.mockReturnValue(s);
  return s;
};
const refused = { error: { message: "new row violates row-level security policy" } };

test("a new PDF is saved once, nothing is removed", async () => {
  const s = store([{ error: null }]);
  expect((await savePdf("a.pdf", "x")).error).toBeNull();
  expect(s.remove).not.toHaveBeenCalled();
});

test("a refused overwrite removes the old PDF and saves the new one", async () => {
  const s = store([refused, { error: null }]);
  expect((await savePdf("a.pdf", "x")).error).toBeNull();
  expect(s.remove).toHaveBeenCalledWith(["a.pdf"]);
  expect(s.upload).toHaveBeenCalledTimes(2);
});

test("when it can not be saved at all, the caller is told", async () => {
  store([refused, refused]);
  expect((await savePdf("a.pdf", "x")).error.message).toMatch(/row-level/);
  store([refused], { error: { message: "no" } });
  expect((await savePdf("a.pdf", "x")).error.message).toMatch(/row-level/);
});
