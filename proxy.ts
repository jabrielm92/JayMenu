/**
 * Runs before every page:
 *  1. Optimistic auth check, only when REQUIRE_LOGIN=true: signed-out visitors are sent to /login.
 *     The public menu API, NextAuth routes and the login page stay open.
 *     Pages and server actions also verify the session themselves (lib/auth/guard.ts).
 *  2. Remembers the menu being opened (`/stores/{id}/…`, `/order/{id}`) as this device's selected menu.
 */
import { getToken } from "next-auth/jwt";
import { NextResponse, type NextRequest } from "next/server";
import { menuIdFromPath, SELECTED_MENU_COOKIE } from "@/lib/menu/selected";

export async function proxy(req: NextRequest) {
  if (process.env.REQUIRE_LOGIN === "true") {
    const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
    if (!token) {
      const login = new URL("/login", req.url);
      const target = req.nextUrl.pathname + req.nextUrl.search;
      if (target !== "/") login.searchParams.set("callbackUrl", target);
      return NextResponse.redirect(login);
    }
  }
  const res = NextResponse.next();
  // Link prefetches (e.g. the menu switcher's list) must not change the selected menu.
  const prefetch = req.headers.has("next-router-prefetch") || req.headers.get("purpose") === "prefetch" || req.headers.get("sec-purpose")?.includes("prefetch");
  const menuId = menuIdFromPath(req.nextUrl.pathname);
  if (menuId && !prefetch && req.cookies.get(SELECTED_MENU_COOKIE)?.value !== menuId) {
    res.cookies.set(SELECTED_MENU_COOKIE, menuId, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  }
  return res;
}

export const config = {
  matcher: ["/((?!login|api/auth|api/public|downloads|pos-app|_next/static|_next/image|favicon.ico).*)"],
};
