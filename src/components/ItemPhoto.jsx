import React, { useEffect, useState } from "react";

/** A plain tile with the words "No photo". A real picture, so it takes the size every screen gives its photos. */
export const NO_PHOTO = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="150" viewBox="0 0 120 150"><rect width="120" height="150" fill="#f4eee0"/><text x="60" y="79" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="14" fill="#8a7a55">No photo</text></svg>'
)}`;

/**
 * A product's photo. With no photo, or a link that no longer works, the tile
 * is shown at the same size (before, the product's name was stretched across
 * the card in its place).
 */
export default function ItemPhoto({ src, alt = "", ...rest }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [src]);
  const missing = !src || broken;
  return <img {...rest} src={missing ? NO_PHOTO : src} alt={missing ? (alt ? `${alt}: no photo` : "") : alt} onError={() => setBroken(true)} />;
}
