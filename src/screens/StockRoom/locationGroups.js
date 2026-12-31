// ============================================================
// Channels on the Locations page: B2B, its partners, the stores…
// A channel can hold locations and other channels (stock_room_group, r48_01).
// Before that SQL is run, locations are split by their type instead.
// ============================================================

const sum = (list, key) => list.reduce((a, x) => a + (x[key] || 0), 0);
const byOrder = (a, b) => (a.sort_order ?? 100) - (b.sort_order ?? 100) || String(a.name).localeCompare(String(b.name));

/**
 * The channels as a tree, each with its own locations and its totals
 * (inner channels included). Locations without a channel come last.
 * @returns {{ id, name, group, locations, children, totals: { locations, units, value, pieces, pieceValue } }[]}
 */
export function channelTree({ groups = [], locations = [], stats = {}, ready = true }) {
  const node = (id, name, group, own, children) => {
    const here = own.map((l) => stats[l.id] || {});
    const inner = children.map((c) => c.totals);
    return {
      id, name, group, locations: own, children,
      totals: {
        locations: own.length + sum(inner, "locations"),
        ...Object.fromEntries(["units", "value", "pieces", "pieceValue"].map((k) => [k, sum(here, k) + sum(inner, k)])),
      },
    };
  };
  const sorted = [...locations].sort(byOrder);
  if (!ready) {
    return [
      node("kind-store", "Stores", null, sorted.filter((l) => l.kind === "store"), []),
      node("kind-other", "Warehouses and partners", null, sorted.filter((l) => l.kind !== "store"), []),
    ].filter((n) => n.locations.length);
  }
  const ids = new Set(groups.map((g) => g.id));
  const parentOf = (g) => (ids.has(g.parent_id) ? g.parent_id : null);
  const build = (parentId, depth) => (depth > 6 ? [] : groups.filter((g) => parentOf(g) === parentId).sort(byOrder)
    .map((g) => node(g.id, g.name, g, sorted.filter((l) => l.group_id === g.id), build(g.id, depth + 1))));
  const tree = build(null, 0);
  const loose = sorted.filter((l) => !ids.has(l.group_id));
  if (loose.length) tree.push(node("none", tree.length ? "No channel yet" : "Locations", null, loose, []));
  return tree;
}

/** Channels as "B2B › Ogaan", for a pick list. `except` and everything inside it are left out. */
export function channelOptions(groups = [], except = null) {
  const out = [];
  const walk = (parentId, path) => {
    if (path.length > 6) return;
    groups.filter((g) => (g.parent_id || null) === parentId && g.id !== except).sort(byOrder).forEach((g) => {
      const label = [...path, g.name];
      out.push({ value: g.id, label: label.join(" › ") });
      walk(g.id, label);
    });
  };
  walk(null, []);
  return out;
}

/** The channel opened by a path of ids ([] = the main list), with the channels passed on the way. */
export function openChannel(tree, path = []) {
  const trail = [];
  let list = tree;
  for (const id of path) {
    const next = list.find((n) => n.id === id);
    if (!next) break;
    trail.push(next);
    list = next.children;
  }
  return { node: trail[trail.length - 1] || null, trail };
}

/** Every location of a channel, inner channels included. */
export const locationsIn = (node) => (node ? [...node.locations, ...node.children.flatMap(locationsIn)] : []);
