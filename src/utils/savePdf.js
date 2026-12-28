import { supabase } from "../lib/supabaseClient";

/**
 * Save an order PDF, replacing the one already there. Staff may add and remove
 * files in this store but not overwrite them, so a refused overwrite removes the
 * old PDF and saves the new one. Returns { error } like the upload itself.
 */
export default async function savePdf(filename, blob) {
  const store = supabase.storage.from("invoices");
  const put = () => store.upload(filename, blob, { upsert: true, contentType: "application/pdf" });
  const first = await put();
  if (!first.error) return first;
  const { error } = await store.remove([filename]);
  return error ? first : put();
}
