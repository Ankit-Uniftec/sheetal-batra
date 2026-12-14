// ============================================================
// The same order is never placed twice from this browser.
//
// A duplicated tab, Back, or a refresh on the last page can hold an order that
// was already placed. Every product line gets its own id when it is added, so a
// line that is already in a placed order means "this order again".
// ============================================================
const KEY = "sb-placed-lines";
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; } };
const idsOf = (items) => (items || []).map((it) => it?._id).filter(Boolean);

/** The number of the order these lines are already in, or null. */
export function placedAs(items) {
  const ids = new Set(idsOf(items));
  return read().find(([id]) => ids.has(id))?.[1] || null;
}

export function rememberPlaced(items, orderNo) {
  const rows = [...read(), ...idsOf(items).map((id) => [id, orderNo])].slice(-400);
  try { localStorage.setItem(KEY, JSON.stringify(rows)); } catch { /* storage full: the server checks remain */ }
}
