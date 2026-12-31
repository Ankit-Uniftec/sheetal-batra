import React, { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Topline, ProductCell, Badge, SearchField, Icon, usePaged, FormModal } from "./StockRoomUi";
import { PField, FieldRow, Combo } from "./ProductFormUi";
import { formatUnits, formatInr } from "./stockRoomModel";
import { matchesSearch, productSearchText } from "../../utils/searchText";
import { valueOf } from "./designStockRows";
import { saveLocation, newRequestId, saveGroup, deleteGroup, setLocationGroup } from "./stockRoomData";
import { channelTree, channelOptions, locationsIn, openChannel } from "./locationGroups";
import LocationDrawer, { UNASSIGNED, TRANSIT, SOLD } from "./LocationDrawer";
import WarehousesScreen from "./WarehousesScreen";

// ============================================================
// Locations: every place that keeps stock, under its channel (Stores, B2B…).
// The page shows the main channels as cards. A channel opens in the page: its
// own totals, the channels inside it and its locations. A location opens its
// pieces in a side drawer.
// ============================================================

export const CHANNEL_PARAM = "in";
const plural = (n, word) => `${formatUnits(n)} ${word}${Number(n) === 1 ? "" : "s"}`;

/** Add, rename, move or remove a channel. */
export function GroupForm({ group, groups = [], onClose, onDone }) {
  const [name, setName] = useState(group?.name || "");
  const [parentId, setParentId] = useState(group?.parent_id || "");
  const [sortOrder, setSortOrder] = useState(String(group?.sort_order ?? 100));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const run = async (work, text) => {
    setSubmitting(true);
    setError("");
    try { await work(); onDone({ text, tone: "ok" }); } catch (e) { setError(e.message); setSubmitting(false); }
  };
  const save = () => {
    if (!name.trim()) { setError("Give the channel a name."); return; }
    run(() => saveGroup({ id: group?.id, name: name.trim(), parentId, sortOrder }), `${name.trim()} saved.`);
  };
  return (
    <FormModal title={group ? `Edit ${group.name}` : "New Channel"} onClose={onClose} onSubmit={save} submitLabel={group ? "Save Channel" : "Create Channel"}
      sub="A channel groups locations, e.g. B2B, and can sit inside another one." submitting={submitting} error={error} width={560}>
      <PField label="Channel Name" htmlFor="gf-name">
        <input id="gf-name" className="sr-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. B2B" autoFocus />
      </PField>
      <FieldRow>
        <PField label="Inside" htmlFor="gf-parent">
          <Combo id="gf-parent" value={parentId} onChange={setParentId} options={[{ value: "", label: "Nothing: a main channel" }, ...channelOptions(groups, group?.id)]} />
        </PField>
        <PField label="Order In Lists" htmlFor="gf-sort" help="Lower numbers are listed first.">
          <input id="gf-sort" className="sr-input is-num" type="number" value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} />
        </PField>
      </FieldRow>
      {group && (
        <div className="sr-stock-hint" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <span>Removing a channel keeps its locations and their stock. They move up one level.</span>
          <button type="button" className="sr-rowbtn" disabled={submitting} onClick={() => run(() => deleteGroup(group.id), `${group.name} removed.`)}>Remove Channel</button>
        </div>
      )}
    </FormModal>
  );
}

