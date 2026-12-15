import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ImportView } from "@/components/import/import-view";
import { requireAdmin } from "@/lib/auth/guard";
import { getStoreHeader } from "@/lib/menu/queries";

async function ImportContent({ params }: PageProps<"/stores/[storeId]/import">) {
  await connection();
  await requireAdmin();
  const { storeId } = await params;
  const store = await getStoreHeader(storeId);
  if (!store) notFound();
  return <ImportView storeId={storeId} storeName={store.name} />;
}

export default function ImportPage(props: PageProps<"/stores/[storeId]/import">) {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-muted-foreground">Loading…</div>}>
      <ImportContent {...props} />
    </Suspense>
  );
}
