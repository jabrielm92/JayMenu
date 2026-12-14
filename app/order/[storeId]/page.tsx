import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { OrderScreen } from "@/components/pos/order-screen";
import { requireAdmin } from "@/lib/auth/guard";
import { getPosData } from "@/lib/order/pos-data";

export const metadata = { title: "Order · JayMenu" };

async function OrderContent({ params }: PageProps<"/order/[storeId]">) {
  await connection();
  await requireAdmin();
  const { storeId } = await params;
  const data = await getPosData(storeId);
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
