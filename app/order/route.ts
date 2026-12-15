/** `/order` (the POS app's start page) → the selected menu's order screen (else the oldest menu). */
import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth/guard";
import { landingMenuId } from "@/lib/menu/landing";

export async function GET(req: NextRequest) {
  await requireAdmin();
  const id = await landingMenuId(true);
  return NextResponse.redirect(new URL(id ? `/order/${encodeURIComponent(id)}` : "/stores", req.url));
}
