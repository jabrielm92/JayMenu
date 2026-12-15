/** `/` → the selected menu's editor (else the oldest menu; the Menus page when there are none). */
import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth/guard";
import { landingMenuId } from "@/lib/menu/landing";

export async function GET(req: NextRequest) {
  await requireAdmin();
  const id = await landingMenuId(true);
  return NextResponse.redirect(new URL(id ? `/stores/${encodeURIComponent(id)}/menu` : "/stores", req.url));
}
