import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { Topline, ProductCell, Badge } from "./StockRoomUi";
import { formatUnits, formatDay, sizeLabel, TYPE_LABELS, REASON_LABELS, productType } from "./stockRoomModel";
import { retryShopify, SHOPIFY_SYNC_ON } from "./stockRoomShopify";
import { loadShopifyStockIssues, loadShopifySyncState, readShopifyCatalogue, retryShopifyChange } from "../../utils/shopifyInventory";
import { reviewShopify } from "../../utils/catalogue/shopifyReview";
import { supabase } from "../../lib/supabaseClient";
import { fetchAllRows } from "../../utils/fetchAllRows";
import { listingName } from "../../utils/storeCategory";

// Roles the edge function lets read the Shopify catalogue (shopify-inventory-v2 SET_ROLES).
const CATALOGUE_ROLES = ["inventory", "admin", "assistant_cmo", "gm", "coo", "ceo", "store_manager"];

// Click a design anywhere on this screen to open it (stock, sizes, editor)
// and fix it there (client, 25 Nov 2026), instead of finding it again in
// Catalogue or Stock.
const OpenDesign = createContext(null);
function DesignCell({ product }) {
  const ctx = useContext(OpenDesign);
  if (!product) return "Product no longer live";
  if (!ctx?.open || !ctx.rowsById?.[product.id]) return <ProductCell product={product} />;
  return (
    <button type="button" className="sri-open" title="Open this design to fix it"
      onClick={(e) => { e.stopPropagation(); ctx.open(product.id); }}>
      <ProductCell product={product} />
      <span className="sri-open-cue">Open ›</span>
    </button>
  );
}

// Findings in the existing product data. Each section names the rows so they
// can be corrected: most in the product editor (click the row), an impossible
// size count with Recount. Nothing is changed on this screen by itself.
const SECTIONS = [
  {
    key: "duplicateShopifyIds", tone: "crit", tag: "Double counting",
    title: "Shopify IDs used by more than one design",
    why: "Two designs sharing one Shopify ID share one Shopify stock count, so every sale of either reduces it.",
  },
  {
    key: "malformedShopifyIds", tone: "crit", tag: "Will not sync",
    title: "LXRTS designs with a missing or invalid Shopify ID",
    why: "Stock sync looks a design up by its full gid://shopify/Product/… ID. Anything else never syncs.",
  },
  {
    key: "invalidVariants", tone: "crit", tag: "Wrong count",
    title: "Sizes holding an impossible count",
    why: "A count below zero, or in the billions, is not stock. These sizes are left out of every total here — but other screens that add up size stock will show them as real.",
  },
  {
    key: "duplicateSizes", tone: "low", tag: "Duplicate rows",
    title: "LXRTS designs with the same size stored more than once",
    why: "Each size should have one stock record. With copies, screens can disagree depending on which copy they read. The Stock Room uses the largest copy — the one order placement reduces.",
  },
  {
    key: "lxrtsWithoutVariants", tone: "low", tag: "No sizes",
    title: "LXRTS designs with no size records",
    why: "Without size records these designs show zero stock everywhere, including the order form's size list.",
  },
  {
    key: "customUnlimited", tone: "low", tag: "Not counted",
    title: "Custom pieces set to unlimited (9999)",
    why: "Custom pieces hold real stock. On the unlimited value they are excluded from every stock total.",
  },
  {
    key: "mtoWithStock", tone: "info", tag: "For information",
    title: "Made to order designs holding a small stock count",
    why: "Made to order carries no inventory, so this count is ignored and changes no total. Listed in case a design was meant to be a custom piece. Counts of 1,000 or more are the unlimited value reduced by sales, and are not listed.",
  },
];

