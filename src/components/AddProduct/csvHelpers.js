// CSV helpers for the AddProduct feature.
//
// All in one module so AddProduct.jsx stays focused on UI/state. Pure
// functions only — no React, no Supabase calls. The component owns the
// fetch + insert orchestration.

import { STORE_CATEGORIES, DEFAULT_STORE_CATEGORY } from "../../utils/storeCategory";

// ─── Column schema (also used for template + export + import) ──────
// Order matters — this is the column order in the generated CSV.
//
// CSV import handles **Normal products only**. LXRTS products live in two
// tables (products + product_variants) with Shopify GIDs and need the
// manual form for now.
export const CSV_COLUMNS = [
  "sku_id",          // optional — auto-generated if blank
  "name",            // required
  "image_url",
  "base_price",      // required (number)
  "top_options",     // pipe-separated, e.g. "Kurta|Chauga"
  "bottom_options",  // pipe-separated
  "default_top",
  "default_bottom",
  "default_color",
  "store_category",  // "All Stores" (default), "Delhi" (GK Delhi Store), "Ambawatta", "Ludhiana", or "Factory One"
  "has_dupatta",     // "yes"/"no" (blank = no) — generates a separate dupatta barcode
  "default_dupatta_color", // pre-fills the order form's Dupatta Color; blank falls back to default_color
  "is_custom_piece", // "yes"/"no" (blank = no) — bespoke / non-standard SKU
  "available_size",  // pipe-separated, e.g. "XS|S|M|L"
  "inventory",       // number or "MTO" (unlimited stock — saves as 9999)
];

// Single demo row so the user knows the shape.
export const TEMPLATE_DEMO_ROWS = [
  {
    sku_id: "",
    name: "Hafsa - Burnt Orange Chauga with Salwar (DEMO - DELETE BEFORE IMPORT)",
    image_url: "https://cdn.shopify.com/s/files/1/0398/9382/7751/files/example.jpg",
    base_price: "45500",
    top_options: "Chauga|Anarkali|Kurta",
    bottom_options: "Salwar|Lehenga|Sharara",
    default_top: "Chauga",
    default_bottom: "Salwar",
    default_color: "Burnt Orange",
    store_category: "All Stores",
    has_dupatta: "no",
    default_dupatta_color: "",
    is_custom_piece: "no",
    available_size: "XS|S|M|L|XL|XXL",
    inventory: "MTO",
  },
];

// Parse a CSV boolean-ish cell. Accepts yes/no, true/false, 1/0, y/n.
// Blank/unknown -> false (safe default: never fabricate a dupatta).
const parseBoolCell = (s) => {
  const v = (s || "").trim().toLowerCase();
  return v === "yes" || v === "true" || v === "1" || v === "y";
};

// ─── CSV escape / unescape ────────────────────────────────────────
const escapeCell = (v) => {
  if (v === null || v === undefined) return "";
  const s = String(v);
  // Quote if contains comma, quote, newline; double-up internal quotes
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
};

// Parse a CSV string into an array of rows (each row is an array of strings).
// Handles quoted fields, embedded commas, embedded newlines, "" → " escape.
const parseCsvRaw = (text) => {
  const rows = [];
  let cur = [];
  let field = "";
  let inQuotes = false;
  let i = 0;
  // Strip BOM if present
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  while (i < text.length) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQuotes = false; i += 1; continue;
      }
      field += ch; i += 1; continue;
    }
    if (ch === '"') { inQuotes = true; i += 1; continue; }
    if (ch === ",") { cur.push(field); field = ""; i += 1; continue; }
    if (ch === "\r") { i += 1; continue; } // CRLF — skip CR, handle on \n
    if (ch === "\n") { cur.push(field); rows.push(cur); cur = []; field = ""; i += 1; continue; }
    field += ch; i += 1;
  }
  // Trailing field/row
  if (field !== "" || cur.length > 0) { cur.push(field); rows.push(cur); }
  return rows;
};

// Parse CSV text into an array of objects keyed by header.
export const parseCsv = (text) => {
  const rows = parseCsvRaw(text);
  if (rows.length === 0) return { headers: [], data: [] };
  const headers = rows[0].map((h) => h.trim());
  const data = rows.slice(1)
    // drop fully empty rows
    .filter((r) => r.some((c) => c && c.trim() !== ""))
    .map((r) => {
      const obj = {};
      headers.forEach((h, i) => { obj[h] = (r[i] ?? "").trim(); });
      return obj;
    });
  return { headers, data };
};