export function LocationForm({ location, existingNames = [], groups = [], groupsReady = false, onClose, onDone }) {
  const [requestId] = useState(newRequestId);
  const [name, setName] = useState(location?.name || "");
  const [kind, setKind] = useState(location?.kind || "warehouse");
  const [city, setCity] = useState(location?.city || "");
  const [prefixes, setPrefixes] = useState((location?.order_prefixes || []).join(", "));
  const [sortOrder, setSortOrder] = useState(String(location?.sort_order ?? 100));
  const [groupId, setGroupId] = useState(location?.group_id || "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const save = async (isActive) => {
    if (!name.trim()) { setError("Give the location a name."); return; }
    if (!location && existingNames.includes(name.trim().toLowerCase())) { setError(`A location called “${name.trim()}” already exists.`); return; }
    setSubmitting(true);
    setError("");
    try {
      const saved = await saveLocation({
        requestId: isActive === false ? newRequestId() : requestId,
        id: location?.id, name, kind, city,
        orderPrefixes: prefixes.split(/[,\s]+/).map((p) => p.trim()).filter(Boolean),
        isActive: isActive !== false, sortOrder,
      });
      if (groupsReady && isActive !== false && (location?.group_id || "") !== groupId) await setLocationGroup(location?.id || saved?.location_id, groupId);
      onDone({ text: isActive === false ? `${name.trim()} closed.` : location ? `${name.trim()} saved.` : `${name.trim()} added.`, tone: "ok" });
    } catch (e) {
      setError(e.message);
      setSubmitting(false);
    }
  };

  const takenName = !location && name.trim() && existingNames.includes(name.trim().toLowerCase());
  return (
    <FormModal title={location ? `Edit ${location.name}` : "New Location"} submitInHead
      sub={location ? "Stores are where orders are placed; warehouses hold stock transferred from the stores." : "A store or storage location. Transfer stock in once it exists."}
      onClose={onClose} onSubmit={() => save(true)} submitLabel={location ? "Save Location" : "Create Location"}
      submitting={submitting} error={error} width={560}>
      <PField label="Location Name" htmlFor="lf-name" help={takenName ? `A location called “${name.trim()}” already exists.` : null} helpTone={takenName ? "crit" : undefined}>
        <input id="lf-name" className="sr-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Mumbai" autoFocus />
      </PField>
      <FieldRow>
        <PField label="Type" htmlFor="lf-kind">
          <Combo id="lf-kind" value={kind} onChange={setKind}
            options={[{ value: "store", label: "Store — orders are placed here" }, { value: "warehouse", label: "Warehouse — holds transferred stock" }]} />
        </PField>
        <PField label="City" htmlFor="lf-city">
          <input id="lf-city" className="sr-input" value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g. New Delhi" />
        </PField>
      </FieldRow>
      {groupsReady && (
        <PField label="Channel" htmlFor="lf-group" help="The section this location is shown under, e.g. Stores or B2B.">
          <Combo id="lf-group" value={groupId} onChange={setGroupId} options={[{ value: "", label: "No channel" }, ...channelOptions(groups)]} />
        </PField>
      )}
      {kind === "store" && (
        <PField label="Order Number Codes" htmlFor="lf-prefix" help="The code in this store's order numbers, e.g. DLC for SB-DLC-…. Used to suggest where a sale came from.">
          <input id="lf-prefix" className="sr-input" value={prefixes} onChange={(e) => setPrefixes(e.target.value)} placeholder="DLC" />
        </PField>
      )}
      <PField label="Order In Lists" htmlFor="lf-sort" help="Lower numbers are listed first.">
        <input id="lf-sort" className="sr-input is-num" type="number" value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} />
      </PField>
      {location && (
        <div className="sr-stock-hint" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <span>Closing hides this location from every list. It must hold no stock.</span>
          <button type="button" className="sr-rowbtn" onClick={() => save(false)} disabled={submitting}>Close Location</button>
        </div>
      )}
    </FormModal>
  );
}

const unitsIn = (sizes) => Object.values(sizes || {}).reduce((a, n) => a + n, 0);