// Every section is Design first, so on narrow screens each row reads as a card
// headed by the design, with the section's own facts labelled beneath it.
function Rows({ sectionKey, items, onRecount, rowsById }) {
  if (sectionKey === "duplicateShopifyIds") {
    return items.flatMap((dup) => dup.products.map((p) => (
      <tr key={`${dup.shopifyId}-${p.id}`} data-product={p.id}>
        <td className="is-primary"><DesignCell product={p} /></td>
        <td data-label="Shared Shopify ID" className="sr-mono wrap">{dup.shopifyId}</td>
        <td data-label="Store">{listingName(p.store_category)}</td>
        <td data-label="On hand" className="n">{rowsById?.[p.id]?.stock.tracked ? formatUnits(rowsById[p.id].stock.total) : "—"}</td>
      </tr>
    )));
  }
  if (sectionKey === "invalidVariants") {
    return items.map(({ product, size, qty }, i) => (
      <tr key={`${product.id}-${size}-${i}`}>
        <td className="is-primary"><DesignCell product={product} /></td>
        <td data-label="Size">{size}</td>
        <td data-label="Stored count" className="n">{formatUnits(qty)}</td>
        <td>{onRecount && <button type="button" className="sr-rowbtn" onClick={() => onRecount(product.id, size)}>Recount</button>}</td>
      </tr>
    ));
  }
  if (sectionKey === "duplicateSizes") {
    return items.map(({ product, sizes }) => (
      <tr key={product.id} data-product={product.id}>
        <td className="is-primary"><DesignCell product={product} /></td>
        <td data-label="Stored more than once" className="wrap is-wide">
          <span className="sr-szc-list">
            {sizes.map(({ size, counts }) => (
              <span key={size} className="sr-szc">{size} <b>×{counts.length}</b> {counts.map((c) => formatUnits(c)).join(" / ")}</span>
            ))}
          </span>
        </td>
      </tr>
    ));
  }
  return items.map((p) => (
    <tr key={p.id} data-product={p.id}>
      <td className="is-primary"><DesignCell product={p} /></td>
      <td data-label="Type">{TYPE_LABELS[productType(p)]}</td>
      {sectionKey !== "lxrtsWithoutVariants" && (
        <td data-label={sectionKey === "malformedShopifyIds" ? "Stored ID" : "Stored count"} className="sr-mono">
          {sectionKey === "malformedShopifyIds" ? (p.shopify_product_id || "empty") : formatUnits(p.inventory)}
        </td>
      )}
    </tr>
  ));
}

const HEADS = {
  duplicateShopifyIds: ["Design", "Shared Shopify ID", "Store", "On hand"],
  invalidVariants: ["Design", "Size", "Stored count", ""],
  duplicateSizes: ["Design", "Sizes stored more than once · count in each copy"],
  malformedShopifyIds: ["Design", "Type", "Stored ID"],
  mtoWithStock: ["Design", "Type", "Stored count"],
  customUnlimited: ["Design", "Type", "Stored count"],
  lxrtsWithoutVariants: ["Design", "Type"],
};

const SHOPIFY_LABEL = { pending: "Not settled", not_sent: "Not sent", failed: "Failed" };

// What the team should do about a line Shopify refused, in plain words
// (client, 25 Nov 2026: "it shows an error, not clear what to do").
function shopifyFix(m, product) {
  const err = String(m.shopify_error || "");
  if (product?.design_combo) {
    if (/not linked/i.test(err) || !err) return "Open the design, Edit design, step Shopify: link this colour and size, then send again.";
  } else if (!product?.shopify_product_id) return "This design is not linked to Shopify yet. Open it, add its Shopify product ID in Edit (or create it on Shopify first), then send again.";
  if (/not linked to a Shopify variant/i.test(err)) return "This size is missing on Shopify. Add the size to the design in Shopify admin (or check the size name matches), then send again.";
  if (/no inventory item|not stocked/i.test(err)) return "In Shopify admin, open this size and turn on Track quantity (stocked at the LXRTS location), then send again.";
  if (/several Shopify locations/i.test(err)) return "This size is stocked at more than one Shopify location. Ask the developer to set the LXRTS location.";
  if (/No answer from Shopify|kept changing|timed? ?out|fetch/i.test(err)) return "Shopify did not answer. Check this size's stock on Shopify, then send again.";
  if (m.shopify_status === "failed") return err ? `Shopify said: ${err}` : "Shopify refused the change. Check the design on Shopify, then send again.";
  return "Not sent yet: press Send to Shopify now.";
}

