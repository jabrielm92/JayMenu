"use client";

/**
 * Import / Export a menu as two CSV files (items.csv + modifiers.csv, see public/csv-templates/).
 * Flow: pick both files → Check (nothing saved: problems by row + what would change) → Import (one undoable change).
 */
import { AlertTriangleIcon, CheckCircle2Icon, DownloadIcon, FileSpreadsheetIcon, UploadIcon, XCircleIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { checkImportAction, exportMenuAction, importMenuAction, type ImportCheckResult } from "@/app/stores/[storeId]/actions";
import { useConfirm } from "@/components/editor/confirm";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import type { ImportMode } from "@/lib/menu/changes";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";

type Picked = { name: string; text: string } | null;
type Check = Extract<ImportCheckResult, { ok: true }>;

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "menu";
const n = (v: number, w: string, many = `${w}s`) => `${v} ${v === 1 ? w : many}`;

export function ImportView({ storeId, storeName }: { storeId: string; storeName: string }) {
  const [items, setItems] = useState<Picked>(null);
  const [mods, setMods] = useState<Picked>(null);
  const [mode, setMode] = useState<ImportMode>("merge");
  const [check, setCheck] = useState<Check | null>(null);
  const [busy, setBusy] = useState<"check" | "import" | "export" | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const confirm = useConfirm();

  const reset = () => {
    setCheck(null);
    setDone(null);
  };

  async function runCheck() {
    if (!items) return;
    setBusy("check");
    const r = await checkImportAction({ storeId, items: items.text, modifiers: mods?.text ?? "", mode });
    setBusy(null);
    if (!r.ok) return void toast.error(r.error);
    setCheck(r);
  }

  async function runImport() {
    if (!items || !check) return;
    if (mode === "replace") {
      const ok = await confirm({
        title: `Replace the whole “${storeName}” menu?`,
        description: `Every category, item and modifier group in this menu is removed and replaced by the files. Orders, theme and time slots stay. You can undo it from Review & Publish before publishing.`,
        confirmLabel: "Replace menu",
        destructive: true,
      });
      if (!ok) return;
    }
    setBusy("import");
    const r = await importMenuAction({ storeId, items: items.text, modifiers: mods?.text ?? "", mode });
    setBusy(null);
    if (!r.ok) return void toast.error(r.error);
    toast.success(r.changeId ? "Menu imported" : "Nothing to change: the menu already matches the files");
    setDone(r.summary);
    setCheck(null);
  }

  async function runExport() {
    setBusy("export");
    const r = await exportMenuAction({ storeId });
    setBusy(null);
    if (!r.ok) return void toast.error(r.error);
    download(`${slug(r.storeName)}-items.csv`, r.items);
    setTimeout(() => download(`${slug(r.storeName)}-modifiers.csv`, r.modifiers), 400);
    if (r.notExported.length) toast.message(`Not in the CSV: ${r.notExported.join("; ")}.`, { duration: 10_000 });
  }

  const blocked = !check || check.errors.length > 0 || check.problems.length > 0;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid max-w-3xl gap-6 p-4 pb-16">
        <div>
          <h1 className="text-xl font-semibold">Import / Export</h1>
          <p className="text-sm text-muted-foreground">
            Bring a whole menu into <b>{storeName}</b> from two CSV files, or download this menu in the same format.
          </p>
        </div>

        {/* Templates & export */}
        <section className="grid gap-3 rounded-xl border p-4">
          <h2 className="font-semibold">1. Templates</h2>
          <p className="text-sm text-muted-foreground">
            Start from the templates (filled with examples), or export this menu to see your own data in the format. Open them in Excel or Google Sheets and save as CSV.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" nativeButton={false} render={<a href="/csv-templates/items.csv" download="items.csv" />}>
              <FileSpreadsheetIcon /> items.csv template
            </Button>
            <Button variant="outline" nativeButton={false} render={<a href="/csv-templates/modifiers.csv" download="modifiers.csv" />}>
              <FileSpreadsheetIcon /> modifiers.csv template
            </Button>
            <Button variant="outline" onClick={runExport} disabled={busy !== null}>
              <DownloadIcon /> {busy === "export" ? "Exporting…" : "Export this menu"}
            </Button>
          </div>
          <details className="text-sm">
            <summary className="cursor-pointer font-medium">What goes in each file?</summary>
            <div className="mt-2 grid gap-2 text-muted-foreground">
              <p>
                <b className="text-foreground">items.csv</b>, one row per item: <i>Category, Item, Price</i> (required), Description, Modifier Groups (names separated by
                <code> | </code>), Button Name, Button Color, Show on Order Screen, Time Slot, Image URL. A row with no Item is a <b>category row</b>: its modifier
                groups go on every item in that category.
              </p>
              <p>
                <b className="text-foreground">modifiers.csv</b>, one row per modifier: <i>Group, Modifier</i> (required), Price (empty = free), Min / Max (on the
                group&apos;s first row; empty Max = no limit), In Stock, Prefixes (e.g. <code>No | Lite | Extra | 1/2</code>), Only for Item. Each group is defined once
                and shared by every item that lists it.
              </p>
              <p>
                <b className="text-foreground">Only for Item</b> makes a row a “this item only” change: a different price for that item, or <code>hide</code> to hide
                the modifier on it. Write <code>Category &gt; Item</code> if two categories have an item with the same name.
              </p>
            </div>
          </details>
        </section>

        {/* Import */}
        <section className="grid gap-4 rounded-xl border p-4">
          <h2 className="font-semibold">2. Import</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <FilePick label="items.csv" value={items} onPick={(f) => (setItems(f), reset())} />
            <FilePick label="modifiers.csv" value={mods} onPick={(f) => (setMods(f), reset())} optional />
          </div>
          <RadioGroup value={mode} onValueChange={(v) => (setMode(v as ImportMode), reset())} className="grid gap-2">
            <label className="flex cursor-pointer items-start gap-2 rounded-md border p-3 text-sm">
              <RadioGroupItem value="merge" className="mt-0.5" />
              <span>
                <b>Add &amp; update</b> (recommended)
                <span className="block text-muted-foreground">Adds new categories, items and groups; updates the ones with the same name. Nothing is deleted.</span>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-2 rounded-md border p-3 text-sm">
              <RadioGroupItem value="replace" className="mt-0.5" />
              <span>
                <b>Replace whole menu</b>
                <span className="block text-muted-foreground">Removes every category, item and modifier group in this menu first, so it matches the files exactly.</span>
              </span>
            </label>
          </RadioGroup>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={runCheck} disabled={!items || busy !== null}>
              {busy === "check" ? "Checking…" : "Check files"}
            </Button>
            <Button onClick={runImport} disabled={blocked || busy !== null}>
              <UploadIcon /> {busy === "import" ? "Importing…" : mode === "replace" ? "Replace menu" : "Import"}
            </Button>
            {!check && items && <span className="text-xs text-muted-foreground">Check the files first. Nothing is saved until you tap Import.</span>}
          </div>

          {done && (
            <div className="grid gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
              <p className="flex items-start gap-2">
                <CheckCircle2Icon className="mt-0.5 size-4 shrink-0" /> {done}
              </p>
              <p>It&apos;s a draft until you publish; Undo puts the menu back the way it was.</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" nativeButton={false} render={<Link href={`/stores/${storeId}/menu`} />}>
                  Open the menu
                </Button>
                <Button size="sm" variant="outline" nativeButton={false} render={<Link href={`/stores/${storeId}/publish`} />}>
                  Review &amp; Publish
                </Button>
                <Button size="sm" variant="outline" nativeButton={false} render={<Link href={`/order/${storeId}?preview=1`} />}>
                  Preview on the order screen
                </Button>
              </div>
            </div>
          )}

          {check && <CheckReport check={check} mode={mode} />}
        </section>
      </div>
    </div>
  );
}

