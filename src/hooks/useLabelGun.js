import { useBarcodeScanner } from "./useBarcodeScanner";

/**
 * A scanner gun types like a keyboard: its first two letters land in the
 * field being edited before it is recognised as a scan. Take them out again.
 */
function removeScanLead(code) {
  const el = document.activeElement;
  if (!el || !/^(INPUT|TEXTAREA)$/.test(el.tagName) || el.type === "number" || el.type === "date") return;
  const lead = String(code).slice(0, 2);
  const at = el.selectionStart ?? el.value.length;
  if (!lead || el.value.slice(at - 2, at).toUpperCase() !== lead.toUpperCase()) return;
  const proto = el.tagName === "INPUT" ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(el, el.value.slice(0, at - 2) + el.value.slice(at));
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Listen for a label read by a scanner gun on an order form (store and B2B). */
export default function useLabelGun({ onScan, enabled }) {
  useBarcodeScanner({ onScan: (code) => { removeScanLead(code); onScan(code); }, enabled });
}
