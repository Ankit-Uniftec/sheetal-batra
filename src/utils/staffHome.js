import { supabase } from "../lib/supabaseClient";
import { restoreAssociateSession } from "./restoreAssociateSession";

/** The first page of every role, after signing in. */
export const HOME_OF_ROLE = {
  salesperson: "/AssociateDashboard",
  sa_services: "/AssociateDashboard",
  warehouse: "/warehouseDashboard",
  inventory: "/stock-room", // /inventoryDashboard stays reachable from its menu
  accounts: "/accounts",
  accountant: "/accountant-dashboard",
  head_of_design: "/head-of-design-dashboard",
  scan_station: "/scan-station",
  gm: "/gm-dashboard",
  retail_manager: "/retail-manager-dashboard",
  admin: "/admin",
  coo: "/coo-dashboard",
  ceo: "/ceo-dashboard",
  ceo_assistant: "/ceo-assistant-dashboard",
  assistant_cmo: "/assistant-cmo-dashboard",
  comms: "/comms-dashboard",
  walkin_viewer: "/walkin-dashboard", // walk-in-only login
  marketing_consultant: "/marketing-dashboard", // sales and marketing figures only, no client details
  store_manager: "/store-manager-dashboard",
  shopify_orders: "/shopify-orders-dashboard",
  packaging: "/packaging-dashboard",
  executive: "/b2b-executive-dashboard",
  merchandiser: "/b2b-merchandiser-dashboard",
  production: "/b2b-production-dashboard",
  production_manager: "/production-manager-dashboard",
};

/** These dashboards read who is working from `currentSalesperson`. */
export async function rememberStaff(role, user) {
  const email = String(user.email || "").toLowerCase();
  let who = null;
  if (["executive", "merchandiser", "production"].includes(role)) {
    const { data } = await supabase.from("profiles").select("full_name, store, store_name").eq("id", user.id).single();
    who = { store: data?.store || data?.store_name || "B2B", name: data?.full_name || "", email };
  } else if (role === "production_manager") {
    const { data } = await supabase.from("salesperson").select("name, store").eq("email", email).single();
    who = { store: data?.store || "All", name: data?.name || "", email };
  }
  if (who) sessionStorage.setItem("currentSalesperson", JSON.stringify(who));
}

// A dashboard that sends its own user back here must not start an endless loop.
let sent = [];

/**
 * The sign-in page was opened (Back, a bookmark, the plain address). Someone who
 * is already signed in goes to their dashboard; the form is only for people who
 * are not.
 * @returns {Promise<boolean>} true when the person was sent on
 */
export async function leaveSignInIfSignedIn(navigate) {
  sent = sent.filter((t) => Date.now() - t < 10_000);
  if (sent.length >= 5) return false;
  const { data } = await supabase.auth.getSession();
  const user = data?.session?.user;
  if (!user) return false;
  sent.push(Date.now());

  // An order is open: the live login can be the client's. Back to the staff
  // member's own dashboard, behind its password lock as after any order.
  if (sessionStorage.getItem("associateSession")) return (await restoreAssociateSession(navigate)) !== "/login";

  const email = String(user.email || "").toLowerCase();
  if (!email) return false;
  const { data: row } = await supabase.from("salesperson").select("role").eq("email", email).maybeSingle();
  const home = HOME_OF_ROLE[row?.role];
  if (!home) return false;
  let known = null;
  try { known = JSON.parse(sessionStorage.getItem("currentSalesperson") || "null"); } catch { known = null; }
  if (String(known?.email || "").toLowerCase() !== email) await rememberStaff(row.role, user);
  navigate(home, { replace: true });
  return true;
}
