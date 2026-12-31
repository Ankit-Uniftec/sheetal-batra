import { supabase } from "../lib/supabaseClient";
import { birthdayIn } from "./customerInsights";

// ============================================================
// Client birthdays for the sales associate: the badge ("Birthday in 3 days"),
// the date without the year, and the ready WhatsApp wish.
// ============================================================

/** Birthdays this many days ahead get a badge and a place on Today. */
export const BIRTHDAY_DAYS = 7;
/** Staff sometimes save the order day as the date of birth; nobody this young is a client. */
const MIN_AGE = 10;
const CHUNK = 100;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "31 Dec": the year of birth is never shown. */
export function birthdayDate(dob) {
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(String(dob || ""));
  return m && MONTHS[Number(m[1]) - 1] ? `${Number(m[2])} ${MONTHS[Number(m[1]) - 1]}` : "";
}

/** False for a date of birth that cannot be real (a client under 10 years old). */
export function believableDob(dob, now = new Date()) {
  const year = Number(/^(\d{4})-/.exec(String(dob || ""))?.[1]);
  return !!year && now.getFullYear() - year >= MIN_AGE;
}

/** Is it the client's birthday month? SBBIRTHDAY works only then. */
export function isBirthdayMonth(dob, now = new Date()) {
  const month = Number(/^\d{4}-(\d{2})-\d{2}/.exec(String(dob || ""))?.[1]);
  return believableDob(dob, now) && month === now.getMonth() + 1;
}

/** Why SBBIRTHDAY cannot be used for this client, or "" when it can. `info` is the client as read for the order form. */
export function birthdayCodeProblem(info, now = new Date()) {
  if (!info) return "The client's date of birth could not be checked. Please check the connection and try again.";
  if (!believableDob(info.dob, now)) return "SBBIRTHDAY works only in the client's birthday month, and this client has no correct date of birth saved. Add it in the client's profile first.";
  if (!isBirthdayMonth(info.dob, now)) return `SBBIRTHDAY works only in the client's birthday month. This client's birthday is ${birthdayDate(info.dob)}.`;
  return "";
}

/** Days to the birthday when it is today or in the next week, otherwise null. */
export function upcomingBirthday(dob, now = new Date()) {
  const days = birthdayIn(dob, BIRTHDAY_DAYS, now);
  return days !== null && days >= 0 ? days : null;
}

/** "today" / "tomorrow" / "in 3 days". */
export const birthdayWhen = (days) => (days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`);

/** Titles and initials are not a first name: "Dr Priya Shah" keeps the full name. */
export function greetingName(name) {
  const full = String(name || "").trim().replace(/\s+/g, " ");
  const first = full.split(" ")[0] || "";
  return first.replace(/\./g, "").length <= 2 || /^(mrs|miss|smt|prof)\.?$/i.test(first) ? full : first;
}

export function birthdayMessage(clientName, saName) {
  const to = greetingName(clientName);
  const from = String(saName || "").trim().split(/\s+/)[0] || "Team Sheetal Batra";
  return `Dear ${to || "Client"}, wishing you a very happy birthday from all of us at Sheetal Batra! `
    + `May the year ahead be filled with joy and celebration. Warm regards, ${from}`;
}

/** Opens WhatsApp with the text typed in; the SA sends it. A bare 10-digit number is Indian. */
export function whatsappLink(phone, text) {
  const d = String(phone || "").replace(/\D/g, "");
  if (!d) return "";
  return `https://wa.me/${d.length === 10 ? `91${d}` : d}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

/** { client id: date of birth } for the clients who gave one. A failed read only means no badges. */
export async function fetchBirthdays(clientIds) {
  const ids = [...new Set((clientIds || []).filter(Boolean))];
  const chunks = [];
  for (let i = 0; i < ids.length; i += CHUNK) chunks.push(ids.slice(i, i + CHUNK));
  const out = {};
  await Promise.all(chunks.map(async (c) => {
    const { data, error } = await supabase.from("profiles").select("id, dob").in("id", c).not("dob", "is", null);
    if (error) console.warn("Birthdays not loaded:", error.message);
    (data || []).forEach((p) => { if (believableDob(p.dob)) out[p.id] = p.dob; });
  }));
  return out;
}

/** Clients with a real order whose birthday is today or in the next week, soonest first. */
export function birthdayList(clients, dobs, { isCancelled, now = new Date() }) {
  return clients
    .map((c) => ({ client: c, dob: dobs[c.user_id], days: upcomingBirthday(dobs[c.user_id], now) }))
    .filter((b) => b.days !== null && b.client.orders.some((o) => !isCancelled(o)))
    .sort((a, b) => a.days - b.days || String(a.client.name).localeCompare(String(b.client.name)));
}
