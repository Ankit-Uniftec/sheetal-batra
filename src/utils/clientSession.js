import { supabase } from "../lib/supabaseClient";
import config from "../config/config";

/**
 * Hand the device over to the client's session so staff can place an order for
 * them in the order form: the same steps "Continue draft" uses in Order History.
 * The staff session is kept in sessionStorage and asked back (with the staff
 * password) when the order is done.
 *
 * @param {string} phone the client's phone number
 * @throws when the phone is missing or the sign-in fails
 */
export async function switchToClientSession(phone) {
  if (!phone) throw new Error("The client's phone number is missing, so the order form can't be opened for them.");

  const { data: { session } } = await supabase.auth.getSession();
  if (session) {
    sessionStorage.setItem("associateSession", JSON.stringify({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      user: { email: session.user?.email },
    }));
  }
  sessionStorage.setItem("returnToAssociate", "true");
  sessionStorage.setItem("requirePasswordVerificationOnReturn", "true");

  const response = await fetch(`${config.SUPABASE_URL}/functions/v1/auto-signin`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: config.SUPABASE_KEY,
      Authorization: `Bearer ${config.SUPABASE_KEY}`,
    },
    body: JSON.stringify({ phone }),
  });
  const result = await response.json();
  if (!result.success || !result.token) throw new Error(result.error || "The client could not be signed in.");

  const { error } = await supabase.auth.verifyOtp({ token_hash: result.token, type: "magiclink" });
  if (error) throw new Error(`The client could not be signed in: ${error.message}`);

  // a fresh order form
  sessionStorage.removeItem("screen4FormData");
  sessionStorage.removeItem("screen6FormData");
}
