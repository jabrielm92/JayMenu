"use client";

/** Left: the ticket. Item lines with their modifier rows indented underneath; tap to select / act. */
import Link from "next/link";
import { useEffect, useRef } from "react";
import { formatCents } from "@/lib/money";
import { openAppSettings, useInPosApp } from "@/lib/pos/native";
import { byCategory, byGroup, lineTotal, modLabel, ticketTotal, type Ticket } from "@/lib/order/ticket";
import { cn } from "@/lib/utils";
import type { MenuSource } from "@/lib/order/pos-data";
import { MenuSourceBar } from "./menu-source";

export function TicketPanel({
  storeId,
  storeName,
  onSwitchMenu,
  ticket,
  onLineTap,
  onModTap,
  onSave,
  onSavePrint,
  onClear,
  onOrders,
  saving,
  allTimes,
  onAllTimes,
  source,
}: {
  source: MenuSource;
  /** null = no time slots set up (hide the switch) */
  allTimes: boolean | null;
  onAllTimes: () => void;
  storeId: string;
  storeName: string;
  onSwitchMenu: () => void;
  ticket: Ticket;
  onLineTap: (lineId: string) => void;
  onModTap: (lineId: string, modId: string) => void;
  onSave: () => void;
  onSavePrint: () => void;
  onClear: () => void;
  onOrders: () => void;
  saving: boolean;
}) {
  const inApp = useInPosApp();
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" }); // braces: newer browsers return a Promise here, not a cleanup
  }, [ticket.lines.length]);

  return (
    // Phones in portrait: the ticket sits under the buttons; wider screens: on the right.
    <aside className="flex h-[calc(var(--dvh)*30)] min-h-0 w-full shrink-0 flex-col border-t border-[var(--pos-border)] bg-[var(--pos-panel)] sm:h-auto sm:w-[290px] sm:border-t-0 sm:border-l xl:w-[340px]">
      <div className="flex items-center justify-between border-b border-[var(--pos-border)] px-3 py-2">
        <button
          type="button"
          onClick={onSwitchMenu}
          title="Switch menu"
          className="-ml-1 flex min-w-0 items-center gap-1 rounded px-1 py-1 font-bold hover:bg-[var(--pos-soft)]"
        >
          <span className="truncate">{storeName}</span>
          <span className="text-xs text-[var(--pos-muted)]">▾</span>
        </button>
        <div className="flex gap-1 text-xs">
          {allTimes !== null && (
            <button
              type="button"
              onClick={onAllTimes}
              title="Show buttons outside their time slots"
              className={cn("rounded px-2 py-1.5", allTimes ? "bg-amber-400 font-semibold text-black" : "text-[var(--pos-muted)] hover:bg-[var(--pos-soft)]")}
            >
              {allTimes ? "All times: on" : "All times"}
            </button>
          )}
          <button type="button" onClick={onOrders} className="rounded px-2 py-1.5 text-[var(--pos-muted)] hover:bg-[var(--pos-soft)]">
            Orders
          </button>
          <Link href={`/stores/${storeId}/categories`} className="rounded px-2 py-1.5 text-[var(--pos-muted)] hover:bg-[var(--pos-soft)]">
            Menu Editor
          </Link>
          {inApp && (
            <button type="button" onClick={openAppSettings} title="POS app settings (server, printers)" className="rounded px-2 py-1.5 text-[var(--pos-muted)] hover:bg-[var(--pos-soft)]">
              ⚙ App
            </button>
          )}
        </div>
      </div>
      <MenuSourceBar storeId={storeId} source={source} />
      <div className="min-h-0 flex-1 overflow-y-auto py-1 font-mono text-[13px]">
        {ticket.lines.length === 0 && <p className="px-3 py-6 font-sans text-sm text-[var(--pos-muted)]">Tap an item to start an order. Modifiers apply to the selected line.</p>}
        {/* Kitchen layout: category heading → item → modifier-group heading → modifiers */}
        {byCategory(ticket.lines).map((sec) => (
          <section key={sec.category ?? "—"}>
            {sec.category && <CategoryHeading name={sec.category} />}
            {sec.lines.map((l) => {
              const sel = l.id === ticket.selectedLineId;
              return (
                <div key={l.id} className={cn("border-l-4", sel ? "border-amber-400 bg-amber-300/25" : "border-transparent")}>
                  <button type="button" onClick={() => onLineTap(l.id)} className="flex w-full items-baseline justify-between px-2 py-1.5 text-left font-bold">
                    <span>{l.qty > 1 ? `${l.qty}× ` : ""}{l.name}</span>
                    <span>{formatCents(lineTotal(l))}</span>
                  </button>
                  {byGroup(l.mods).map((g) => (
                    <div key={g.key} className="pb-0.5">
                      {g.name && <GroupHeading name={g.name} addOn={g.source === "library"} />}
                      {g.mods.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => onModTap(l.id, m.id)}
                          className={cn(
                            "flex w-full items-baseline justify-between py-0.5 pr-2 text-left text-[var(--pos-muted)] hover:bg-[var(--pos-soft)]",
                            m.parentDividerId ? "pl-10" : "pl-7",
                            m.kind === "divider" && "font-bold text-amber-600",
                          )}
                        >
                          <span>{m.kind === "divider" ? `${modLabel(m)} with` : modLabel(m)}</span>
                          {m.priceCents > 0 && <span>{formatCents(m.priceCents)}</span>}
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              );
            })}
          </section>
        ))}
        <div ref={end} />
      </div>
      <div className="space-y-2 border-t border-[var(--pos-border)] p-3">
        <div className="flex justify-between text-lg font-bold">
          <span>Total</span>
          <span>{formatCents(ticketTotal(ticket))}</span>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onClear} disabled={!ticket.lines.length} className="min-h-[48px] flex-1 rounded-md border border-[var(--pos-border)] text-sm font-semibold disabled:opacity-30">
            Clear
          </button>
          <button type="button" onClick={onSavePrint} disabled={!ticket.lines.length || saving} className="min-h-[48px] flex-[1.4] rounded-md border-2 border-[var(--pos-accent)] text-sm font-bold disabled:opacity-30">
            Save &amp; print
          </button>
          <button type="button" onClick={onSave} disabled={!ticket.lines.length || saving} className="min-h-[48px] flex-[1.4] rounded-md bg-[var(--pos-accent)] text-sm font-bold text-[var(--pos-accent-text)] disabled:opacity-30">
            {saving ? "Saving…" : "Save order"}
          </button>
        </div>
      </div>
    </aside>
  );
}

/** Marks a modifier applied from the Modifier Library (not one of the item's own modifier groups). */
export function AddOnTag() {
  return (
    <span title="Added from the Modifier Library, not one of this item's modifier groups" className="ml-1.5 rounded bg-sky-600 px-1 font-sans text-[10px] !text-white">
      add-on
    </span>
  );
}

/** "PIZZA" — the category heading above its items on the ticket and saved orders. */
export function CategoryHeading({ name }: { name: string }) {
  return <div className="mt-1 border-b border-dashed border-[var(--pos-border)] px-2 pt-1.5 pb-0.5 font-sans text-[11px] font-bold tracking-wider text-[var(--pos-text)] uppercase">{name}</div>;
}

/** "Pizza Toppings:" — the modifier group heading above its modifiers. */
export function GroupHeading({ name, addOn }: { name: string; addOn?: boolean }) {
  return (
    <div className="pl-4 font-sans text-[11px] font-semibold text-[var(--pos-text)] underline decoration-dotted underline-offset-2">
      {name}:{addOn && <AddOnTag />}
    </div>
  );
}
