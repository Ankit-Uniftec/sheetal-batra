import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// ============================================================
// birthday-whatsapp: the birthday message to clients, through spur-whatsapp.
//
//   {"mode":"send"}  the clients whose birthday is today (Indian date). Who is
//                    due is decided by birthday_message_claim (r66_03): one
//                    message per phone number per year, and nobody at all while
//                    the switch in birthday_message_settings is off. Calling it
//                    twice therefore sends nothing twice.
//   {"mode":"test"}  one message to birthday_message_settings.test_phone.
//
// Runs daily at 10:00 am IST from pg_cron (r66_05). The caller chooses neither
// the number nor the text: both come from the database.
// ============================================================

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
const TIME_LIMIT_MS = 100_000;

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** "PRIYA SHAH" -> "Priya". Titles and initials are not a first name, so then the full name stays. */
function greetingName(name: string | null): string {
  const full = String(name || "").trim().replace(/\s+/g, " ").toLowerCase().replace(/(^|[\s.])\S/g, (c) => c.toUpperCase());
  const first = full.split(" ")[0] || "";
  const short = first.replace(/\./g, "").length <= 2 || /^(mrs|miss|smt|prof)\.?$/i.test(first) ? full : first;
  return short || "there";
}

/** The number with its country code, as spur-whatsapp needs it; null when the country is unclear. */
function dialable(phone: string): { phone: string; country?: string } | null {
  const d = phone.replace(/\D/g, "");
  if (phone.trim().startsWith("+")) {
    if (d.startsWith("65") && d.length === 10) return { phone: d, country: "Singapore" };
    return d.length > 10 ? { phone: d } : null;
  }
  if (d.length === 10) return { phone: `91${d}` };
  if (d.length === 11 && d.startsWith("0")) return { phone: `91${d.slice(1)}` };
  return d.length > 10 ? { phone: d } : null;
}

async function sendTo(phone: string, name: string | null, template: string): Promise<{ ok: boolean; refused: boolean; note: string | null }> {
  const to = dialable(phone);
  if (!to) return { ok: false, refused: true, note: "The phone number has no clear country code" };
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/spur-whatsapp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${SERVICE_ROLE_KEY}` },
      body: JSON.stringify({ customerName: greetingName(name), customerPhone: to.phone, customerCountry: to.country || "India", template }),
    });
    const out = await res.json().catch(() => ({}));
    if (res.ok && out?.success) return { ok: true, refused: false, note: null };
    return { ok: false, refused: true, note: JSON.stringify(out?.details || out?.error || res.status).slice(0, 300) };
  } catch (e) {
    // No answer: it may have been sent, so it is never tried again.
    return { ok: false, refused: false, note: `No answer: ${(e as Error).message}`.slice(0, 300) };
  }
}

serve(async (req) => {
  try {
    const { mode = "send" } = await req.json().catch(() => ({}));
    const { data: settings, error } = await db.from("birthday_message_settings").select("*").maybeSingle();
    if (error || !settings) return reply({ success: false, error: error?.message || "Run r66_03 first" }, 500);

    if (mode === "test") {
      if (!settings.test_phone) return reply({ success: false, error: "No test phone saved" }, 400);
      const r = await sendTo(settings.test_phone, "Test", settings.template);
      return reply({ success: r.ok, note: r.note }, r.ok ? 200 : 502);
    }
    if (mode !== "send") return reply({ success: false, error: "Unknown mode" }, 400);
    if (!settings.enabled) return reply({ success: true, sent: 0, note: "Switched off" });

    const started = Date.now();
    let sent = 0;
    let failed = 0;
    // A refused message is not handed out again for 30 minutes: the 11:00 am run tries it.
    while (Date.now() - started < TIME_LIMIT_MS) {
      const { data: due, error: claimError } = await db.rpc("birthday_message_claim", { p_limit: 10 });
      if (claimError) throw new Error(claimError.message);
      if (!due?.length) break;
      for (const c of due) {
        const r = await sendTo(c.phone, c.full_name, settings.template);
        // "sending" stays for a message without an answer, so it is not repeated.
        const { error: logError } = await db.from("birthday_message_log")
          .update(r.ok ? { status: "sent", sent_at: new Date().toISOString() } : { status: r.refused ? "failed" : "sending", note: r.note })
          .eq("phone_key", c.phone_key).eq("year", c.year);
        if (logError) console.error("Birthday log not saved:", logError.message);
        if (r.ok) sent += 1; else failed += 1;
      }
    }
    console.log(`Birthday messages: ${sent} sent, ${failed} not sent`);
    return reply({ success: true, sent, failed });
  } catch (e) {
    console.error("birthday-whatsapp error:", e);
    return reply({ success: false, error: (e as Error).message }, 500);
  }
});
