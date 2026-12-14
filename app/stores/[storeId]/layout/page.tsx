import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { PosLayoutEditor } from "@/components/layout/pos-layout-editor";
import { requireAdmin } from "@/lib/auth/guard";
import { getPosData } from "@/lib/order/pos-data";

async function LayoutContent({ params }: PageProps<"/stores/[storeId]/layout">) {
  await connection();
  await requireAdmin();
  const { storeId } = await params;
  const data = await getPosData(storeId);
  if (!data) notFound();
  return <PosLayoutEditor data={data} />;
}

export default function LayoutPage(props: PageProps<"/stores/[storeId]/layout">) {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-muted-foreground">Loading POS layout…</div>}>
      <LayoutContent {...props} />
    </Suspense>
  );
}
