"use client";

/** "All Mods": every modifier group in the store, searchable, grouped by type. Any group can be applied to any line. */
import { focusUnlessTouch } from "@/lib/touch";
import { useState } from "react";
import type { TemplateSummary } from "@/lib/menu/resolve";
import { Overlay } from "./group-popup";
import { PosButton } from "./pos-button";
import { colsStyle, usePosTheme } from "./theme";

export function ModLibrary({ templates, onPick, onClose }: { templates: TemplateSummary[]; onPick: (groupId: string) => void; onClose: () => void }) {
  const theme = usePosTheme();
  const [q, setQ] = useState("");
  const query = q.trim().toLowerCase();
  const list = templates.filter((t) => !query || t.name.toLowerCase().includes(query) || t.modifiers.some((m) => m.name.toLowerCase().includes(query)));
  const types = [...new Set(list.map((t) => t.type ?? "other"))].sort((a, b) => (a === "other" ? 1 : b === "other" ? -1 : a.localeCompare(b)));

  return (
    <Overlay onBackdrop={onClose}>
      <div className="flex items-center gap-3 border-b border-[var(--pos-border)] p-4">
        <h2 className="text-lg font-bold">Modifier Library</h2>
        <input
          autoFocus={focusUnlessTouch()}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search modifier groups or modifiers…"
          className="h-11 flex-1 rounded-md border border-[var(--pos-border)] bg-[var(--pos-soft)] px-3 text-base text-[var(--pos-text)] placeholder:text-[var(--pos-muted)]"
        />
      </div>
      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        {types.map((type) => (
          <section key={type}>
            <h3 className="mb-2 text-xs font-bold tracking-wider text-[var(--pos-muted)] uppercase">{type}</h3>
            <div className="grid gap-2" style={colsStyle(theme.gridCols)}>
              {list
                .filter((t) => (t.type ?? "other") === type)
                .map((t) => (
                  <PosButton key={t.id} color={t.posColor ?? theme.folderColor} onClick={() => onPick(t.id)}>
                    <span>
                      {t.name}
                      <span className="block text-[11px] font-normal opacity-75">{t.modifiers.length} mods</span>
                    </span>
                  </PosButton>
                ))}
            </div>
          </section>
        ))}
        {list.length === 0 && <p className="text-sm text-[var(--pos-muted)]">No modifier groups match.</p>}
      </div>
      <div className="flex justify-end border-t border-[var(--pos-border)] p-3">
        <button type="button" onClick={onClose} className="min-h-[44px] rounded-md border border-[var(--pos-border)] px-5 text-sm font-semibold hover:bg-[var(--pos-soft)]">
          Close
        </button>
      </div>
    </Overlay>
  );
}
