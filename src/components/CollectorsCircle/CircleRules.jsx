import React from "react";
import TierBadge from "../TierBadge";
import { BENEFITS, dmy } from "../../utils/loyalty";
import { inr } from "./circleUi";

// ============================================================
// Collectors Circle rules, calculations and benefits, written for any staff
// member. Every number comes from the live settings, so this page always
// matches what the system actually does.
// ============================================================

const TIER_CODES = ["insider", "patron", "collector"];

export default function CircleRules({ cfg, tiers }) {
  const ppr = cfg.points_per_rupee || 10;
  const rate = cfg.earn_rate;
  const cap = cfg.redeem_cap_pct;
  const ex = (points, outfit) => {
    const worth = points / ppr;
    const capR = (outfit * cap) / 100;
    const use = Math.min(worth, capR);
    return { worth, capR, use, usePts: Math.round(use * ppr), pay: outfit - use };
  };
  const examples = [[2500, 12000], [50000, 7500], [5000, 7500]];
  const earnEx = 10000;

  return (
    <div className="cc-rules">
      <section>
        <h3>1. Membership tiers</h3>
        <p>The tier is set by <b>eligible MRP spend over the last 12 months</b> (rolling), pooled across the GK Delhi, Ambawatta and Ludhiana stores and the website, and across all of the client's accounts with the same phone number. It is worked out again every time it is shown, so it moves up as soon as an order is fully paid, and down when old purchases leave the 12-month window or are returned.</p>
        <div className="cc-table-wrap">
          <table className="cc-table">
            <thead><tr><th>Tier</th><th className="r">Eligible spend (12 months)</th></tr></thead>
            <tbody>
              {tiers.map((t, i) => {
                const next = tiers[i + 1];
                return (
                  <tr key={t.code}>
                    <td><TierBadge tier={{ tierCode: t.code, tierName: t.name }} /></td>
                    <td className="r">{next ? `${inr(t.min_spend)} – ${inr(next.min_spend - 1)}` : `${inr(t.min_spend)} and above`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <ul>
          <li><b>Counts:</b> fully paid retail purchases (store, website, exhibition) tied to the client's verified profile, at the MRP of the merchandise, extras and add-ons included.</li>
          <li><b>Left out:</b> B2B / wholesale, internal stock, Comms / complimentary and alteration orders; orders not fully paid; cancelled, returned and refunded orders (a part return removes the returned pieces); staff accounts.</li>
        </ul>
      </section>

      <section>
        <h3>2. Privileges by tier</h3>
        <div className="cc-table-wrap">
          <table className="cc-table">
            <thead>
              <tr><th>Benefit</th>{TIER_CODES.map((c) => <th key={c} className="c">{tiers.find((t) => t.code === c)?.name.replace(/^The\s+/, "") || c}</th>)}</tr>
            </thead>
            <tbody>
              {BENEFITS.map((b) => (
                <tr key={b.name}>
                  <td>{b.name}</td>
                  {TIER_CODES.map((c) => <td key={c} className="c">{b.tiers.includes(c) ? <span className="cc-yes">✓</span> : <span className="cc-muted">—</span>}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="cc-muted">Appointment-based services depend on store capacity, selected-city availability and confirmation. Published benefits: sheetalbatra.com/pages/loyalty-program</p>
      </section>

      <section>
        <h3>3. Earning SB Reward Points</h3>
        <ul>
          <li><b>Rate:</b> {rate} points for every ₹1 of eligible MRP, rounded down. Example: an outfit with MRP {inr(earnEx)} earns {Math.floor(earnEx * rate).toLocaleString("en-IN")} points, worth {inr(Math.floor(earnEx * rate) / ppr)}.</li>
          <li><b>Value:</b> {(100).toLocaleString("en-IN")} points = {inr(100 / ppr)}, so redeemable ₹ = points ÷ {ppr}.</li>
          <li><b>Which orders:</b> the same eligible orders as the tier, placed on or after <b>{dmy(cfg.points_start_date)}</b>. Older orders still count toward the tier but earn no points.</li>
          <li><b>Membership tiers and points are separate benefits.</b> Points do not depend on the tier.</li>
        </ul>
      </section>

      <section>
        <h3>4. When points can be used</h3>
        <ol>
          <li><b>Pending</b> at billing. They stay pending until the order is fully paid and delivered.</li>
          <li>After delivery they stay pending through the <b>return window</b> ({cfg.return_window_days} days; {cfg.gifting_return_window_days} days for gifting orders) and at least <b>{cfg.hold_days} days after delivery</b>, whichever ends later.</li>
          <li>Then they become <b>available</b>, and can be redeemed on a <b>later</b> eligible purchase, never on the purchase that earned them.</li>
          <li>Available points <b>expire {cfg.expiry_months} months</b> after they became available.</li>
          <li>A return or refund <b>reverses</b> the points of the returned pieces. Points already redeemed on a refunded purchase are reconciled under the refunds policy.</li>
        </ol>
      </section>

      <section>
        <h3>5. Redeeming points</h3>
        <ul>
          <li><b>Cap:</b> points can pay for at most <b>{cap}% of the eligible outfit MRP</b>; the rest must be paid by an accepted payment method.</li>
          <li><b>Formula:</b> maximum usable (₹) = the lower of (available points ÷ {ppr}) and ({cap}% × eligible outfit MRP). Points deducted = redemption (₹) × {ppr}.</li>
          <li>The cap is in rupees of redemption value, not a number of points.</li>
          <li>At redemption the staff member verifies the client's identity and mobile, checks the available balance and captures the client's <b>signature</b> (mandatory). The points are deducted at once; no negative balances, no duplicate redemption.</li>
          <li>Points are not cash: they cannot be withdrawn, transferred, exchanged for money or used for gift cards, and no change is given.</li>
        </ul>
        <div className="cc-table-wrap">
          <table className="cc-table">
            <thead><tr><th>Example</th><th className="r">Points worth</th><th className="r">Cap ({cap}%)</th><th className="r">Redeem</th><th className="r">Client pays</th></tr></thead>
            <tbody>
              {examples.map(([p, o]) => {
                const e = ex(p, o);
                return (
                  <tr key={`${p}-${o}`}>
                    <td>{p.toLocaleString("en-IN")} points, outfit MRP {inr(o)}</td>
                    <td className="r">{inr(e.worth)}</td>
                    <td className="r">{inr(e.capR)}</td>
                    <td className="r">{inr(e.use)} <small>({e.usePts.toLocaleString("en-IN")} points)</small></td>
                    <td className="r"><b>{inr(e.pay)}</b></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="cc-muted">Redemption at billing (with the signature step) arrives in the next release. Until then nothing is redeemed in the app.</p>
      </section>

      <section>
        <h3>6. Manual adjustments</h3>
        <ol>
          <li>Any staff member can request to add or deduct points for a client: open the client, choose <b>Request points adjustment</b>, give the points, the reason and supporting evidence. The balance does <b>not</b> change yet.</li>
          <li><b>Step 1, GM:</b> approves, rejects or sends it back.</li>
          <li><b>Step 2, Jahnavi (Admin):</b> approves, rejects or sends it back. Only her approval applies the points.</li>
          <li>A request that was sent back can be edited and resubmitted by the person who filed it. Nobody can approve their own request, and a deduction cannot take the available balance below zero.</li>
          <li>Every request keeps the requester, both approvers, dates, notes and the balance before and after.</li>
        </ol>
      </section>

      <section>
        <h3>7. Who sees what</h3>
        <ul>
          <li>Jahnavi, Bhawna, the GM, the CEO office, COO and retail manager see clients across all stores; a store manager sees the clients of their own store.</li>
          <li>Only the Admin dashboard (Jahnavi) can change the programme settings, and every change is logged.</li>
          <li>Membership is complimentary and needs a verified mobile number and one customer profile per person. Sheetal Batra may update privileges and rules with appropriate notice.</li>
        </ul>
      </section>
    </div>
  );
}
