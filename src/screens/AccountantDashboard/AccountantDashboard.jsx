import React, { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../../lib/supabaseClient";
import { fetchAllRows } from "../../utils/fetchAllRows";
import { isSaleOrder } from "../../utils/revenue";
import "./AccountantDashboard.css";
import formatIndianNumber from "../../utils/formatIndianNumber";
import formatDate from "../../utils/formatDate";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  PieChart, Pie, Cell,
} from "recharts";
import SearchByDropdown from "../../components/SearchByDropdown";
import { totalNetSbRevenue } from "../../utils/exhibitionService";
import useTabParam from "../../hooks/useTabParam";
import Paginator from "../../components/Paginator";
import { getOrderChannelLabel, getOrderProgressStatusStage } from "../../utils/barcodeService";
import { usePeriodFilter } from "../../components/PeriodFilter";
import DashboardHeader from "../../components/DashboardHeader";
import { STORES } from "../../utils/stores";

// Accountant Dashboard — for the "ACCOUNTANT — DISPATCH & LOGISTICS" role.
// Sidebar with 4 tabs (Overview + the 3 spec items).

const ITEMS_PER_PAGE = 15;

const CHANNEL_COLORS = {
  "Comms": "#1565c0",
  "Stock": "#546e7a",
  "Store": "#2e7d32",
  ...Object.fromEntries(STORES.map((st) => [st.label, st.chartColor])),
  "B2B": "#7b1fa2",
  "Private": "#c62828",
  "Exhibition": "#2e7d32",
  "Other": "#999",
};

// Order-flow stages (left → right). Used by the funnel + status cards.
const STATUS_FLOW = [
  { key: "order_received", label: "Order Received", color: "#9e9e9e" },
  { key: "in_production",  label: "In Production",  color: "#3f51b5" },
  { key: "completed", label: "Completed", color: "#2e7d32" },
  { key: "dispatched", label: "Dispatched", color: "#1565c0" },
  { key: "delivered",  label: "Delivered",  color: "#0d47a1" },
  { key: "cancelled",  label: "Cancelled",  color: "#c62828" },
  { key: "exchange_return", label: "Exchange / Return", color: "#ef6c00" },
  { key: "refund_requested", label: "Refund Requested", color: "#7b1fa2" },
  { key: "revoked",    label: "Revoked",    color: "#6d4c41" },
];

const ChartTooltip = ({ active, payload, label, prefix = "₹" }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="acct-chart-tooltip">
      <p className="acct-chart-tooltip-label">{label}</p>
      {payload.map((entry, i) => (
        <p key={i} style={{ color: entry.color }}>
          {entry.name}: {prefix}{formatIndianNumber(Math.round(entry.value))}
        </p>
      ))}
    </div>
  );
};

// Map an order to a channel label.
// Channel = the shared prefix-based classifier (LXRTS is a TYPE, not a
// channel — such orders report under the channel they were placed in).
const getOrderChannel = (order) => getOrderChannelLabel(order);

// Map an order to a status bucket — uses explicit timestamps when set,
// falls back to status string. Returns one of STATUS_FLOW keys.
// The SHARED order-status ladder (barcodeService.getOrderProgressStatusStage):
//   order_received -> in_production -> completed -> dispatched -> delivered
// plus the commercial exceptions (refund / exchange / revoked / cancelled).
//
// The local version this replaces keyed off orders.in_production_at and
// orders.ready_for_dispatch_at — dead columns no RPC writes — so no order ever
// reached "In Production" and everything mid-production reported as
// "Order Received".
const getOrderStatus = (order) => getOrderProgressStatusStage(order);

// Classify a returns/refunds issue order → { type, color, reason }.
// Same precedence as returnsRefunds bucketing.
const getIssueInfo = (o) => {
  if (o.refund_reason || o.refund_status || o.status === "refund_requested")
    return { type: "Refund", color: "#7b1fa2", reason: o.refund_reason || "—" };
  if (o.return_reason) return { type: "Return", color: "#ef6c00", reason: o.return_reason };
  if (o.exchange_reason) return { type: "Exchange", color: "#1565c0", reason: o.exchange_reason };
  if (o.status?.toLowerCase() === "cancelled")
    return { type: "Cancelled", color: "#c62828", reason: o.cancellation_reason || "—" };
  // cancellation_reason, NOT revoke_reason: that column has never existed, so
  // every revoke rendered "—". cancelOrder() writes the reason to
  // cancellation_reason for a revoke exactly as it does for a cancel.
  if (o.revoked_at || o.status?.toLowerCase() === "revoked")
    return { type: "Revoked", color: "#6d4c41", reason: o.cancellation_reason || "—" };
  return { type: "—", color: "#999", reason: "—" };
};

