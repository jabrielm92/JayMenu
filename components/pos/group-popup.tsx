"use client";

/**
 * Modifier pop-up. "required" mode (Foodhub style) opens when an item with required groups is added
 * and can't be closed until every group's minimum is met. Otherwise it's an optional multi-select
 * with Done / Exit. Edits go to a draft line; Done commits it.
 */
import { formatAddOn } from "@/lib/money";
import { armables, armedLabel, PREFIXES, type Armed } from "@/lib/order/prefixes";
import { countInGroup, modLabel, requiredRemaining, type TicketLine } from "@/lib/order/ticket";
import { cn } from "@/lib/utils";
import { PosButton } from "./pos-button";
import { colsStyle, usePosTheme } from "./theme";

/** A picked modifier's button color (stands out on any theme). */
const PICKED = "#f59e0b";
import type { GroupView, PosOption } from "./pos-model";

export function ruleText(g: GroupView) {
  const { min, max } = g;
  if (min > 0) {
    if (max === min) return `Pick ${min}`;
    if (max === null) return `Pick at least ${min}`;
    return `Pick ${min}–${max}`;
  }
  if (max === null) return "Optional · pick any";
  return max === 1 ? "Optional · pick 1" : `Optional · up to ${max}`;
}

const sameArmed = (a: Armed | null, b: Armed) => !!a && a.prefix === b.prefix && a.part === b.part;

/** Prefix buttons. Only the prefixes allowed for the group(s) are shown; 1/2 and 1/4 expand into their halves / quarters. */
export function PrefixRow({ prefix, onPrefix, allowed }: { prefix: Armed | null; onPrefix: (p: Armed | null) => void; allowed?: Set<string> }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {armables(allowed ?? PREFIXES).map((a) => {
        const on = sameArmed(prefix, a);
        const p = armedLabel(a);
        return (
          <button
            key={p}
            type="button"
            onClick={() => onPrefix(on ? null : a)}
            className={cn(
              "min-h-[44px] min-w-[56px] rounded-md border px-3 text-sm font-bold transition",
              on ? "border-yellow-300 bg-yellow-300 text-black" : "border-[var(--pos-border)] bg-[var(--pos-soft)] text-[var(--pos-text)] hover:bg-[var(--pos-soft)]",
            )}
          >
            {p}
          </button>
        );
      })}
    </div>
  );
}

export function Overlay({ children, onBackdrop }: { children: React.ReactNode; onBackdrop?: () => void }) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-3" onClick={onBackdrop}>
      <div
        role="dialog"
        className="flex max-h-[calc(var(--dvh)*92)] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[var(--pos-border)] bg-[var(--pos-bg)] text-[var(--pos-text)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}

export function GroupPopup({
  title,
  line,
  groups,
  required,
  prefix,
  onPrefix,
  onTap,
  onDone,
  onExit,
  onRemoveItem,
}: {
  title: string;
  line: TicketLine;
  groups: GroupView[];
  required: boolean;
  prefix: Armed | null;
  onPrefix: (p: Armed | null) => void;
  onTap: (g: GroupView, o: PosOption) => void;
  onDone: () => void;
  onExit: () => void;
  onRemoveItem?: () => void;
}) {
  const theme = usePosTheme();
  const remaining = requiredRemaining(line, groups.map((g) => ({ groupId: g.groupId, min: g.min })));
  const allowed = new Set(groups.flatMap((g) => g.allowedPrefixes));
  const picked = (g: GroupView, o: PosOption) =>
    line.mods.find((m) => m.kind === "modifier" && m.groupId === g.groupId && (o.modifierId ? m.modifierId === o.modifierId : m.extraId === o.extraId));

  return (
    <Overlay onBackdrop={required ? undefined : onExit}>
      <div className="space-y-3 border-b border-[var(--pos-border)] p-4">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-lg font-bold">{title}</h2>
          {groups.length === 1 && groups[0].source === "library" && (
            <span className="rounded bg-sky-600 px-2 py-0.5 text-xs !text-white">add-on · Modifier Library</span>
          )}
        </div>
        {allowed.size > 0 && <PrefixRow prefix={prefix} onPrefix={onPrefix} allowed={allowed} />}
      </div>
      {remaining > 0 && (
        <div className="bg-red-700 px-4 py-2 text-sm font-semibold !text-white">
          You must make {remaining} selection{remaining === 1 ? "" : "s"}
        </div>
      )}
      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        {groups.map((g) => {
          const count = countInGroup(line, g.groupId);
          const short = g.min - count;
          return (
            <section key={g.groupId}>
              <div className="mb-2 flex items-baseline justify-between gap-3">
                <h3 className="font-semibold">{g.name}</h3>
                <span className={cn("text-xs", short > 0 ? "font-semibold text-red-600" : "text-[var(--pos-muted)]")}>
                  {ruleText(g)}
                  {count > 0 && ` · ${count} picked`}
                </span>
              </div>
              {/* Pop-up buttons have no fixed positions, so phones in portrait get wider buttons (3 columns). */}
              <div className="grid gap-2 max-sm:!grid-cols-3" style={colsStyle(theme.gridCols)}>
                {g.options.map((o) => {
                  const m = picked(g, o);
                  return (
                    <PosButton key={o.key} color={m ? PICKED : (o.color ?? g.color ?? theme.modifierColor)} selected={!!m} disabled={!o.inStock} onClick={() => onTap(g, o)}>
                      <span>
                        {m ? modLabel(m) : o.name}
                        {o.priceCents > 0 && <span className="block text-[11px] font-normal opacity-80">{formatAddOn(o.priceCents)}</span>}
                        {!o.inStock && <span className="block text-[11px] font-normal">Out</span>}
                      </span>
                    </PosButton>
                  );
                })}
                {g.options.length === 0 && <p className="col-span-full text-sm text-[var(--pos-muted)]">No modifiers in this group.</p>}
              </div>
            </section>
          );
        })}
      </div>
      <div className="flex justify-end gap-2 border-t border-[var(--pos-border)] p-3">
        {required ? (
          <button type="button" onClick={onRemoveItem} className="min-h-[44px] rounded-md px-4 text-sm text-red-600 hover:bg-[var(--pos-soft)]">
            Remove item
          </button>
        ) : (
          <button type="button" onClick={onExit} className="min-h-[44px] rounded-md border border-[var(--pos-border)] px-5 text-sm font-semibold hover:bg-[var(--pos-soft)]">
            Exit
          </button>
        )}
        <button
          type="button"
          disabled={required && remaining > 0}
          onClick={onDone}
          className="min-h-[44px] rounded-md bg-[var(--pos-accent)] px-6 text-sm font-bold text-[var(--pos-accent-text)] disabled:opacity-30"
        >
          Done
        </button>
      </div>
    </Overlay>
  );
}
