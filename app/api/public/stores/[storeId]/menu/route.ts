/**
 * Public, unauthenticated: latest published menu for a store (JAYMENU_PLAN.md 7.8).
 * `?channel=online` = the online version (website / delivery apps): online prices and each
 * topping's Where (whole / left / right half) and How much choices — see lib/order/online.ts.
 */
import { connection } from "next/server";
import { getOnlineMenu, getPublishedMenu } from "@/lib/menu/queries";

const headers = { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" };

export async function GET(req: Request, ctx: RouteContext<"/api/public/stores/[storeId]/menu">) {
  await connection();
  const { storeId } = await ctx.params;
  if (new URL(req.url).searchParams.get("channel") === "online") {
    const online = await getOnlineMenu(storeId, "published");
    if (!online) return Response.json({ error: "No published menu for this store" }, { status: 404, headers });
    return Response.json({ version: online.versionNumber, publishedAt: online.publishedAt?.toISOString(), menu: online.menu }, { headers });
  }
  const published = await getPublishedMenu(storeId);
  if (!published) return Response.json({ error: "No published menu for this store" }, { status: 404, headers });
  return Response.json(published, { headers });
}
