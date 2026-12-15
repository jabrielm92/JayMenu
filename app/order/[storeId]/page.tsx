import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { OrderScreen } from "@/components/pos/order-screen";
import { requireAdmin } from "@/lib/auth/guard";
import { getOrderScreenData } from "@/lib/order/pos-data";

export const metadata = { title: "Order · JayMenu" };

async function OrderContent({ params, searchParams }: PageProps<"/order/[storeId]">) {
  await connection();
  await requireAdmin();
  const { storeId } = await params;
  const { preview } = await searchParams;
  // The register rings from the published menu; ?preview=1 shows the working copy (unpublished edits).
  const data = await getOrderScreenData(storeId, preview === "1");
  if (!data) notFound();
  return <OrderScreen data={data} />;
}

export default function OrderPage(props: PageProps<"/order/[storeId]">) {
  return (
    <Suspense fallback={<div className="h-dvh bg-[#0d0b10] p-8 text-sm text-white/60">Loading order screen…</div>}>
      <OrderContent {...props} />
    </Suspense>
  );
}