// Build a CSV string from headers + array of row objects.
export const buildCsv = (headers, rows) => {
  const headerLine = headers.map(escapeCell).join(",");
  const body = rows.map((r) => headers.map((h) => escapeCell(r[h])).join(",")).join("\n");
  // BOM so Excel detects UTF-8 cleanly
  return "﻿" + headerLine + "\n" + body + (body ? "\n" : "");
};

// Trigger a download in the browser.
export const downloadCsv = (filename, csvText) => {
  const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

// Pipe-separated list helper. "Kurta|Chauga" → ["Kurta", "Chauga"]. Empty → [].
const splitPipes = (s) =>
  (s || "")
    .split("|")
    .map((x) => x.trim())
    .filter(Boolean);

// Canonical size list: the order size buttons render in, and the only values
// `available_size` is allowed to hold. Shared with the manual form's size
// multi-select so hand-entry and CSV import can't drift apart.
export const SIZE_OPTIONS = [
  "XXS", "XS", "S", "M", "L", "XL", "XXL",
  "2XL", "3XL", "4XL", "5XL", "6XL", "7XL", "8XL",
];

// ─── Per-row validation (Normal products only) ────────────────────
// Returns { ok: true, normalized } or { ok: false, errors: [string, ...] }.
// `normalized` is a clean object ready to insert.
// `dupattaColorNames` is the canonical list from the `dupatta_colors` table.
// Pass it so a typo'd colour is rejected at validation instead of silently
// saving a name that resolves to nothing in the order form's dropdown.
// Omitted/empty => the name is accepted as-is (no list to check against).
export const validateRow = (row, rowIndex, dupattaColorNames = []) => {
  const errors = [];
  if (!row.name || !row.name.trim()) {
    errors.push(`Row ${rowIndex}: name is required.`);
  }
  const basePrice = Number(row.base_price);
  if (!row.base_price || isNaN(basePrice) || basePrice <= 0) {
    errors.push(`Row ${rowIndex}: base_price must be a number > 0.`);
  }

  const tops = splitPipes(row.top_options);
  const bottoms = splitPipes(row.bottom_options);

  // Defaults must appear in their option lists if both are provided
  if (row.default_top && tops.length > 0 && !tops.includes(row.default_top.trim())) {
    errors.push(`Row ${rowIndex}: default_top '${row.default_top}' not in top_options.`);
  }
  if (row.default_bottom && bottoms.length > 0 && !bottoms.includes(row.default_bottom.trim())) {
    errors.push(`Row ${rowIndex}: default_bottom '${row.default_bottom}' not in bottom_options.`);
  }

  // Store category — blank defaults to "All Stores"; otherwise must match a
  // canonical value (case-insensitively). Normalized to canonical casing.
  const rawStore = (row.store_category || "").trim();
  let storeCategory = DEFAULT_STORE_CATEGORY;
  if (rawStore) {
    const match = STORE_CATEGORIES.find((c) => c.toLowerCase() === rawStore.toLowerCase());
    if (!match) {
      errors.push(`Row ${rowIndex}: store_category '${rawStore}' must be one of ${STORE_CATEGORIES.join(", ")}.`);
    } else {
      storeCategory = match;
    }
  }

  // Sizes are upper-cased, de-duped and put in canonical order. Imported
  // verbatim they used to reach the order form as-typed: "XXS|XXS" rendered
  // the same size button twice, and a name the app doesn't know ("Small")
  // became a size no dashboard could match. Reject the row rather than drop
  // the value — a mistyped size is a size someone meant to sell.
  const rawSizes = splitPipes(row.available_size).map((x) => x.toUpperCase());
  const unknownSizes = [...new Set(rawSizes.filter((x) => !SIZE_OPTIONS.includes(x)))];
  if (unknownSizes.length > 0) {
    errors.push(`Row ${rowIndex}: unknown size(s) ${unknownSizes.join(", ")}. Use one or more of ${SIZE_OPTIONS.join("|")}.`);
  }
  const availableSizes = SIZE_OPTIONS.filter((x) => rawSizes.includes(x));
  const invStr = (row.inventory || "").trim();
  let inventory = 0;
  if (invStr.toUpperCase() === "MTO") inventory = 9999;
  else if (invStr === "") inventory = 0;
  else {
    const n = Number(invStr);
    if (isNaN(n) || n < 0) errors.push(`Row ${rowIndex}: inventory must be a non-negative number or 'MTO'.`);
    else inventory = n;
  }
  if (availableSizes.length === 0 && inventory !== 9999) {
    errors.push(`Row ${rowIndex}: available_size required (or set inventory to 'MTO').`);
  }

  // Dupatta: colour only means something when has_dupatta is on. Validate the
  // name against dupatta_colors (case-insensitive, normalized to canonical
  // casing) so it matches what the order form's dropdown can resolve. Blank
  // falls back to default_color — the same rule the SQL import used.
  const hasDupatta = parseBoolCell(row.has_dupatta);
  const rawDupColor = (row.default_dupatta_color || "").trim();
  let dupattaColor = null;
  if (hasDupatta) {
    if (rawDupColor) {
      if (dupattaColorNames.length > 0) {
        const match = dupattaColorNames.find((c) => c.toLowerCase() === rawDupColor.toLowerCase());
        if (!match) {
          errors.push(`Row ${rowIndex}: default_dupatta_color '${rawDupColor}' is not a known dupatta colour.`);
        } else {
          dupattaColor = match;
        }
      } else {
        dupattaColor = rawDupColor;
      }
    } else {
      dupattaColor = (row.default_color || "").trim() || null;
    }
  } else if (rawDupColor) {
    errors.push(`Row ${rowIndex}: default_dupatta_color is set but has_dupatta is not 'yes'.`);
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    normalized: {
      sku_id: (row.sku_id || "").trim() || null,
      name: row.name.trim(),
      image_url: (row.image_url || "").trim() || null,
      base_price: basePrice,
      top_options: tops.length > 0 ? tops : null,
      bottom_options: bottoms.length > 0 ? bottoms : null,
      default_top: (row.default_top || "").trim() || null,
      default_bottom: (row.default_bottom || "").trim() || null,
      default_color: (row.default_color || "").trim() || null,
      store_category: storeCategory,
      has_dupatta: hasDupatta,
      default_dupatta_color: dupattaColor,
      is_custom_piece: parseBoolCell(row.is_custom_piece),
      available_size: availableSizes.length > 0 ? availableSizes : null,
      inventory,
    },
  };
};

// ─── Duplicate-name guard ─────────────────────────────────────────────
// Two product rows with the same NAME are indistinguishable in the order
// form's dropdown, which sorts by name only (ProductForm.js:1387). That is how
// ~40 styles ended up doubled and, on a dozen of them, orderable at two
// different prices — whichever entry the SA happened to click decided what the
// customer was charged.
//
// Store category is what makes a same-name pair legitimate or not:
//   * SAME name + SAME store  -> reject. Nothing could tell them apart.
//   * SAME name + DIFFERENT store -> allow, appending " (Store)" to the new
//     row. Both entries stay orderable — an "All Stores" made-to-order row and
//     the single physical piece sitting in one shop are different things to
//     sell, and the shop needs to sell either. The suffix is what makes them
//     tellable apart in the dropdown, which sorts by name only
//     (ProductForm.js:1387) and otherwise shows two identical lines.
//
// Returns { ok } | { ok:false, error } | { ok:true, renameTo }.
// `existing` is [{ name, store_category }] — every live product.
export const checkDuplicateName = (name, storeCategory, existing = []) => {
  const key = String(name || "").trim().toLowerCase();
  if (!key) return { ok: true };

  const store = (storeCategory || DEFAULT_STORE_CATEGORY).trim();
  const clashes = existing.filter(
    (p) => String(p.name || "").trim().toLowerCase() === key
  );
  if (clashes.length === 0) return { ok: true };

  const sameStore = clashes.find(
    (p) => (p.store_category || DEFAULT_STORE_CATEGORY).trim() === store
  );
  if (sameStore) {
    return {
      ok: false,
      error: `"${name.trim()}" already exists for ${store}. Rename it, or edit the existing product instead of adding a second one.`,
    };
  }

  // Different store: allowed, labelled so the two read differently.
  return { ok: true, renameTo: `${name.trim()} (${store})` };
};
