import { supabase } from "../lib/supabaseClient";
import { staffClient } from "./staffSession";
import { startOrderMode } from "./orderMode";
import config from "../config/config";

// ============================================================
// The order being written, and its draft.
//
// The order screens keep the order in this tab:
//   screen4FormData  products     screen6FormData  payment     reviewFormData  review
// so going back or refreshing loses nothing. While the SA works, the same data
// is also saved by itself as a draft (draft_orders), so an order that is never
// placed stays on the SA's dashboard under Drafts. Placing it removes the draft.
//
// Drafts are always written with the SA's own login: during an order the live
// login is the customer's, and the database lets only the SA update a draft.
// ============================================================
export const PRODUCTS_KEY = "screen4FormData";
export const PAYMENT_KEY = "screen6FormData";
export const DRAFT_ID_KEY = "orderDraftId";

const read = (key) => {
  try { return JSON.parse(sessionStorage.getItem(key) || "null"); } catch { return null; }
};
export const currentDraftId = () => sessionStorage.getItem(DRAFT_ID_KEY) || null;

const hasProducts = (f) => !!(f && (f.selectedProduct || f.orderItems?.length));
/** Is there anything in the order worth keeping? */
export const orderStarted = () => hasProducts(read(PRODUCTS_KEY));

/** Can this order be a draft? Only a customer's order: the signed-in person is the customer, not the SA. */
export function isCustomerLogin(user) {
  const sa = read("associateSession")?.user?.email || read("currentSalesperson")?.email || "";
  return !!user?.id && String(user.email || "").toLowerCase() !== String(sa).toLowerCase();
}

/** What a draft is called in the list. */
export function draftName(form) {
  const names = [...(form?.orderItems || []).map((i) => i.product_name), form?.selectedProduct?.name].filter(Boolean).join(", ") || "Untitled draft";
  return names.length > 80 ? `${names.slice(0, 77)}...` : names;
}

// One save at a time, so two quick saves can never make two drafts.
let queue = Promise.resolve();
const inTurn = (job) => {
  const run = queue.then(job, job);
  queue = run.catch(() => null);
  return run;
};
let lastSaved = "";

/** Save the order in progress as a draft (creates it once, then updates it). Throws when it fails. */
export const saveOrderDraft = (customerId) => inTurn(async () => {
  const form = read(PRODUCTS_KEY);
  if (!hasProducts(form) || !customerId) return null;
  const { resumed, ...products } = form; // `resumed` only matters to the open form
  const form_data = { ...products, payment: read(PAYMENT_KEY), exhibition: read("exhibitionOrder") };
  const id = currentDraftId();
  const text = JSON.stringify([id, form_data]);
  if (id && text === lastSaved) return id;

  const db = await staffClient();
  const draft_name = draftName(form);
  if (id) {
    const { data, error } = await db.from("draft_orders")
      .update({ form_data, draft_name, updated_at: new Date().toISOString() }).eq("id", id).select("id");
    if (error) throw error;
    if (data?.length) { lastSaved = text; return id; }
    // Deleted on the dashboard meanwhile: saved again below as a new one.
  }
  const sp = read("currentSalesperson") || {};
  const { data, error } = await db.from("draft_orders").insert({
    customer_id: customerId,
    salesperson_email: String(read("associateSession")?.user?.email || sp.email || "").toLowerCase(),
    salesperson_name: sp.name || null,
    draft_name,
    form_data,
  }).select("id").single();
  if (error) throw error;
  sessionStorage.setItem(DRAFT_ID_KEY, data.id);
  lastSaved = JSON.stringify([data.id, form_data]);
  return data.id;
});

/** The order was placed or thrown away: remove its draft. Never throws. */
export const removeOrderDraft = () => inTurn(async () => {
  const id = currentDraftId();
  sessionStorage.removeItem(DRAFT_ID_KEY);
  lastSaved = "";
  if (!id) return;
  const db = await staffClient();
  const { error } = await db.from("draft_orders").delete().eq("id", id);
  if (error) console.warn("Draft not removed:", error.message);
}).catch((e) => console.warn("Draft not removed:", e.message));

/**
 * Open a saved draft: park the SA's login, sign the customer in, put the draft
 * back into this tab and go to the order form. Throws a plain message.
 * The caller has already set `currentSalesperson`.
 */
export async function resumeDraft({ draftId, phone, navigate }) {
  if (!phone) throw new Error("The client has no phone number, so the order cannot be opened.");
  const { data: draft, error } = await supabase.from("draft_orders").select("id, form_data, updated_at").eq("id", draftId).maybeSingle();
  if (error || !draft) throw new Error("This draft could not be read. It may have been removed already.");

  const response = await fetch(`${config.SUPABASE_URL}/functions/v1/auto-signin`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: config.SUPABASE_KEY, Authorization: `Bearer ${config.SUPABASE_KEY}` },
    body: JSON.stringify({ phone }),
  });
  const result = await response.json().catch(() => ({}));
  if (!result.success || !result.token) throw new Error("The client could not be signed in. Please try again in a minute.");

  const { data: { session } } = await supabase.auth.getSession();
  if (session) {
    sessionStorage.setItem("associateSession", JSON.stringify({
      access_token: session.access_token, refresh_token: session.refresh_token, user: { email: session.user?.email },
    }));
  }
  const { error: signInError } = await supabase.auth.verifyOtp({ token_hash: result.token, type: "magiclink" });
  if (signInError) {
    sessionStorage.removeItem("associateSession");
    throw new Error("The client could not be signed in. Please try again in a minute.");
  }
  sessionStorage.setItem("returnToAssociate", "true");
  sessionStorage.setItem("requirePasswordVerificationOnReturn", "true");

  const { payment, exhibition, ...form } = draft.form_data || {};
  if (exhibition) startOrderMode("exhibition", JSON.stringify(exhibition));
  else startOrderMode("client");
  sessionStorage.setItem(PRODUCTS_KEY, JSON.stringify({ ...form, resumed: draft.updated_at || true }));
  if (payment) sessionStorage.setItem(PAYMENT_KEY, JSON.stringify(payment));
  sessionStorage.setItem(DRAFT_ID_KEY, draft.id);
  navigate("/product");
}
