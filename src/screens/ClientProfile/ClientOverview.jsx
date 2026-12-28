import React from "react";
import formatDate from "../../utils/formatDate";
import { birthdayDate, birthdayMessage, birthdayWhen, upcomingBirthday, whatsappLink } from "../../utils/birthdays";
import { pts } from "../../utils/loyalty";
import { inr, Photo } from "../OrderView/OrderBits";
import { Section } from "../OrderForm/OrderFormUi";
import { byYear, creditNow, deliveryState, designsBought, tastes } from "./clientModel";

const n = (count, word) => `${count} ${count === 1 ? word : `${word}s`}`;

/** The first tab: what needs doing for this client, what they like, and how much they buy. */
export default function ClientOverview({ orders, sum, profile, dob, circle, drafts, go, openOrder, onlyMine, client, saName }) {
  const credit = creditNow(profile);
  const late = orders.filter((o) => deliveryState(o) === "late").length;
  const soon = orders.filter((o) => deliveryState(o) === "week").length;
  const refunds = orders.filter((o) => String(o.status || "").toLowerCase() === "refund_requested").length;
  const bday = upcomingBirthday(dob);
  const tier = circle?.data?.tier;
  const toNext = Number(tier?.to_next_tier) || 0;
  const wish = bday === 0 && whatsappLink(client.phone, birthdayMessage(client.name, saName));

  const todo = [
    bday !== null && { key: "b", text: `Birthday ${birthdayWhen(bday)}, ${birthdayDate(dob)}`, hint: bday === 0 ? "Send a wish on WhatsApp" : "Plan a call or a message", href: wish || null, run: wish ? null : () => go("details") },
    late > 0 && { key: "l", tone: "bad", text: `${n(late, "delivery").replace("deliverys", "deliveries")} past the date`, hint: "Call the client and the warehouse", run: () => go("orders", { delivery: "late" }) },
    soon > 0 && { key: "s", text: `${n(soon, "delivery").replace("deliverys", "deliveries")} due in 7 days`, hint: "See the orders", run: () => go("orders", { delivery: "week" }) },
    sum.due > 0 && { key: "d", tone: "due", text: `${inr(sum.due)} to collect`, hint: `On ${n(sum.dueOrders, "order")}`, run: () => go("orders", { pay: "due" }) },
    refunds > 0 && { key: "r", tone: "due", text: `${n(refunds, "refund")} requested`, hint: "See the orders", run: () => go("orders", { status: "Refund Requested" }) },
    credit.usable > 0 && { key: "c", tone: credit.daysLeft !== null && credit.daysLeft <= 60 ? "due" : "", text: `${inr(credit.usable)} store credit to use`, hint: credit.until ? `Valid till ${formatDate(credit.until)}` : "See the history", run: () => go("credit") },
    drafts.length > 0 && { key: "f", text: `${n(drafts.length, "draft order")} not placed`, hint: "Continue or remove them", run: () => go("drafts") },
    tier?.next_tier_name && toNext > 0 && { key: "t", text: `${inr(toNext)} more to reach ${tier.next_tier_name}`, hint: "See tier and points", run: () => go("circle") },
  ].filter(Boolean);

  const like = tastes(orders);
  const names = (list) => list.map((x) => (x.count > 1 ? `${x.name} (${x.count})` : x.name)).join(", ");
  const facts = [
    ["Size", names(like.sizes)], ["Tops", names(like.tops)], ["Bottoms", names(like.bottoms)], ["Colours", names(like.colours)],
    ["Extras", names(like.extras)], ["Buys for", names(like.categories)], ["Delivery", like.delivery[0]?.name],
  ].filter(([, v]) => v);
  const years = byYear(orders);
  const most = Math.max(1, ...years.map((y) => y.value));
  const designs = designsBought(orders);

  return (
    <div className="cp-overview">
      <Section title="To do for this client" hint={todo.length ? "Tap a line to open it" : ""}>
        {!todo.length ? <p className="of-muted">Nothing is waiting. No late deliveries, balance, credit or drafts.</p> : (
          <div className="cp-todo">
            {todo.map((t) => {
              const inside = <><span><b>{t.text}</b><small>{t.hint}</small></span><i aria-hidden="true">›</i></>;
              return t.href
                ? <a key={t.key} className={`is-${t.tone || "plain"}`} href={t.href} target="_blank" rel="noreferrer">{inside}</a>
                : <button key={t.key} type="button" className={`is-${t.tone || "plain"}`} onClick={t.run}>{inside}</button>;
            })}
          </div>
        )}
      </Section>

      <Section title="What they like" hint="From their orders, with how many pieces">
        {!facts.length ? <p className="of-muted">This fills in after the first order.</p>
          : <dl className="cp-likes">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      </Section>

      <Section title={onlyMine ? "Bought from you" : "How much they buy"} hint="Cancelled and returned orders left out">
        {!years.length ? <p className="of-muted">No sales yet.</p> : (
          <>
            <ul className="cp-years">{years.map((y) => <li key={y.year}><span>{y.year}</span><i><b style={{ width: `${(y.value / most) * 100}%` }} /></i><strong>{inr(y.value)}</strong><small>{n(y.count, "order")}</small></li>)}</ul>
            <dl className="cp-likes"><div><dt>Average order</dt><dd>{inr(sum.average)}</dd></div><div><dt>First order</dt><dd>{formatDate(sum.first)}</dd></div></dl>
          </>
        )}
      </Section>

      <Section title="Collectors Circle" action={circle ? <button type="button" className="cp-link" onClick={() => go("circle")}>Points and benefits ›</button> : null}>
        {circle === undefined ? <p className="of-muted">Loading</p> : !tier ? <p className="of-muted">Not available for this client.</p> : (
          <dl className="cp-likes">
            <div><dt>Tier</dt><dd>{tier.tier_name}</dd></div>
            <div><dt>Points to use</dt><dd>{pts(circle.data.wallet?.points_available)}</dd></div>
            <div><dt>Points pending</dt><dd>{pts(circle.data.wallet?.points_pending)}</dd></div>
            <div><dt>Spend in 12 months</dt><dd>{inr(tier.spend_12m)}</dd></div>
          </dl>
        )}
      </Section>

      <div className="is-wide">
        <Section title="Designs they bought" hint={designs.length ? `${n(designs.length, "design")}, latest first. Tap one to open its order` : ""}>
          {!designs.length ? <p className="of-muted">None yet.</p> : (
            <div className="cp-designs">
              {designs.slice(0, 12).map((d) => (
                <button key={d.name} type="button" onClick={() => openOrder(d.order)}>
                  <Photo src={d.image} alt={d.name} /><b>{d.name}</b><small>{[d.count > 1 && `${d.count} pieces`, formatDate(d.order.created_at)].filter(Boolean).join(", ")}</small>
                </button>
              ))}
            </div>
          )}
        </Section>
      </div>
    </div>
  );
}