function ShopifyUnsent({ view, canWrite, onShopifyRetried }) {
  const ledger = view.ledger;
  const [sending, setSending] = useState(false);
  const rows = ledger.shopifyUnsent;
  if (!rows.length) return null;

  const send = async () => {
    setSending(true);
    const result = await retryShopify(rows);
    setSending(false);
    onShopifyRetried({
      text: result.failed.length
        ? `${result.sent} sent to Shopify; ${result.failed.length} still failing: ${result.failed.slice(0, 3).join("; ")}`
        : `${result.sent} change${result.sent === 1 ? "" : "s"} sent to Shopify.`,
      tone: result.failed.length ? "crit" : "ok",
    });
  };

  return (
    <div className="sr-card" style={{ marginBottom: 16, borderColor: "var(--sr-gold-line)" }}>
      <div className="sr-card-head">
        <h2>Shopify changes not sent</h2>
        <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <Badge tone="low">{formatUnits(rows.length)}</Badge>
          {SHOPIFY_SYNC_ON && canWrite && (
            <button type="button" className="sr-btn sr-btn-primary" onClick={send} disabled={sending}>{sending ? "Sending…" : "Send to Shopify now"}</button>
          )}
        </span>
      </div>
      <p className="sr-card-sub">
        {SHOPIFY_SYNC_ON
          ? "These LXRTS stock changes were saved here but did not reach Shopify, so the website may still show the old stock. Each line says what to do; after fixing it on Shopify, press Send to Shopify now."
          : "Shopify is not updated from this environment, so these LXRTS changes were saved here only. That is expected while testing: the live store is untouched."}
      </p>
      <div className="sr-scroller">
        <table className="sr-table sr-rtable" style={{ "--sr-table-min": "1080px" }}>
          <thead><tr><th>Design</th><th>When</th><th>Type</th><th>Size</th><th className="n">Shopify should change by</th><th>Status</th><th>What to do</th></tr></thead>
          <tbody>
            {rows.slice(0, 50).map((m) => {
              const p = view.productsById[m.product_id];
              return (
                <tr key={m.id}>
                  <td className="is-primary"><DesignCell product={p} /></td>
                  <td data-label="When">{formatDay(m.occurred_at)}</td>
                  <td data-label="Type">{REASON_LABELS[m.reason] || m.reason}</td>
                  <td data-label="Size">{m.size ? sizeLabel(m.size) : "—"}</td>
                  <td data-label="Change" className={`n tot ${m.legacy_delta > 0 ? "sr-pos" : "sr-neg"}`}>{m.legacy_delta > 0 ? "+" : ""}{m.legacy_delta}</td>
                  <td data-label="Status" title={m.shopify_error || undefined}><Badge tone={m.shopify_status === "failed" ? "crit" : "low"}>{SHOPIFY_LABEL[m.shopify_status]}</Badge></td>
                  <td data-label="What to do" className="wrap" style={{ minWidth: 260, fontSize: 13 }}>{shopifyFix(m, p)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > 50 && <p className="sr-note">Showing the latest 50 of {formatUnits(rows.length)}. All of them are in Movements.</p>}
    </div>
  );
}

const SOURCE_LABEL = {
  "order-placed": "Order placed", "order-cancelled": "Order cancelled", "inventory-dashboard": "Inventory dashboard",
  "admin-dashboard": "Admin dashboard", "ceo-dashboard": "CEO dashboard", app: "App",
};
const minutesAgo = (iso) => {
  if (!iso) return null;
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? "just now" : m === 1 ? "1 minute ago" : m < 120 ? `${m} minutes ago` : `${Math.round(m / 60)} hours ago`;
};

/**
 * The every-minute Shopify stock sync and every LXRTS change Shopify refused
 * or did not confirm, from any screen except the Stock Room (which has its own
 * list above). Renders nothing until the sync tables exist.
 */
function ShopifySyncIssues({ view, canWrite, onShopifyRetried }) {
  const [state, setState] = useState(null);
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(null);
  const load = useCallback(async () => {
    const s = await loadShopifySyncState();
    setState(s);
    if (!s) return;
    try { setRows(await loadShopifyStockIssues()); } catch { setRows([]); }
  }, []);
  useEffect(() => { load(); }, [load]);
  if (!state) return null;

  const stale = !state.last_ok_at || Date.now() - new Date(state.last_ok_at).getTime() > 5 * 60000;
  const retry = async (row) => {
    setBusy(row.id);
    const r = await retryShopifyChange(row.id);
    setBusy(null);
    onShopifyRetried({ text: r.ok ? `Sent to Shopify: ${sizeLabel(row.size)} is now ${r.after}.` : `Still failing: ${r.error}`, tone: r.ok ? "ok" : "crit" });
    load();
  };

  return (
    <div className="sr-card" style={{ marginBottom: 16, borderColor: "var(--sr-gold-line)" }}>
      <div className="sr-card-head">
        <h2>Shopify stock sync</h2>
        <Badge tone={stale ? "crit" : rows?.length ? "low" : "ok"}>{stale ? "Not running" : rows?.length ? `${formatUnits(rows.length)} to check` : "Running"}</Badge>
      </div>
      <p className="sr-card-sub">
        Shopify holds the true LXRTS count. Every minute the app copies Shopify's numbers for designs just sold on the website and a rotating batch of the rest.
        {" "}Last run {minutesAgo(state.last_run_at) || "never"}{state.last_ok_at ? `, ${formatUnits(state.last_checked || 0)} designs checked, ${formatUnits(state.last_changed || 0)} sizes updated` : ""}.
        {state.last_error ? ` Note: ${state.last_error}` : ""}
      </p>
      {rows?.length > 0 && (
        <div className="sr-scroller">
          <table className="sr-table sr-rtable" style={{ "--sr-table-min": "900px" }}>
            <thead><tr><th>Design</th><th>When</th><th>From</th><th>Size</th><th className="n">Change</th><th>Problem</th><th></th></tr></thead>
            <tbody>
              {rows.slice(0, 50).map((m) => {
                const p = view.productsById[m.product_id];
                const change = m.action === "set" ? `set to ${m.requested_quantity}` : `${m.requested_change > 0 ? "+" : ""}${m.requested_change}`;
                return (
                  <tr key={m.id}>
                    <td className="is-primary"><DesignCell product={p} /></td>
                    <td data-label="When">{formatDay(m.created_at)}</td>
                    <td data-label="From">{SOURCE_LABEL[m.source] || m.source || "—"}{m.order_no ? ` · ${m.order_no}` : ""}</td>
                    <td data-label="Size">{m.size ? sizeLabel(m.size) : "—"}</td>
                    <td data-label="Change" className="n tot">{change}</td>
                    <td data-label="Problem" style={{ whiteSpace: "normal" }}>{m.status === "unknown" ? "Shopify did not answer. Check this size on Shopify before changing it again." : m.error}</td>
                    <td data-label="">
                      {m.status === "failed" && m.retryable && canWrite
                        ? <button type="button" className="sr-btn" disabled={busy === m.id} onClick={() => retry(m)}>{busy === m.id ? "Sending…" : "Retry"}</button>
                        : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/**
 * Catalogue step 8: the Shopify review list. Reads the Shopify catalogue on
 * request (read only) and lists what the app does not link to yet.
 */
function ShopifyReview() {
  const [state, setState] = useState({ busy: false, read: 0, error: "", result: null, at: null });
  const run = async () => {
    setState({ busy: true, read: 0, error: "", result: null, at: null });
    try {
      const sh = await readShopifyCatalogue((n) => setState((s) => ({ ...s, read: n })));
      if (!sh.ok) { setState({ busy: false, read: 0, error: sh.error, result: null, at: null }); return; }
      const [{ data: colours, error: cErr }, sizeLinks, products] = await Promise.all([
        supabase.from("colour_shopify_links").select("shopify_product_id, design_colours(colour, products(name))").eq("store", "india"),
        fetchAllRows("variant_shopify_links", (q) => q.select("shopify_variant_id").eq("role", "stock")),
        fetchAllRows("products", (q) => q.select("shopify_product_id").not("shopify_product_id", "is", null)),
      ]);
      if (cErr) throw new Error(cErr.message);
      const colourLinks = (colours || []).map((c) => ({
        shopify_product_id: c.shopify_product_id, colour: c.design_colours?.colour || "", design: c.design_colours?.products?.name || "",
      }));
      setState({ busy: false, read: sh.products.length, error: "", at: new Date(),
        result: reviewShopify({ shopify: sh.products, colourLinks, sizeLinks: sizeLinks || [], products: products || [] }) });
    } catch (e) {
      setState({ busy: false, read: 0, error: e.message || String(e), result: null, at: null });
    }
  };
  const r = state.result;
  const total = r ? r.new.length + r.missing.length + r.sizes.length : 0;
  const table = (heads, rows, min = "700px") => (
    <div className="sr-scroller" style={{ marginTop: 8 }}>
      <table className="sr-table sr-rtable" style={{ "--sr-table-min": min }}>
        <thead><tr>{heads.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows}</tbody>
      </table>
    </div>
  );
  return (
    <div className="sr-card" style={{ marginBottom: 16 }}>
      <div className="sr-card-head">
        <h2>Shopify review list</h2>
        {r && <Badge tone={total ? "low" : "ok"}>{total ? `${formatUnits(total)} to review` : "All linked"}</Badge>}
      </div>
      <p className="sr-card-sub">
        Reads every product on the website and compares it with the catalogue: new Shopify products nothing points at,
        design colours whose Shopify product is gone, and Shopify sizes no design size counts. It only reads; fix items in the design.
      </p>
      <button type="button" className="sr-btn" disabled={state.busy} onClick={run}>
        {state.busy ? `Reading Shopify… ${formatUnits(state.read)} products` : r ? "Read Shopify again" : "Read Shopify"}
      </button>
      {state.error && <p className="sr-card-sub" style={{ color: "var(--sr-crit, #b42318)" }}>{state.error}</p>}
      {r && (
        <>
          <p className="sr-card-sub">{formatUnits(state.read)} Shopify products read at {state.at.toLocaleTimeString()}.</p>
          <h3 className="sr-label" style={{ marginTop: 12 }}>New on Shopify ({formatUnits(r.new.length)})</h3>
          {r.new.length ? table(["Shopify product", "Status", "Sizes"], r.new.slice(0, 200).map((p) => (
            <tr key={p.id}><td className="is-primary">{p.title}</td><td data-label="Status">{p.status.toLowerCase()}</td><td data-label="Sizes">{p.sizes}</td></tr>
          ))) : <p className="sr-empty">None.</p>}
          <h3 className="sr-label" style={{ marginTop: 12 }}>Design colours whose Shopify product is gone ({formatUnits(r.missing.length)})</h3>
          {r.missing.length ? table(["Design", "Colour", "Problem"], r.missing.map((m) => (
            <tr key={m.id}><td className="is-primary">{m.design}</td><td data-label="Colour">{m.colour}</td><td data-label="Problem">{m.why}</td></tr>
          ))) : <p className="sr-empty">None.</p>}
          <h3 className="sr-label" style={{ marginTop: 12 }}>Shopify sizes no design size counts ({formatUnits(r.sizes.length)})</h3>
          {r.sizes.length ? table(["Design", "Colour", "Shopify sizes not linked"], r.sizes.map((m) => (
            <tr key={m.id}><td className="is-primary">{m.design}</td><td data-label="Colour">{m.colour}</td><td data-label="Sizes" style={{ whiteSpace: "normal" }}>{m.sizes.join(", ")}</td></tr>
          ))) : <p className="sr-empty">None.</p>}
        </>
      )}
    </div>
  );
}

export default function IntegrityScreen({ view, canWrite, canEditProducts, openEditor, openAction, openProduct, onShopifyRetried, user }) {
  const recount = canWrite ? (productId, size) => openAction("adjust", { locationId: "", lines: [{ productId, size }] }) : null;
  const { findings } = view;
  const withItems = SECTIONS.filter((s) => findings[s.key].length);
  const unsent = view.ledger?.installed ? view.ledger.shopifyUnsent.length : 0;

  return (
    <OpenDesign.Provider value={{ open: openProduct, rowsById: view.rowsById }}>
      <Topline title="Integrity"
        sub={view.integrityTotal || unsent
          ? `${formatUnits(view.integrityTotal)} findings in the product data${unsent ? ` · ${formatUnits(unsent)} Shopify changes not sent` : ""}`
          : "No problems found in the product data"} />
      <div className="sr-body">
        <ShopifySyncIssues view={view} canWrite={canWrite} onShopifyRetried={onShopifyRetried} />
        {CATALOGUE_ROLES.includes(user?.role) && <ShopifyReview />}
        {view.ledger?.installed && <ShopifyUnsent view={view} canWrite={canWrite} onShopifyRetried={onShopifyRetried} />}
        <div className="sr-grid k3">
          {SECTIONS.filter((s) => s.tone !== "info").map((s) => (
            <div className="sr-card" key={s.key}>
              <div className="sr-card-head"><span className="sr-label">{s.tag}</span><Badge tone={findings[s.key].length ? s.tone : "ok"}>{findings[s.key].length ? "Review" : "Clear"}</Badge></div>
              <span className="sr-kpi-v">{formatUnits(findings[s.key].length)}</span>
              <span className="sr-kpi-note">{s.title}</span>
            </div>
          ))}
        </div>

        {withItems.map((s) => (
          <div className="sr-card" key={s.key}>
            <div className="sr-card-head"><h2>{s.title}</h2><Badge tone={s.tone}>{s.tag}</Badge></div>
            <p className="sr-card-sub">{s.why} {s.key === "invalidVariants"
              ? (canWrite ? "Recount the size to replace the number with what is really there." : "Recount the size to correct it.")
              : canEditProducts ? "Click a row to open the product's Edit form." : "Correct these in the product's Edit form."}</p>
            <div className="sr-scroller">
              <table className={`sr-table sr-rtable${canEditProducts ? " is-editable" : ""}`}>
                <thead><tr>{HEADS[s.key].map((h, i) => <th key={i} className={h === "Stored count" && s.key === "invalidVariants" ? "n" : undefined}>{h}</th>)}</tr></thead>
                <tbody
                  onClick={(e) => {
                    const tr = e.target.closest("tr[data-product]");
                    if (canEditProducts && tr) openEditor(tr.getAttribute("data-product"));
                  }}>
                  <Rows sectionKey={s.key} items={findings[s.key]} onRecount={recount} rowsById={view.rowsById} />
                </tbody>
              </table>
            </div>
          </div>
        ))}

        {!withItems.length && (
          <div className="sr-card"><p className="sr-empty">Every check passes: Shopify IDs are unique and valid, every LXRTS size has one sensible count, and every LXRTS design has sizes.</p></div>
        )}
      </div>
    </OpenDesign.Provider>
  );
}
