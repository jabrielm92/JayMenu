"use client";

/** Left: the ticket. Item lines with their modifier rows indented underneath; tap to select / act. */
import Link from "next/link";
import { useEffect, useRef } from "react";
import { formatCents } from "@/lib/money";
import { lineTotal, modLabel, ticketTotal, type Ticket } from "@/lib/order/ticket";
import { cn } from "@/lib/utils";
import type { MenuSource } from "@/lib/order/pos-data";
import { MenuSourceBar } from "./menu-source";

export function TicketPanel({
  storeId,
  ticket,
  onLineTap,
  onModTap,
  onSave,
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
  ticket: Ticket;
  onLineTap: (lineId: string) => void;
  onModTap: (lineId: string, modId: string) => void;
  onSave: () => void;
  onClear: () => void;
  onOrders: () => void;
  saving: boolean;
}) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" }); // braces: newer browsers return a Promise here, not a cleanup
  }, [ticket.lines.length]);

  return (
    // Phones in portrait: the ticket sits under the buttons; wider screens: on the right.
    <aside className="flex h-[36dvh] min-h-0 w-full shrink-0 flex-col border-t border-[var(--pos-border)] bg-[var(--pos-panel)] sm:h-auto sm:w-[290px] sm:border-t-0 sm:border-l xl:w-[340px]">
      <div className="flex items-center justify-between border-b border-[var(--pos-border)] px-3 py-2">
        <span className="font-bold">Ticket</span>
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
          <Link href={`/stores/${storeId}/layout`} className="rounded px-2 py-1.5 text-[var(--pos-muted)] hover:bg-[var(--pos-soft)]">
            POS Layout
          </Link>
        </div>
      </div>
      <MenuSourceBar storeId={storeId} source={source} />
      <div className="min-h-0 flex-1 overflow-y-auto py-1 font-mono text-[13px]">
        {ticket.lines.length === 0 && <p className="px-3 py-6 font-sans text-sm text-[var(--pos-muted)]">Tap an item to start an order. Modifiers apply to the selected line.</p>}
        {ticket.lines.map((l) => {
          const sel = l.id === ticket.selectedLineId;
          return (
            <div key={l.id} className={cn("border-l-4", sel ? "border-amber-400 bg-amber-300/25" : "border-transparent")}>
              <button type="button" onClick={() => onLineTap(l.id)} className="flex w-full items-baseline justify-between px-2 py-1.5 text-left font-bold">
                <span>{l.qty > 1 ? `${l.qty}× ` : ""}{l.name}</span>
                <span>{formatCents(lineTotal(l))}</span>
              </button>
              {l.mods.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onModTap(l.id, m.id)}
                  className={cn(
                    "flex w-full items-baseline justify-between py-0.5 pr-2 text-left text-[var(--pos-muted)] hover:bg-[var(--pos-soft)]",
                    m.parentDividerId ? "pl-9" : "pl-5",
                    m.kind === "divider" && "font-bold text-amber-600",
                  )}
                >
                  <span>
                    {m.kind === "divider" ? `${modLabel(m)} with` : modLabel(m)}
                    {m.source === "library" && <AddOnTag />}
                  </span>
                  {m.priceCents > 0 && <span>{formatCents(m.priceCents)}</span>}
                </button>
              ))}
            </div>
          );
        })}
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
          <button type="button" onClick={onSave} disabled={!ticket.lines.length || saving} className="min-h-[48px] flex-[2] rounded-md bg-[var(--pos-accent)] text-sm font-bold text-[var(--pos-accent-text)] disabled:opacity-30">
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