function FilePick({ label, value, onPick, optional }: { label: string; value: Picked; onPick: (f: Picked) => void; optional?: boolean }) {
  return (
    <div className="grid gap-1.5">
      <Label>
        {label} {optional && <span className="font-normal text-muted-foreground">(only if items use modifier groups)</span>}
      </Label>
      <label className={cn("flex cursor-pointer items-center gap-2 rounded-md border border-dashed p-3 text-sm hover:bg-muted", value && "border-solid")}>
        <FileSpreadsheetIcon className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate">{value ? value.name : "Choose file…"}</span>
        <input
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            if (f.size > 2_000_000) return void toast.error(`${f.name} is too big (2 MB max).`);
            onPick({ name: f.name, text: await f.text() });
          }}
        />
      </label>
    </div>
  );
}

function CheckReport({ check, mode }: { check: Check; mode: ImportMode }) {
  const { errors, warnings, problems, notes, stats, plan } = check;
  const failed = errors.length > 0 || problems.length > 0;
  return (
    <div className="grid gap-3">
      {failed ? (
        <div className="grid gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:bg-red-950/40 dark:text-red-200">
          <p className="flex items-center gap-2 font-semibold">
            <XCircleIcon className="size-4" /> Fix {n(errors.length + problems.length, "problem")} and check again. Nothing was saved.
          </p>
          <ul className="grid gap-1">
            {errors.map((e, i) => (
              <li key={i}>
                <span className="font-mono text-xs">
                  {e.file}.csv{e.row ? ` row ${e.row}` : ""}
                </span>{" "}
                — {e.message}
              </li>
            ))}
            {problems.map((p, i) => (
              <li key={`p${i}`}>{p}</li>
            ))}
          </ul>
        </div>
      ) : (
        stats && (
          <div className="grid gap-1 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
            <p className="flex items-center gap-2 font-semibold">
              <CheckCircle2Icon className="size-4" /> Files look good. Importing will:
            </p>
            <ul className="ml-6 list-disc">
              {stats.removed && (
                <li>
                  first remove {n(stats.removed.categories, "category", "categories")}, {n(stats.removed.items, "item")} and {n(stats.removed.groups, "modifier group")}
                </li>
              )}
              <li>
                add {n(stats.categories.added, "category", "categories")}
                {stats.categories.existing ? ` (and use ${stats.categories.existing} existing)` : ""}
              </li>
              <li>
                add {n(stats.items.added, "item")}
                {stats.items.updated ? `, update ${stats.items.updated}` : ""}
              </li>
              <li>
                add {n(stats.groups.added, "modifier group")} ({n(stats.modifiers.added, "modifier")})
                {stats.groups.updated ? `, update ${stats.groups.updated} (${n(stats.modifiers.updated, "modifier")} changed)` : ""}
              </li>
              <li>link {n(stats.links, "modifier group")} to items</li>
              {stats.overrides > 0 && <li>set {n(stats.overrides, "this-item-only change")}</li>}
              {stats.timeSlots > 0 && <li>add {n(stats.timeSlots, "time slot")} (all day; set the hours in POS Layout)</li>}
            </ul>
            {mode === "merge" && stats.items.updated + stats.groups.updated > 0 && (
              <p className="text-xs">Updates change the shared values, so every item using a changed group sees it.</p>
            )}
          </div>
        )
      )}
      {warnings.length + notes.length > 0 && (
        <div className="grid gap-1 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <p className="flex items-center gap-2 font-semibold">
            <AlertTriangleIcon className="size-4" /> Worth a look (won&apos;t stop the import)
          </p>
          <ul className="ml-6 list-disc">
            {warnings.map((w, i) => (
              <li key={i}>{w.message}</li>
            ))}
            {notes.map((w, i) => (
              <li key={`n${i}`}>{w}</li>
            ))}
          </ul>
        </div>
      )}
      {plan.categories.length > 0 && (
        <details className="rounded-lg border p-3 text-sm" open={!failed}>
          <summary className="cursor-pointer font-medium">What&apos;s in the files</summary>
          <div className="mt-2 grid gap-3">
            {plan.categories.map((c) => (
              <div key={c.name}>
                <p className="font-semibold">{c.name}</p>
                <ul className="divide-y">
                  {c.items.map((i) => (
                    <li key={i.name} className="flex gap-3 py-1">
                      <span className="flex-1">{i.name}</span>
                      <span className="hidden max-w-[50%] truncate text-xs text-muted-foreground sm:inline">{i.groups.join(", ")}</span>
                      <span className="tabular-nums">{formatCents(i.priceCents)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