/** Where a design is kept, for the page search. In an open channel (`only` = its locations) just there. */
function SearchResults({ view, q, only, openProduct, openLocation }) {
  const ledger = view.ledger;
  const rows = useMemo(() => view.tracked.map((r) => {
    if (!matchesSearch(productSearchText(r.product), q)) return null;
    const p = ledger.placementById[r.id];
    const places = (only || ledger.locations).map((l) => ({ id: l.id, name: l.name, sizes: p?.byLocation[l.id] })).map((x) => ({ ...x, units: unitsIn(x.sizes) }));
    if (!only) {
      places.push({ id: TRANSIT, name: "On the way", units: unitsIn(ledger.transitId && p?.byLocation[ledger.transitId]) });
      places.push({ id: UNASSIGNED, name: "Not placed", units: p?.unassigned || 0 });
    }
    const here = places.filter((x) => x.units > 0);
    return here.length ? { r, here, units: here.reduce((a, x) => a + x.units, 0), value: here.reduce((a, x) => a + valueOf(r.product, x.sizes), 0) } : null;
  }).filter(Boolean).sort((a, b) => b.units - a.units), [view.tracked, ledger, q, only]);
  const [visible, more] = usePaged(rows, 50, q);
  return (
    <div className="sr-card">
      <div className="sr-card-head"><h2>Where it is</h2><Badge tone="plain">{formatUnits(rows.length)} found</Badge></div>
      <div className="sr-scroller">
        <table className="sr-table sr-rtable" style={{ "--sr-table-min": "760px" }}>
          <thead><tr><th>Design</th><th>Locations</th><th className="n">Units</th><th className="n">Value in locations</th></tr></thead>
          <tbody>
            {visible.map(({ r, here, units, value }) => (
              <tr key={r.id} className="is-link" onClick={() => openProduct(r.id)}>
                <td className="is-primary"><ProductCell product={r.product} /></td>
                <td data-label="Locations" className="is-wide" onClick={(e) => e.stopPropagation()}>
                  <span className="sr-actions">
                    {here.map((x) => <button key={x.id} type="button" className="sr-rowbtn" style={{ margin: 0 }} onClick={() => openLocation(x.id)}>{x.name} · {formatUnits(x.units)}</button>)}
                  </span>
                </td>
                <td data-label="Units" className="n tot">{formatUnits(units)}</td>
                <td data-label="Value in locations" className="n">{formatInr(value)}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={4} className="sr-empty">No ready pieces match that search.</td></tr>}
          </tbody>
        </table>
      </div>
      {more}
    </div>
  );
}

/** One card of the page: a channel or a location. */
function PlaceCard({ name, units, value, lines, onOpen, inside }) {
  return (
    <button type="button" className={`sr-wh-card${inside ? " is-channel" : ""}`} onClick={onOpen}>
      <span className="sr-wh-top"><span className="sr-wh-name">{name}</span>{inside && <Icon name="chevron" width={2} />}</span>
      <span className="sr-wh-v">{formatUnits(units)}<small>unit{units === 1 ? "" : "s"}</small></span>
      {value !== undefined && <span className="sr-wh-money">{formatInr(value)}</span>}
      {lines.filter(Boolean).map((l) => <span key={l} className="sr-wh-meta">{l}</span>)}
    </button>
  );
}

const channelLines = (n) => [
  [n.children.length ? plural(n.children.length, "channel") : "", plural(n.totals.locations, "location")].filter(Boolean).join(" · "),
  n.totals.pieces ? `+ ${plural(n.totals.pieces, "custom piece")} · ${formatInr(n.totals.pieceValue)}` : "",
];
const ChannelCards = ({ nodes, onOpen }) => (
  <div className="sr-loc-cards">
    {nodes.map((n) => <PlaceCard key={n.id} inside name={n.name} units={n.totals.units} value={n.totals.value} lines={channelLines(n)} onOpen={() => onOpen(n.id)} />)}
  </div>
);

/** An open channel: the channels inside it, then its own locations. */
function OpenChannel({ node, stats, onOpen, openLocation }) {
  return (
    <>
      {node.children.length > 0 && (
        <section className="sr-channel">
          <div className="sr-channel-head"><h2>Channels in {node.name}</h2></div>
          <ChannelCards nodes={node.children} onOpen={onOpen} />
        </section>
      )}
      {node.locations.length > 0 && (
        <section className="sr-channel">
          <div className="sr-channel-head"><h2>Locations{node.children.length > 0 ? ` directly in ${node.name}` : ""}</h2></div>
          <div className="sr-loc-cards">
            {node.locations.map((l) => {
              const s = stats[l.id] || { units: 0, value: 0, designs: 0, pieces: 0 };
              return (
                <PlaceCard key={l.id} name={l.name} units={s.units} value={s.value} onOpen={() => openLocation(l.id)}
                  lines={[`${s.units ? plural(s.designs, "design") : "No stock placed"}${l.city ? ` · ${l.city}` : ""}`, s.pieces > 0 && `+ ${plural(s.pieces, "custom piece")} · ${formatInr(s.pieceValue)}`]} />
              );
            })}
          </div>
        </section>
      )}
      {!node.locations.length && !node.children.length && <p className="sr-empty">No locations in this channel yet. Edit a location and choose this channel.</p>}
    </>
  );
}

export default function LocationsScreen({ view, warehouses, openProduct, openAction, canWrite, onEditLocation, onEditGroup, openReceiveTransfer, go, initialOpen = null }) {
  const ledger = view.ledger;
  const [opened, setOpened] = useState(initialOpen);
  const [search, setSearch] = useState("");
  // The channels opened, outermost first, in the address (?in=a,b): the browser's Back goes up one level.
  const [params, setParams] = useSearchParams();
  const inside = params.get(CHANNEL_PARAM) || "";
  const path = inside ? inside.split(",") : [];
  const shown = useRef(inside);
  useEffect(() => {
    if (shown.current === inside) return;
    shown.current = inside;
    setSearch("");
    setOpened(null);
    window.scrollTo?.({ top: 0 });
  }, [inside]);
  const q = search.trim().toLowerCase();
  const tree = useMemo(() => (ledger?.installed
    ? channelTree({ groups: ledger.groups, locations: ledger.locations, stats: ledger.locationStats, ready: ledger.groupsReady }) : []), [ledger]);

  // Location tracking not set up on this database: keep today's view.
  if (!ledger?.installed) {
    return (
      <>
        {ledger?.ready && (
          <div style={{ padding: "16px 26px 0" }}>
            <p className="sr-callout is-info" style={{ margin: 0 }}>
              <Icon name="alert" width={1.8} />
              <span>Location tracking isn't set up on this database yet, so this shows the current Warehouses tab records.</span>
            </p>
          </div>
        )}
        <WarehousesScreen view={view} warehouses={warehouses} openProduct={openProduct} />
      </>
    );
  }

  const t = ledger.totals;
  const waiting = ledger.transfers.filter((x) => x.status === "transit").length;
  const noPlace = ledger.customPieces.filter((p) => !p.location_id).length;
  const { node, trail } = openChannel(tree, path);
  const inNode = locationsIn(node);
  const goTo = (next) => setParams((prev) => {
    const p = new URLSearchParams(prev);
    if (next.length) p.set(CHANNEL_PARAM, next.join(",")); else p.delete(CHANNEL_PARAM);
    return p;
  });
  const stats = node ? [
    ["Stock value", formatInr(node.totals.value), `in ${node.name}, at MRP`],
    ["Units", formatUnits(node.totals.units), plural(node.totals.locations, "location")],
    ["Custom pieces", formatUnits(node.totals.pieces), node.totals.pieces ? `${formatInr(node.totals.pieceValue)}, not in the units` : "not in the units"],
  ] : [
    ["Stock value", formatInr(t.placedValue), "in locations, at MRP"],
    ["Units in locations", formatUnits(t.placedUnits), plural(ledger.locations.length, "location")],
    ["Custom pieces", formatUnits(t.customPieces), `${formatInr(t.customPieceValue)}, not in the units${noPlace ? ` · ${noPlace} without a location` : ""}`],
  ];
  const channelNames = Object.fromEntries(channelOptions(ledger.groups).map((o) => [o.value, o.label]));
  // Only what needs a person: nothing here when every piece has a place.
  const unsettled = [
    [UNASSIGNED, "Not placed yet", t.unassignedUnits, "in the count, but in no location"],
    [SOLD, "Sold, location not chosen", t.toAssignUnits, "still counted at a location"],
    [TRANSIT, "On the way", t.inTransitUnits, `${waiting ? `${plural(waiting, "transfer")} to receive` : "sent, not received"}${ledger.transitStats.pieces ? ` · + ${plural(ledger.transitStats.pieces, "custom piece")}` : ""}`],
  ].filter((x) => x[2] > 0);

  return (
    <>
      <Topline title={node ? node.name : "Locations"} sub={node ? "Open a location to see the pieces in it" : "Open a channel to see its locations"}>
        <SearchField value={search} onChange={setSearch} placeholder={node ? `Find a design or SKU in ${node.name}` : "Find a design or SKU"} label="Find where a design is kept" />
        {canWrite && (
          <>
            <button type="button" className="sr-btn" onClick={() => openAction("transfer")}><Icon name="transfer" width={1.7} />Transfer</button>
            {ledger.groupsReady && <button type="button" className="sr-btn" onClick={() => onEditGroup(null)}><Icon name="plus" width={2} />Add channel</button>}
            <button type="button" className="sr-btn" onClick={() => onEditLocation(null)}><Icon name="plus" width={2} />Add location</button>
          </>
        )}
      </Topline>
      <div className="sr-body">
        {node && (
          <nav className="sr-crumbs" aria-label="Channels">
            <button type="button" className="sr-btn" onClick={() => goTo(trail.slice(0, -1).map((n) => n.id))}><Icon name="chevron" width={2} />Back</button>
            <ol>
              <li><button type="button" onClick={() => goTo([])}>Locations</button></li>
              {trail.map((n, i) => (
                <li key={n.id}>{i === trail.length - 1 ? <b aria-current="page">{n.name}</b> : <button type="button" onClick={() => goTo(trail.slice(0, i + 1).map((x) => x.id))}>{n.name}</button>}</li>
              ))}
            </ol>
            {canWrite && node.group && <button type="button" className="sr-btn sr-crumbs-edit" onClick={() => onEditGroup(node.group)}>Edit channel</button>}
          </nav>
        )}
        {q ? <SearchResults view={view} q={q} only={node ? inNode : undefined} openProduct={openProduct} openLocation={setOpened} /> : (
          <>
            <div className="sr-grid k3" style={{ marginBottom: 24 }}>
              {stats.map(([label, value, note]) => (
                <div key={label} className="sr-mk-item sr-stat"><span className="sr-label">{label}</span><span className="sr-mk-v">{value}</span><span className="sr-muted">{note}</span></div>
              ))}
            </div>
            {node
              ? <OpenChannel node={node} stats={ledger.locationStats} onOpen={(id) => goTo([...trail.map((n) => n.id), id])} openLocation={setOpened} />
              : <section className="sr-channel"><ChannelCards nodes={tree} onOpen={(id) => goTo([id])} /></section>}
            {!node && unsettled.length > 0 && (
              <section className="sr-channel">
                <div className="sr-channel-head"><h2 style={{ fontSize: "1.2rem" }}>To sort out</h2><span className="sr-channel-sum">Pieces whose place is not settled</span></div>
                <div className="sr-loc-cards">
                  {unsettled.map(([id, name, units, note]) => <PlaceCard key={id} name={name} units={units} lines={[note]} onOpen={() => setOpened(id)} />)}
                </div>
              </section>
            )}
          </>
        )}
      </div>
      {opened && (
        <LocationDrawer key={opened} id={opened} view={view} channelName={channelNames[ledger.locationsById[opened]?.group_id]} onClose={() => setOpened(null)}
          openProduct={openProduct} openAction={openAction} canWrite={canWrite} onEditLocation={onEditLocation} openReceiveTransfer={openReceiveTransfer} go={go} />
      )}
    </>
  );
}
