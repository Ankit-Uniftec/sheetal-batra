import { channelTree, locationsIn, openChannel } from "./locationGroups";

const groups = [{ id: "b2b", name: "B2B" }, { id: "ogaan", name: "Ogaan", parent_id: "b2b" }, { id: "stores", name: "Stores" }];
const locations = [
  { id: "1", name: "Ogaan Delhi", group_id: "ogaan" }, { id: "2", name: "Ogaan Mumbai", group_id: "ogaan" },
  { id: "3", name: "Aza", group_id: "b2b" }, { id: "4", name: "Ludhiana", group_id: "stores" },
];
const tree = channelTree({ groups, locations, stats: { 1: { units: 2 }, 3: { units: 5 } } });

test("opening a channel, then the one inside it", () => {
  expect(openChannel(tree, [])).toEqual({ node: null, trail: [] });
  expect(openChannel(tree, ["b2b"]).node.totals.units).toBe(7);
  const inner = openChannel(tree, ["b2b", "ogaan"]);
  expect(inner.trail.map((n) => n.name)).toEqual(["B2B", "Ogaan"]);
  expect(inner.node.totals.units).toBe(2);
});
test("a channel that no longer exists opens the last one that does", () => {
  expect(openChannel(tree, ["b2b", "gone"]).node.name).toBe("B2B");
});
test("every location of a channel, inner ones too", () => {
  expect(locationsIn(openChannel(tree, ["b2b"]).node).map((l) => l.id).sort()).toEqual(["1", "2", "3"]);
  expect(locationsIn(null)).toEqual([]);
});
