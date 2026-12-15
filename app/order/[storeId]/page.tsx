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

/** Light placeholder in the register's default look (white + green), so switching never flashes a dark screen. */
function OrderLoading() {
  return (
    <div className="flex h-[calc(var(--dvh)*100)] flex-col bg-white sm:flex-row" aria-busy="true">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="p-3 text-sm text-neutral-500">Loading order screen…</div>
        <div className="grid flex-1 grid-cols-6 content-start gap-2 p-2 opacity-60">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="h-14 animate-pulse rounded-md bg-green-100" />
          ))}
        </div>
        <div className="grid grid-cols-6 gap-2 border-t border-neutral-200 p-2 opacity-60">
          {Array.from({ length: 12 }, (_, i) => (
            <div key={i} className="h-12 animate-pulse rounded-md bg-green-100" />
          ))}
        </div>
      </div>
      <div className="h-[calc(var(--dvh)*30)] border-neutral-200 bg-neutral-50 max-sm:border-t sm:h-auto sm:w-[290px] sm:border-l" />
    </div>
  );
}

export default function OrderPage(props: PageProps<"/order/[storeId]">) {
  return (
    <Suspense fallback={<OrderLoading />}>
      <OrderContent {...props} />
    </Suspense>
  );
}
