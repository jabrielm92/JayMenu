"use client";

/**
 * Order screen (POS view). Left: ticket. Right: item grid, the always-visible Mod Bar
 * (prefixes, pinned modifier groups, All Mods) and the always-visible category bar.
 * Modifiers always apply to the selected ticket line; any modifier group can be applied from any category.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { visibleNow } from "@/lib/order/timeslots";
import { toast } from "sonner";
import { saveOrderAction } from "@/app/order/[storeId]/actions";
import { BAR_COLS, place } from "@/lib/menu/layout";
import type { ResolvedItem } from "@/lib/menu/resolve";
import type { MenuSource, PosData } from "@/lib/order/pos-data";
import { armedLabel, type Armed } from "@/lib/order/prefixes";
import { printOrder } from "@/lib/pos/print";
import { addLine, emptyTicket, modLabel, ticketTotal, removeLine, removeMod, replaceLine, requiredRemaining, selectLine, toggleMod, type Ticket, type TicketLine } from "@/lib/order/ticket";
import { GroupPopup } from "./group-popup";
import { CategoryBar, ItemGrid, ModBar } from "./grids";
import { ModLibrary } from "./mod-library";
import { buildLookups, choiceOf, groupView, itemGroups, type GroupView, type PosOption } from "./pos-model";
import { ActionSheet, MenuPicker, RecentOrders } from "./sheets";
import { TicketPanel } from "./ticket-panel";
import { PosThemeProvider } from "./theme";
import { themeVars } from "@/lib/order/settings";

const newId = () => crypto.randomUUID();

type Popup =
  | { kind: "groups"; title: string; line: TicketLine; groups: GroupView[]; required: boolean }
  | { kind: "library" }
  | { kind: "line"; lineId: string }
  | { kind: "mod"; lineId: string; modId: string }
  | { kind: "orders" }
  | { kind: "menus" };

export function OrderScreen({ data }: { data: PosData & { source: MenuSource } }) {
  const lk = useMemo(() => buildLookups(data), [data]);
  // What shows right now: not hidden on the order screen, and inside its time slots (unless "Show all times").
  const [now, setNow] = useState(() => new Date());
  const [allTimes, setAllTimes] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  const shown = useCallback(
    (x: { posHidden?: boolean; timeSlotIds?: string[] }) => !x.posHidden && (allTimes || visibleNow(x.timeSlotIds, data.timeSlots, now)),
    [allTimes, data.timeSlots, now],
  );
  const categories = useMemo(() => data.menu.categories.filter((c) => (c.isActive || c.modGroupId) && shown(c)), [data, shown]);
  const firstCategory = useMemo(() => {
    const placed = place(categories.map((c) => ({ ...c, row: c.barRow, col: c.barCol })), BAR_COLS);
    return [...placed].sort((a, b) => a.row - b.row || a.col - b.col)[0]?.id ?? null;
  }, [categories]);

  const [ticket, setTicket] = useState<Ticket>(emptyTicket);
  const [categoryId, setCategoryId] = useState<string | null>(firstCategory);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [prefix, setPrefix] = useState<Armed | null>(null);
  const [popup, setPopup] = useState<Popup | null>(null);
  const [saving, setSaving] = useState(false);

  const category = categories.find((c) => c.id === categoryId) ?? categories[0];
  const selected = ticket.lines.find((l) => l.id === ticket.selectedLineId) ?? null;

  // Mod Bar: this category's pins first, then the global ones.
  const pinned = useMemo(() => {
    const ids = [...data.pins.filter((p) => p.categoryId === category?.id), ...data.pins.filter((p) => p.categoryId === null)]
      .filter((p) => shown(p) && shown(lk.templates.get(p.groupId) ?? { posHidden: true }))
      .map((p) => p.groupId);
    return [...new Set(ids)].map((id) => lk.templates.get(id)).filter((t) => !!t);
  }, [data.pins, category?.id, lk, shown]);

  const modsView = category?.modGroupId ? groupView(lk, selected?.itemId ?? null, category.modGroupId) : null;

  /** Apply a tap to a line, honoring the armed prefix. Returns the new line, or null if refused. */
  const tapOn = (line: TicketLine, g: GroupView, o: PosOption): TicketLine | null => {
    if (prefix && !g.allowedPrefixes.includes(prefix.prefix)) {
      toast.error(`“${armedLabel(prefix)}” isn't available for ${g.name}`);
      return null;
    }
    const r = toggleMod(line, choiceOf(g, o), prefix, g.max, newId);
    if (!r.ok) {
      toast.error(`${g.name}: ${r.reason}`);
      return null;
    }
    setPrefix(null); // a prefix is used once
    return r.line;
  };

  const needLine = () => {
    if (!selected) toast.error("Add or select an item on the ticket first");
    return selected;
  };

  // ----- actions -----

  const addItem = (item: ResolvedItem) => {
    const categoryName = data.menu.categories.find((c) => c.id === item.categoryId)?.name ?? null; // the item's own category, even from a shortcut
    const t = addLine(ticket, { id: item.id, name: item.name, priceCents: item.priceCents, categoryName }, newId);
    setTicket(t);
    const groups = itemGroups(lk, item.id).filter((g) => allTimes || visibleNow(lk.templates.get(g.groupId)?.timeSlotIds, data.timeSlots, now));
    const required = groups.some((g) => g.min > 0);
    // Per item: pop-up "always", only "required" (default), or "never".
    const popup = item.posPopup === "never" ? false : item.posPopup === "always" ? groups.length > 0 : required;
    if (popup) {
      setPopup({ kind: "groups", title: item.name, line: t.lines.at(-1)!, groups, required });
    }
  };

  const openGroup = (groupId: string) => {
    const line = needLine();
    if (!line) return;
    const g = groupView(lk, line.itemId, groupId);
    if (g) setPopup({ kind: "groups", title: `${g.name} → ${line.name}`, line, groups: [g], required: false });
  };

  const editMods = (lineId: string) => {
    const line = ticket.lines.find((l) => l.id === lineId);
    if (!line) return;
    const own = itemGroups(lk, line.itemId);
    // Also show any library groups already on the line so they can be changed too.
    const libIds = [...new Set(line.mods.filter((m) => m.source === "library" && m.groupId).map((m) => m.groupId!))];
    const lib = libIds.map((id) => groupView(lk, line.itemId, id)).filter((g): g is GroupView => !!g);
    if (!own.length && !lib.length) return toast.message(`${line.name} has no modifier groups — use the Mod Bar or All Mods`);
    setPopup({ kind: "groups", title: line.name, line, groups: [...own, ...lib], required: false });
  };

  const save = async (print = false) => {
    setSaving(true);
    const r = await saveOrderAction({ storeId: data.storeId, lines: ticket.lines });
    setSaving(false);
    if (!r.ok) return toast.error(r.error);
    toast.success(`Order #${r.number} saved`);
    const saved = ticket;
    setTicket(emptyTicket());
    if (print) {
      const p = await printOrder({
        storeName: data.storeName,
        number: r.number,
        createdAt: new Date(),
        totalCents: ticketTotal(saved),
        lines: saved.lines.map((l) => ({ ...l, modifiers: l.mods })),
      });
      if (p.ok) toast.success(`Order #${r.number} printed`);
      else toast.error(`Order #${r.number} saved but not printed: ${p.message}`, { duration: 10_000 });
    }
  };

  const categoryBar = (
    <CategoryBar
      top={data.settings.barPosition === "top"}
      categories={categories}
      activeId={category?.id ?? null}
      onSelect={(id) => {
        setCategoryId(id);
        setFolderId(null);
      }}
    />
  );

  return (
    <PosThemeProvider value={data.settings}>
    <div className="flex h-[calc(var(--dvh)*100)] min-h-0 flex-col bg-[var(--pos-bg)] sm:flex-row text-[var(--pos-text)] select-none" style={themeVars(data.settings) as React.CSSProperties}>
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* POS Settings → Category bar position: under the items (default) or above them. */}
        {data.settings.barPosition === "top" && categoryBar}
        <header className="flex items-center gap-3 px-3 pt-2 text-sm">
          <span className="font-bold">{category?.name}</span>
          <span className="truncate text-[var(--pos-muted)]">{selected ? `Selected: ${selected.name}` : "No line selected"}</span>
        </header>
        {category ? (
          <ItemGrid
            category={category}
            shown={shown}
            itemsById={lk.items}
            folderId={folderId}
            onItem={addItem}
            onFolder={setFolderId}
            onBack={() => setFolderId(null)}
            modsView={modsView}
            onModOption={(g, o) => {
              const line = needLine();
              if (!line) return;
              const next = tapOn(line, g, o);
              if (next) setTicket(replaceLine(ticket, next));
            }}
          />
        ) : (
          <div className="flex-1" />
        )}
        <ModBar prefix={prefix} onPrefix={setPrefix} prefixesFor={modsView ? modsView.allowedPrefixes : null} pinned={pinned} onGroup={openGroup} onAllMods={() => (needLine() ? setPopup({ kind: "library" }) : null)} />
        {data.settings.barPosition !== "top" && categoryBar}
      </main>

      <TicketPanel
        storeId={data.storeId}
        storeName={data.storeName}
        onSwitchMenu={() => setPopup({ kind: "menus" })}
        ticket={ticket}
        saving={saving}
        onLineTap={(id) => (ticket.selectedLineId === id ? setPopup({ kind: "line", lineId: id }) : setTicket(selectLine(ticket, id)))}
        onModTap={(lineId, modId) => {
          setTicket(selectLine(ticket, lineId));
          setPopup({ kind: "mod", lineId, modId });
        }}
        onSave={() => save()}
        onSavePrint={() => save(true)}
        onClear={() => setTicket(emptyTicket())}
        onOrders={() => setPopup({ kind: "orders" })}
        allTimes={data.timeSlots.length ? allTimes : null}
        onAllTimes={() => setAllTimes((v) => !v)}
        source={data.source}
      />

      {popup?.kind === "groups" && (
        <GroupPopup
          title={popup.title}
          line={popup.line}
          groups={popup.groups}
          required={popup.required}
          prefix={prefix}
          onPrefix={setPrefix}
          onTap={(g, o) => {
            const next = tapOn(popup.line, g, o);
            if (next) setPopup({ ...popup, line: next });
          }}
          onDone={() => {
            if (popup.required && requiredRemaining(popup.line, popup.groups) > 0) return;
            setTicket((t) => replaceLine(t, popup.line));
            setPopup(null);
            setPrefix(null);
          }}
          onExit={() => {
            setPopup(null);
            setPrefix(null);
          }}
          onRemoveItem={() => {
            setTicket((t) => removeLine(t, popup.line.id));
            setPopup(null);
            setPrefix(null);
          }}
        />
      )}
      {popup?.kind === "library" && (
        <ModLibrary
          templates={data.templates.filter((t) => shown(t))}
          onClose={() => setPopup(null)}
          onPick={(groupId) => {
            setPopup(null);
            openGroup(groupId);
          }}
        />
      )}
      {popup?.kind === "line" &&
        (() => {
          const line = ticket.lines.find((l) => l.id === popup.lineId);
          if (!line) return null;
          return (
            <ActionSheet
              title={line.name}
              onClose={() => setPopup(null)}
              actions={[
                { label: "Edit mods", onClick: () => editMods(line.id) },
                { label: "Add one more", onClick: () => (setTicket(replaceLine(ticket, { ...line, qty: Math.min(99, line.qty + 1) })), setPopup(null)) },
                ...(line.qty > 1 ? [{ label: "One less", onClick: () => (setTicket(replaceLine(ticket, { ...line, qty: line.qty - 1 })), setPopup(null)) }] : []),
                { label: "Remove item", danger: true, onClick: () => (setTicket(removeLine(ticket, line.id)), setPopup(null)) },
              ]}
            />
          );
        })()}
      {popup?.kind === "mod" &&
        (() => {
          const line = ticket.lines.find((l) => l.id === popup.lineId);
          const mod = line?.mods.find((m) => m.id === popup.modId);
          if (!line || !mod) return null;
          return (
            <ActionSheet
              title={`${modLabel(mod)} — ${line.name}`}
              onClose={() => setPopup(null)}
              actions={[
                { label: mod.kind === "divider" ? `Remove ${mod.name} and its toppings` : `Remove ${modLabel(mod)}`, danger: true, onClick: () => (setTicket(replaceLine(ticket, removeMod(line, mod.id))), setPopup(null)) },
                { label: "Edit mods", onClick: () => editMods(line.id) },
              ]}
            />
          );
        })()}
      {popup?.kind === "menus" && <MenuPicker currentId={data.storeId} ticketOpen={ticket.lines.length > 0} onClose={() => setPopup(null)} />}
      {popup?.kind === "orders" && <RecentOrders storeId={data.storeId} storeName={data.storeName} onClose={() => setPopup(null)} />}
    </div>
    </PosThemeProvider>
  );
}
