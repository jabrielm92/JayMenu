/**
 * The "selected menu": the menu (store) last opened on this device, kept in a cookie.
 * `/` opens its editor and `/order` its order screen (the POS app starts at `/order`).
 * The cookie is set by proxy.ts whenever a page of a menu is opened.
 */
export const SELECTED_MENU_COOKIE = "jaymenu_menu";

/** `/stores/{id}/…` or `/order/{id}` → the menu id in the path (else null). */
export function menuIdFromPath(path: string): string | null {
  const m = /^\/(?:stores|order)\/([^/?#]+)/.exec(path);
  if (!m) return null;
  const id = decodeURIComponent(m[1]);
  return /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id) ? id : null;
}
