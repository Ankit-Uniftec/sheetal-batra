import React, { useEffect, useState } from "react";
import formatIndianNumber from "../../utils/formatIndianNumber";
import formatDate from "../../utils/formatDate";
import { loadCustomerInsights } from "../../utils/customerInsights";
import { tierShortName } from "../../utils/clientTier";

/** What we know about the customer (null while loading, or when there is nothing to show). */
export function useCustomerInsights(customerId) {
  const [info, setInfo] = useState(null);
  useEffect(() => {
    let alive = true;
    setInfo(null);
    if (customerId) loadCustomerInsights(customerId).then((r) => { if (alive) setInfo(r); });
    return () => { alive = false; };
  }, [customerId]);
  return info;
}

export const birthdayText = (days) => (days === 0 ? "Birthday today"
  : days > 0 ? `Birthday in ${days} day${days === 1 ? "" : "s"}` : `Birthday was ${-days} day${days === -1 ? "" : "s"} ago`);

/** One quiet line about the customer, above the order. */
export default function CustomerStrip({ info }) {
  if (!info?.name) return null;
  const facts = [
    info.tier && tierShortName(info.tier),
    info.orderCount ? `${info.orderCount} past order${info.orderCount === 1 ? "" : "s"}${info.last?.created_at ? `, last ${formatDate(info.last.created_at)}` : ""}` : "First order",
    info.usualSize && `Usual size ${info.usualSize}`,
    info.storeCredit > 0 && `Store credit ₹${formatIndianNumber(info.storeCredit)}`,
    info.birthday !== null && birthdayText(info.birthday),
  ].filter(Boolean);
  return (
    <div className="of-who" data-testid="customer-strip">
      <b>{info.name}</b>
      {facts.map((f) => <span key={f}>{f}</span>)}
    </div>
  );
}
