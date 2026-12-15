import { supabase } from "../lib/supabaseClient";

// Supabase enforces a default 1000-row cap per request (configurable per project).
// To fetch tables that exceed this, paginate with .range() in chunks until
// fewer than PAGE_SIZE rows come back.
const PAGE_SIZE = 1000;

/**
 * Fetch every row from a Supabase table, working around the 1000-row default cap.
 *
 * Usage:
 *   const { data, error } = await fetchAllRows("orders", (q) =>
 *     q.select("*").order("created_at", { ascending: false }).eq("status", "pending")
 *   );
 *
 * @param {string} table - Table name (e.g. "orders")
 * @param {(qb) => any} buildQuery - Callback that receives `supabase.from(table)`
 *   and returns the configured query (with .select(), filters, .order(), etc.).
 *   Do NOT call .range() or .limit() inside — this helper handles pagination.
 *   If omitted, defaults to `q.select("*")`.
 * @returns {Promise<{ data: any[], error: any }>}
 */
export async function fetchAllRows(table, buildQuery) {
  const all = [];
  let from = 0;
  while (true) {
    const to = from + PAGE_SIZE - 1;
    const configured = buildQuery
      ? buildQuery(supabase.from(table))
      : supabase.from(table).select("*");
    const { data, error } = await configured.range(from, to);
    if (error) return { data: null, error };
    if (!data || data.length === 0) break;
    all.push(...data);
    if (data.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }
  return { data: all, error: null };
}

/**
 * The same for a long table, reading several pages at a time. Use it only where
 * the query has a unique order (e.g. by id), so pages never overlap.
 */
export async function fetchAllRowsFast(table, buildQuery, atOnce = 8) {
  const all = [];
  for (let from = 0; ; from += PAGE_SIZE * atOnce) {
    // eslint-disable-next-line no-await-in-loop, no-loop-func
    const pages = await Promise.all(Array.from({ length: atOnce }, (_, i) =>
      buildQuery(supabase.from(table)).range(from + i * PAGE_SIZE, from + (i + 1) * PAGE_SIZE - 1)));
    for (const { data, error } of pages) {
      // Past the end of the table: some servers say so instead of answering with no rows.
      if (error && error.code !== "PGRST103") return { data: null, error };
      all.push(...(data || []));
      if (!data || data.length < PAGE_SIZE) return { data: all, error: null };
    }
  }
}
