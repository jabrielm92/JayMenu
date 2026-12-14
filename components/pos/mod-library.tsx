"use client";

/** "All Mods": every modifier group in the store, searchable, grouped by type. Any group can be applied to any line. */
import { useState } from "react";
import type { TemplateSummary } from "@/lib/menu/resolve";
import { Overlay } from "./group-popup";
import { PosButton } from "./pos-button";

const TYPE_COLOR: Record<string, string> = {
  sandwich: "#93d6cf",
  pizza: "#e8a3bd",
  salad: "#9fd36b",
  sauce: "#f28c5b",
  breakfast: "#a9b8f0",
  burger: "#e8a3bd",
  beverage: "#dcd0f3",
  sides: "#f2c14e",
  kids: "#d6a3f0",
};

export function ModLibrary({ templates, onPick, onClose }: { templates: TemplateSummary[]; onPick: (groupId: string) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const query = q.trim().toLowerCase();
  const list = templates.filter((t) => !query || t.name.toLowerCase().includes(query) || t.modifiers.some((m) => m.name.toLowerCase().includes(query)));
  const types = [...new Set(list.map((t) => t.type ?? "other"))].sort((a, b) => (a === "other" ? 1 : b === "other" ? -1 : a.localeCompare(b)));

  return (
    <Overlay onBackdrop={onClose}>
      <div className="flex items-center gap-3 border-b border-white/10 p-4">
        <h2 className="text-lg font-bold">Modifier Library</h2>
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search modifier groups or modifiers…"
          className="h-11 flex-1 rounded-md border border-white/20 bg-white/5 px-3 text-base text-white placeholder:text-white/40"
        />
      </div>
      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        {types.map((type) => (
          <section key={type}>
            <h3 className="mb-2 text-xs font-bold tracking-wider text-white/60 uppercase">{type}</h3>
            <div className="grid grid-cols-6 gap-2">
              {list
                .filter((t) => (t.type ?? "other") === type)
                .map((t) => (
                  <PosButton key={t.id} color={TYPE_COLOR[type] ?? "#d9d9d9"} onClick={() => onPick(t.id)}>
                    <span>
                      {t.name}
                      <span className="block text-[11px] font-normal opacity-75">{t.modifiers.length} mods</span>
                    </span>
                  </PosButton>
                ))}
            </div>
          </section>
        ))}
        {list.length === 0 && <p className="text-sm text-white/60">No modifier groups match.</p>}
      </div>
      <div className="flex justify-end border-t border-white/10 p-3">
        <button type="button" onClick={onClose} className="min-h-[44px] rounded-md border border-white/25 px-5 text-sm font-semibold hover:bg-white/5">
          Close
        </button>
      </div>
    </Overlay>
  );
}
