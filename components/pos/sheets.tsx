"use client";

/** Small sheets: line / modifier actions, and recent orders. */
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { listMenusAction } from "@/app/stores/actions";
import { recentOrdersAction } from "@/app/order/[storeId]/actions";
import { toast } from "sonner";
import { formatCents } from "@/lib/money";
import { printOrder } from "@/lib/pos/print";
import { ordinal } from "@/lib/order/prefixes";
import { Overlay } from "./group-popup";
import { AddOnTag, CategoryHeading, GroupHeading } from "./ticket-panel";
import { byCategory, byGroup } from "@/lib/order/ticket";

const sheetBtn = "min-h-[48px] w-full rounded-md px-4 text-left text-base font-semibold hover:bg-[var(--pos-soft)]";

export function ActionSheet({ title, actions, onClose }: { title: string; actions: { label: string; danger?: boolean; onClick: () => void }[]; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 p-3 sm:items-center" onClick={onClose}>
      <div role="dialog" className="w-full max-w-sm rounded-xl border border-[var(--pos-border)] bg-[var(--pos-bg)] p-2 text-[var(--pos-text)] shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <p className="px-4 pt-2 pb-1 text-sm text-[var(--pos-muted)]">{title}</p>
        {actions.map((a) => (
          <button key={a.label} type="button" className={`${sheetBtn} ${a.danger ? "text-red-600" : ""}`} onClick={a.onClick}>
            {a.label}
          </button>
        ))}
        <button type="button" className={`${sheetBtn} text-[var(--pos-muted)]`} onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}

type SavedOrder = {
  id: string;
  number: number;
  totalCents: number;
  createdAt: string;
  lines: {
    id: string;
    name: string;
    qty: number;
    unitPriceCents: number;
    categoryName: string | null;
    modifiers: { id: string; kind: string; name: string; prefix: string | null; priceCents: number; source: string; groupId: string | null; groupName: string | null; parentDividerId: string | null; part: number | null }[];
  }[];
};

export function RecentOrders({ storeId, storeName, onClose }: { storeId: string; storeName: string; onClose: () => void }) {
  const [orders, setOrders] = useState<SavedOrder[] | null>(null);
  useEffect(() => {
    recentOrdersAction({ storeId }).then(setOrders);
  }, [storeId]);
  return (
    <Overlay onBackdrop={onClose}>
      <div className="border-b border-[var(--pos-border)] p-4">
        <h2 className="text-lg font-bold">Recent orders</h2>
        <p className="text-xs text-[var(--pos-muted)]">Modifiers applied from the Modifier Library are tagged “add-on”.</p>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {orders === null && <p className="text-sm text-[var(--pos-muted)]">Loading…</p>}
        {orders?.length === 0 && <p className="text-sm text-[var(--pos-muted)]">No saved orders yet.</p>}
        {orders?.map((o) => (
          <div key={o.id} className="rounded-lg border border-[var(--pos-border)] p-3 font-mono text-sm">
            <div className="mb-1 flex items-center gap-3 font-sans font-bold">
              <span className="flex-1">Order #{o.number}</span>
              <span>{formatCents(o.totalCents)}</span>
              <button
                type="button"
                onClick={async () => {
                  const r = await printOrder({ ...o, storeName });
                  if (r.ok) toast.success(`Order #${o.number} sent to the printer`);
                  else toast.error(`Order #${o.number} not printed: ${r.message}`, { duration: 10_000 });
                }}
                className="min-h-[40px] rounded-md border border-[var(--pos-border)] px-4 text-sm font-semibold hover:bg-[var(--pos-soft)]"
              >
                Print
              </button>
            </div>
            {byCategory(o.lines).map((sec) => (
              <div key={sec.category ?? "—"}>
                {sec.category && <CategoryHeading name={sec.category} />}
                {sec.lines.map((l) => (
                  <div key={l.id}>
                    <div className="flex justify-between px-2 font-bold">
                      <span>{l.qty > 1 ? `${l.qty}× ` : ""}{l.name}</span>
                      <span>{formatCents(l.unitPriceCents)}</span>
                    </div>
                    {byGroup(l.modifiers).map((g) => (
                      <div key={g.key}>
                        {g.name && <GroupHeading name={g.name} addOn={g.source === "library"} />}
                        {g.mods.map((m) => (
                          <div key={m.id} className={`flex justify-between pr-2 ${m.parentDividerId ? "pl-10" : "pl-7"} text-[var(--pos-muted)]`}>
                            <span>
                              {m.kind === "divider" ? `${m.name} with` : m.parentDividerId || !m.prefix ? m.name : `${m.part ? `${ordinal(m.part)} ` : ""}${m.prefix} ${m.name}`}
                              {!g.name && m.source === "library" && <AddOnTag />}
                            </span>
                            {m.priceCents > 0 && <span>{formatCents(m.priceCents)}</span>}
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="flex justify-end border-t border-[var(--pos-border)] p-3">
        <button type="button" onClick={onClose} className="min-h-[44px] rounded-md border border-[var(--pos-border)] px-5 text-sm font-semibold hover:bg-[var(--pos-soft)]">
          Close
        </button>
      </div>
    </Overlay>
  );
}

/** Switch the register to another menu (that menu becomes this device's selected menu). */
export function MenuPicker({ currentId, ticketOpen, onClose }: { currentId: string; ticketOpen: boolean; onClose: () => void }) {
  const router = useRouter();
  const [menus, setMenus] = useState<{ id: string; name: string; live: unknown }[] | null>(null);
  useEffect(() => {
    listMenusAction().then(setMenus);
  }, []);
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 p-3 sm:items-center" onClick={onClose}>
      <div role="dialog" className="flex max-h-[calc(var(--dvh)*85)] w-full max-w-sm flex-col rounded-xl border border-[var(--pos-border)] bg-[var(--pos-bg)] p-2 text-[var(--pos-text)] shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <p className="px-4 pt-2 pb-1 text-sm text-[var(--pos-muted)]">Switch menu{ticketOpen ? " — the open ticket will be cleared" : ""}</p>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {menus === null && <p className="px-4 py-3 text-sm text-[var(--pos-muted)]">Loading…</p>}
          {menus?.map((m) => (
            <button
              key={m.id}
              type="button"
              className={`${sheetBtn} flex items-center gap-2 ${m.id === currentId ? "bg-[var(--pos-soft)]" : ""}`}
              onClick={() => (m.id === currentId ? onClose() : router.push(`/order/${m.id}`))}
            >
              <span className="flex-1 truncate">{m.name}</span>
              {m.id === currentId && <span className="text-sm">✓</span>}
              {!m.live && <span className="text-xs font-normal text-[var(--pos-muted)]">not published</span>}
            </button>
          ))}
        </div>
        <button type="button" className={`${sheetBtn} text-[var(--pos-muted)]`} onClick={() => router.push("/stores")}>
          All menus…
        </button>
        <button type="button" className={`${sheetBtn} text-[var(--pos-muted)]`} onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}