export default function AccountantDashboard() {
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [orders, setOrders] = useState([]);
  const [currentUserName, setCurrentUserName] = useState("");

  // Tab lives in the URL (?tab=...) — Back returns to the tab the user was on.
  const [activeTab, setActiveTab] = useTabParam("overview");
  const [showSidebar, setShowSidebar] = useState(false);

  // Filter state — shared PeriodFilter drives all tabs.
  const { control: periodControl, inPeriod, range: periodRangeValue } = usePeriodFilter("month", { variant: "pills" });

  // Order Status tab — drill-down + table
  const [statusFilter, setStatusFilter] = useState("all");
  const [orderSearch, setOrderSearch] = useState("");
  const [orderSearchField, setOrderSearchField] = useState("order_no");
  const [ordersPage, setOrdersPage] = useState(1);

  // Returns & Refunds tab — issue list search/filter + pagination
  const [issuePage, setIssuePage] = useState(1);
  const [issueSearch, setIssueSearch] = useState("");
  const [issueTypeFilter, setIssueTypeFilter] = useState("all");

  // ─── Auth + fetch ─────────────────────────────────────────────
  useEffect(() => {
    const checkAuthAndFetch = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { navigate("/login", { replace: true }); return; }

      const { data: userRecord } = await supabase
        .from("salesperson")
        .select("role, saleperson")
        .eq("email", session.user.email?.toLowerCase())
        .single();

      if (!userRecord || userRecord.role !== "accountant") {
        await supabase.auth.signOut();
        navigate("/login", { replace: true });
        return;
      }
      setCurrentUserName(userRecord.saleperson || "");

      const { data, error } = await fetchAllRows("orders", (q) =>
        q.select("*").order("created_at", { ascending: false })
      );
      if (!error) setOrders((data || []).filter(o => !o.is_comms));
      setLoading(false);
    };
    checkAuthAndFetch();
  }, [navigate]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    navigate("/login");
  };

  const periodOrders = useMemo(
    () => orders.filter((o) => inPeriod(o.created_at)),
    [orders, inPeriod]
  );

  // ─── Channel stats ───────────────────────────────────────────
  const channelStats = useMemo(() => {
    const map = {};
    // Sales only: the per-channel order counts (and the Total Orders KPI they
    // feed) were counting 0-value stock movements and alterations as orders.
    periodOrders.filter(isSaleOrder).forEach(o => {
      const ch = getOrderChannel(o);
      if (!map[ch]) map[ch] = { name: ch, orders: 0, revenue: 0 };
      map[ch].orders += 1;
      map[ch].revenue += Number(o.net_total ?? o.grand_total_after_discount ?? o.grand_total ?? 0);
    });
    const list = Object.values(map).sort((a, b) => b.revenue - a.revenue);
    const totalRevenue = list.reduce((s, c) => s + c.revenue, 0);
    const totalOrders = list.reduce((s, c) => s + c.orders, 0);
    // Net SB Revenue: exhibition orders net of commission, others at gross.
    const netSb = totalNetSbRevenue(periodOrders.filter(isSaleOrder));
    return { list, totalRevenue, totalOrders, netSb };
  }, [periodOrders]);

  // ─── Status stats ────────────────────────────────────────────
  const statusStats = useMemo(() => {
    const counts = {};
    STATUS_FLOW.forEach(s => { counts[s.key] = 0; });
    periodOrders.forEach(o => {
      const k = getOrderStatus(o);
      if (counts[k] !== undefined) counts[k] += 1;
    });
    return STATUS_FLOW.map(s => ({ ...s, count: counts[s.key] }));
  }, [periodOrders]);

  // ─── Status drill-down table ─────────────────────────────────
  const filteredOrdersForTable = useMemo(() => {
    let list = periodOrders;
    if (statusFilter !== "all") {
      list = list.filter(o => getOrderStatus(o) === statusFilter);
    }
    if (orderSearch.trim()) {
      const q = orderSearch.trim().toLowerCase();
      list = list.filter(o => {
        switch (orderSearchField) {
          case "client_name":
            return (o.delivery_name || "").toLowerCase().includes(q);
          case "phone":
            return (o.delivery_phone || "").includes(q);
          case "salesperson":
            return (o.salesperson || "").toLowerCase().includes(q);
          case "order_no":
          default:
            return (o.order_no || "").toLowerCase().includes(q);
        }
      });
    }
    return list;
  }, [periodOrders, statusFilter, orderSearch, orderSearchField]);

  const ordersTotalPages = Math.max(1, Math.ceil(filteredOrdersForTable.length / ITEMS_PER_PAGE));
  const currentOrdersPage = useMemo(
    () => filteredOrdersForTable.slice((ordersPage - 1) * ITEMS_PER_PAGE, ordersPage * ITEMS_PER_PAGE),
    [filteredOrdersForTable, ordersPage]
  );
  useEffect(() => { setOrdersPage(1); }, [statusFilter, orderSearch, orderSearchField, periodRangeValue]);

  // ─── Returns + refunds ───────────────────────────────────────
  const returnsRefunds = useMemo(() => {
    const cancelled = periodOrders.filter(o => o.status?.toLowerCase() === "cancelled");
    const refunded  = periodOrders.filter(o => o.refund_reason || o.refund_status || o.status === "refund_requested");
    const returned  = periodOrders.filter(o => o.return_reason);
    const exchanged = periodOrders.filter(o => o.exchange_reason);
    const revoked   = periodOrders.filter(o => o.revoked_at);

    const sum = (list) => list.reduce((s, o) => s + Number(o.net_total ?? o.grand_total_after_discount ?? o.grand_total ?? 0), 0);

    const allIssues = [...cancelled, ...refunded, ...returned, ...exchanged, ...revoked];
    const seenIds = new Set();
    const dedupedIssues = allIssues.filter(o => {
      if (seenIds.has(o.id)) return false;
      seenIds.add(o.id);
      return true;
    }).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

    const byChannel = {};
    dedupedIssues.forEach(o => {
      const ch = getOrderChannel(o);
      if (!byChannel[ch]) byChannel[ch] = { name: ch, count: 0, value: 0 };
      byChannel[ch].count += 1;
      byChannel[ch].value += Number(o.net_total ?? o.grand_total_after_discount ?? o.grand_total ?? 0);
    });
    const channelBreakdown = Object.values(byChannel).sort((a, b) => b.count - a.count);

    return {
      cancelled: { count: cancelled.length, value: sum(cancelled) },
      refunded:  { count: refunded.length,  value: sum(refunded)  },
      returned:  { count: returned.length,  value: sum(returned)  },
      exchanged: { count: exchanged.length, value: sum(exchanged) },
      revoked:   { count: revoked.length,   value: sum(revoked)   },
      channelBreakdown,
      issues: dedupedIssues,
    };
  }, [periodOrders]);

  // Distinct issue types present in the data (for the dropdown).
  const issueTypeOptions = useMemo(
    () => [...new Set(returnsRefunds.issues.map((o) => getIssueInfo(o).type))],
    [returnsRefunds.issues]
  );

  const filteredIssues = useMemo(() => {
    let list = returnsRefunds.issues;
    if (issueTypeFilter !== "all") {
      list = list.filter(o => getIssueInfo(o).type === issueTypeFilter);
    }
    if (issueSearch.trim()) {
      const q = issueSearch.trim().toLowerCase();
      list = list.filter(o =>
        (o.order_no || "").toLowerCase().includes(q) ||
        (o.delivery_name || "").toLowerCase().includes(q)
      );
    }
    return list;
  }, [returnsRefunds.issues, issueSearch, issueTypeFilter]);

  const issuesTotalPages = Math.max(1, Math.ceil(filteredIssues.length / ITEMS_PER_PAGE));
  const currentIssuesPage = useMemo(
    () => filteredIssues.slice((issuePage - 1) * ITEMS_PER_PAGE, issuePage * ITEMS_PER_PAGE),
    [filteredIssues, issuePage]
  );
  useEffect(() => { setIssuePage(1); }, [periodRangeValue, issueSearch, issueTypeFilter]);

  if (loading) {
    return (
      <div className="acct-page">
        <div className="acct-loading">
          <div className="acct-spinner" />
          <p>Loading Accountant Dashboard…</p>
        </div>
      </div>
    );
  }

  // ─── Reusable: Timeline filter bar (shared PeriodFilter) ───
  const TimelineBar = periodControl;

  return (
    <div className="acct-page">
      {/* HEADER */}
      <DashboardHeader
          title="Accountant — Dispatch & Logistics"
          onHome={() => setActiveTab("overview")}
          onMenuToggle={() => setShowSidebar(!showSidebar)}
          userName={currentUserName}
          onLogout={handleLogout}
      />

      <div className="acct-layout">
        {/* SIDEBAR */}
        <aside className={`acct-sidebar ${showSidebar ? "open" : ""}`}>
          <nav className="acct-nav">
            <span className="acct-nav-section">Dashboard</span>
            {[
              { key: "overview", label: "Overview" },
              { key: "channels", label: "Orders by Channel" },
              { key: "status",   label: "Order Status" },
              { key: "returns",  label: "Returns & Refunds" },
            ].map(t => (
              <button
                key={t.key}
                className={`acct-nav-item ${activeTab === t.key ? "active" : ""}`}
                onClick={() => { setActiveTab(t.key); setShowSidebar(false); }}
              >{t.label}</button>
            ))}
          </nav>
        </aside>

        {/* MAIN */}
        <main className="acct-content">
          {TimelineBar}

          {/* ═══════════ OVERVIEW ═══════════ */}
          {activeTab === "overview" && (
            <div>
              <h2 className="acct-section-title">Overview</h2>
              <div className="acct-stats-grid">
                <div className="acct-stat-card">
                  <span className="acct-stat-label">Total Orders</span>
                  <span className="acct-stat-value">{channelStats.totalOrders}</span>
                </div>
                <div className="acct-stat-card">
                  <span className="acct-stat-label">Total Revenue</span>
                  <span className="acct-stat-value">{"₹"}{formatIndianNumber(Math.round(channelStats.totalRevenue))}</span>
                </div>
                <div className="acct-stat-card">
                  <span className="acct-stat-label">Net SB Revenue</span>
                  <span className="acct-stat-value">{"₹"}{formatIndianNumber(Math.round(channelStats.netSb))}</span>
                </div>
                <div className="acct-stat-card">
                  <span className="acct-stat-label">Channels Active</span>
                  <span className="acct-stat-value">{channelStats.list.length}</span>
                </div>
                <div className="acct-stat-card acct-stat-cancelled">
                  <span className="acct-stat-label">Cancellations</span>
                  <span className="acct-stat-value">{returnsRefunds.cancelled.count}</span>
                </div>
                <div className="acct-stat-card acct-stat-refund">
                  <span className="acct-stat-label">Refunds</span>
                  <span className="acct-stat-value">{returnsRefunds.refunded.count}</span>
                </div>
              </div>

              <div className="acct-row">
                {channelStats.list.length > 0 && (
                  <div className="acct-card acct-card-flex-1">
                    <h3 className="acct-card-title">Revenue by Channel</h3>
                    <ResponsiveContainer width="100%" height={260}>
                      <PieChart>
                        <Pie
                          data={channelStats.list}
                          cx="50%" cy="50%"
                          innerRadius={50} outerRadius={90}
                          dataKey="revenue"
                          label={({ name, percent }) => `${name}: ${(percent * 100).toFixed(0)}%`}
                        >
                          {channelStats.list.map((c, i) => (
                            <Cell key={i} fill={CHANNEL_COLORS[c.name] || "#999"} />
                          ))}
                        </Pie>
                        <Tooltip content={<ChartTooltip />} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                )}

                <div className="acct-card acct-card-flex-1">
                  <h3 className="acct-card-title">Status Distribution</h3>
                  <ResponsiveContainer width="100%" height={260}>
                    <BarChart data={statusStats} layout="vertical" margin={{ top: 4, right: 20, left: 4, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#eee" horizontal={false} />
                      <XAxis type="number" tick={{ fontSize: 11 }} axisLine={false} />
                      <YAxis type="category" dataKey="label" tick={{ fontSize: 11 }} width={130} axisLine={false} tickLine={false} />
                      <Tooltip />
                      <Bar dataKey="count" name="Orders" radius={[0, 4, 4, 0]} barSize={14}>
                        {statusStats.map((s, i) => <Cell key={i} fill={s.color} />)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <p className="acct-help">Use the sidebar tabs for the detailed view of each section.</p>
            </div>
          )}

          {/* ═══════════ ORDERS BY CHANNEL ═══════════ */}
          {activeTab === "channels" && (
            <div>
              <h2 className="acct-section-title">Orders by Channel</h2>
              <div className="acct-stats-grid">
                <div className="acct-stat-card">
                  <span className="acct-stat-label">Total Orders</span>
                  <span className="acct-stat-value">{channelStats.totalOrders}</span>
                </div>
                <div className="acct-stat-card">
                  <span className="acct-stat-label">Total Revenue</span>
                  <span className="acct-stat-value">{"₹"}{formatIndianNumber(Math.round(channelStats.totalRevenue))}</span>
                </div>
                <div className="acct-stat-card">
                  <span className="acct-stat-label">Channels Active</span>
                  <span className="acct-stat-value">{channelStats.list.length}</span>
                </div>
              </div>

              <div className="acct-row">
                {channelStats.list.length > 0 && (
                  <div className="acct-card acct-card-flex-1">
                    <h3 className="acct-card-title">Revenue Share</h3>
                    <ResponsiveContainer width="100%" height={300}>
                      <PieChart>
                        <Pie
                          data={channelStats.list}
                          cx="50%" cy="50%"
                          innerRadius={55} outerRadius={100}
                          dataKey="revenue"
                          label={({ name, percent }) => `${name}: ${(percent * 100).toFixed(0)}%`}
                        >
                          {channelStats.list.map((c, i) => (
                            <Cell key={i} fill={CHANNEL_COLORS[c.name] || "#999"} />
                          ))}
                        </Pie>
                        <Tooltip content={<ChartTooltip />} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                )}

                <div className="acct-card acct-card-flex-1">
                  <h3 className="acct-card-title">Order Count</h3>
                  <ResponsiveContainer width="100%" height={300}>
                    <BarChart data={channelStats.list} margin={{ top: 4, right: 20, left: 4, bottom: 30 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} angle={-20} textAnchor="end" />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="orders" name="Orders" radius={[4, 4, 0, 0]} barSize={32}>
                        {channelStats.list.map((c, i) => <Cell key={i} fill={CHANNEL_COLORS[c.name] || "#999"} />)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="acct-card">
                <h3 className="acct-card-title">Channel Breakdown</h3>
                <div className="acct-table-wrapper">
                  <table className="acct-table">
                    <thead>
                      <tr>
                        <th>Channel</th>
                        <th className="amount">Orders</th>
                        <th className="amount">Revenue</th>
                        <th className="amount">% of Total</th>
                        <th className="amount">Avg Order Value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {channelStats.list.length === 0 ? (
                        <tr><td colSpan="5" className="acct-no-data">No orders in this period</td></tr>
                      ) : channelStats.list.map(c => (
                        <tr key={c.name}>
                          <td>
                            <span className="acct-channel-dot" style={{ background: CHANNEL_COLORS[c.name] || "#999" }} />
                            {c.name}
                          </td>
                          <td className="amount">{c.orders}</td>
                          <td className="amount">{"₹"}{formatIndianNumber(Math.round(c.revenue))}</td>
                          <td className="amount">
                            {channelStats.totalRevenue > 0
                              ? `${((c.revenue / channelStats.totalRevenue) * 100).toFixed(1)}%`
                              : "0%"}
                          </td>
                          <td className="amount">
                            {c.orders > 0
                              ? `₹${formatIndianNumber(Math.round(c.revenue / c.orders))}`
                              : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ═══════════ ORDER STATUS ═══════════ */}
          {activeTab === "status" && (
            <div>
              <h2 className="acct-section-title">Order Status</h2>
              <p className="acct-help" style={{ marginBottom: 16 }}>
                Click any status card to drill down — the table below filters to that status.
              </p>

              <div className="acct-status-grid">
                <button
                  className={`acct-status-card ${statusFilter === "all" ? "active" : ""}`}
                  style={{ "--bar": "#444" }}
                  onClick={() => setStatusFilter("all")}
                >
                  <span className="acct-status-card-label">All</span>
                  <span className="acct-status-card-value">{periodOrders.length}</span>
                </button>
                {statusStats.map(s => (
                  <button
                    key={s.key}
                    className={`acct-status-card ${statusFilter === s.key ? "active" : ""}`}
                    style={{ "--bar": s.color }}
                    onClick={() => setStatusFilter(statusFilter === s.key ? "all" : s.key)}
                  >
                    <span className="acct-status-card-label">{s.label}</span>
                    <span className="acct-status-card-value">{s.count}</span>
                  </button>
                ))}
              </div>

              <div className="acct-card">
                <h3 className="acct-card-title">Status Distribution</h3>
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={statusStats} layout="vertical" margin={{ top: 4, right: 30, left: 4, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#eee" horizontal={false} />
                    <XAxis type="number" tick={{ fontSize: 11 }} axisLine={false} />
                    <YAxis type="category" dataKey="label" tick={{ fontSize: 11 }} width={150} axisLine={false} tickLine={false} />
                    <Tooltip />
                    <Bar dataKey="count" name="Orders" radius={[0, 4, 4, 0]} barSize={18}>
                      {statusStats.map((s, i) => <Cell key={i} fill={s.color} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="acct-card">
                <div className="acct-card-toolbar">
                  <h3 className="acct-card-title">
                    Orders {statusFilter !== "all" && `— ${STATUS_FLOW.find(s => s.key === statusFilter)?.label}`}
                    <span className="acct-count">({filteredOrdersForTable.length})</span>
                  </h3>
                  <SearchByDropdown
                    fields={[
                      { value: "order_no", label: "Order Number" },
                      { value: "client_name", label: "Client Name" },
                      { value: "phone", label: "Phone" },
                      { value: "salesperson", label: "Salesperson" },
                    ]}
                    selectedField={orderSearchField}
                    onFieldChange={setOrderSearchField}
                    query={orderSearch}
                    onQueryChange={setOrderSearch}
                    placeholder="Type to search..."
                  />
                </div>

                <div className="acct-table-wrapper">
                  <table className="acct-table">
                    <thead>
                      <tr>
                        <th>Order #</th>
                        <th>Date</th>
                        <th>Customer</th>
                        <th>Channel</th>
                        <th>Status</th>
                        <th className="amount">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {currentOrdersPage.length === 0 ? (
                        <tr><td colSpan="6" className="acct-no-data">No orders found</td></tr>
                      ) : currentOrdersPage.map(o => {
                        const s = STATUS_FLOW.find(x => x.key === getOrderStatus(o));
                        const ch = getOrderChannel(o);
                        return (
                          <tr key={o.id}>
                            <td><span className="acct-order-id">{o.order_no || "-"}</span></td>
                            <td>{formatDate(o.created_at)}</td>
                            <td>{o.delivery_name || "-"}</td>
                            <td>
                              <span className="acct-channel-dot" style={{ background: CHANNEL_COLORS[ch] || "#999" }} />
                              {ch}
                            </td>
                            <td>
                              <span className="acct-status-pill" style={{ background: (s?.color || "#999") + "22", color: s?.color || "#999" }}>
                                {s?.label || "—"}
                              </span>
                            </td>
                            <td className="amount">{"₹"}{formatIndianNumber(o.net_total ?? o.grand_total_after_discount ?? o.grand_total ?? 0)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <Paginator page={ordersPage} totalPages={ordersTotalPages} onChange={setOrdersPage} />
              </div>
            </div>
          )}

          {/* ═══════════ RETURNS & REFUNDS ═══════════ */}
          {activeTab === "returns" && (
            <div>
              <h2 className="acct-section-title">Returns & Refunds (All Channels)</h2>

              <div className="acct-stats-grid">
                <div className="acct-stat-card acct-stat-cancelled">
                  <span className="acct-stat-label">Cancellations</span>
                  <span className="acct-stat-value">{returnsRefunds.cancelled.count}</span>
                  <span className="acct-stat-sub">{"₹"}{formatIndianNumber(Math.round(returnsRefunds.cancelled.value))}</span>
                </div>
                <div className="acct-stat-card acct-stat-refund">
                  <span className="acct-stat-label">Refunds</span>
                  <span className="acct-stat-value">{returnsRefunds.refunded.count}</span>
                  <span className="acct-stat-sub">{"₹"}{formatIndianNumber(Math.round(returnsRefunds.refunded.value))}</span>
                </div>
                <div className="acct-stat-card acct-stat-return">
                  <span className="acct-stat-label">Returns</span>
                  <span className="acct-stat-value">{returnsRefunds.returned.count}</span>
                  <span className="acct-stat-sub">{"₹"}{formatIndianNumber(Math.round(returnsRefunds.returned.value))}</span>
                </div>
                <div className="acct-stat-card acct-stat-exchange">
                  <span className="acct-stat-label">Exchanges</span>
                  <span className="acct-stat-value">{returnsRefunds.exchanged.count}</span>
                  <span className="acct-stat-sub">{"₹"}{formatIndianNumber(Math.round(returnsRefunds.exchanged.value))}</span>
                </div>
                <div className="acct-stat-card acct-stat-revoked">
                  <span className="acct-stat-label">Revoked</span>
                  <span className="acct-stat-value">{returnsRefunds.revoked.count}</span>
                  <span className="acct-stat-sub">{"₹"}{formatIndianNumber(Math.round(returnsRefunds.revoked.value))}</span>
                </div>
              </div>

              <div className="acct-card">
                <h3 className="acct-card-title">Issues by Channel</h3>
                <div className="acct-table-wrapper">
                  <table className="acct-table">
                    <thead>
                      <tr>
                        <th>Channel</th>
                        <th className="amount">Orders Affected</th>
                        <th className="amount">Value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {returnsRefunds.channelBreakdown.length === 0 ? (
                        <tr><td colSpan="3" className="acct-no-data">No returns/refunds in this period</td></tr>
                      ) : returnsRefunds.channelBreakdown.map(c => (
                        <tr key={c.name}>
                          <td>
                            <span className="acct-channel-dot" style={{ background: CHANNEL_COLORS[c.name] || "#999" }} />
                            {c.name}
                          </td>
                          <td className="amount">{c.count}</td>
                          <td className="amount">{"₹"}{formatIndianNumber(Math.round(c.value))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {returnsRefunds.issues.length > 0 && (
                <div className="acct-card">
                  <div className="acct-card-toolbar">
                    <h3 className="acct-card-title">Issue Orders <span className="acct-count">({filteredIssues.length})</span></h3>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <input
                        type="text"
                        className="acct-search"
                        placeholder="Search order # or customer..."
                        value={issueSearch}
                        onChange={(e) => setIssueSearch(e.target.value)}
                      />
                      <select
                        className="acct-search"
                        style={{ minWidth: 140 }}
                        value={issueTypeFilter}
                        onChange={(e) => setIssueTypeFilter(e.target.value)}
                      >
                        <option value="all">All Types</option>
                        {issueTypeOptions.map(t => <option key={t} value={t}>{t}</option>)}
                      </select>
                    </div>
                  </div>
                  <div className="acct-table-wrapper">
                    <table className="acct-table">
                      <thead>
                        <tr>
                          <th>Order #</th>
                          <th>Date</th>
                          <th>Customer</th>
                          <th>Channel</th>
                          <th>Type</th>
                          <th>Reason</th>
                          <th className="amount">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {currentIssuesPage.length === 0 ? (
                          <tr><td colSpan="7" className="acct-no-data">No issues match your search</td></tr>
                        ) : currentIssuesPage.map(o => {
                          const ch = getOrderChannel(o);
                          const { type, color, reason } = getIssueInfo(o);
                          return (
                            <tr key={o.id}>
                              <td><span className="acct-order-id">{o.order_no || "-"}</span></td>
                              <td>{formatDate(o.created_at)}</td>
                              <td>{o.delivery_name || "-"}</td>
                              <td>{ch}</td>
                              <td>
                                <span className="acct-status-pill" style={{ background: color + "22", color }}>
                                  {type}
                                </span>
                              </td>
                              <td className="acct-cell-trunc" title={reason}>{reason}</td>
                              <td className="amount">{"₹"}{formatIndianNumber(o.net_total ?? o.grand_total_after_discount ?? o.grand_total ?? 0)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <Paginator page={issuePage} totalPages={issuesTotalPages} onChange={setIssuePage} />
                </div>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
