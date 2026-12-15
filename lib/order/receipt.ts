/**
 * Order tickets for printing (pure, tested). One layout → ESC/POS bytes for receipt printers
 * (80mm = 48 characters) or plain text for the browser's print window.
 * Lines are grouped under category headings, modifiers under modifier-group headings (for cooks).
 */
import { formatCents } from "@/lib/money";
import { ordinal } from "./prefixes";
import { byCategory, byGroup } from "./ticket";

export const RECEIPT_WIDTH = 48;

export type ReceiptMod = {
  kind: string;
  name: string;
  prefix: string | null;
  priceCents: number;
  source: string;
  groupId: string | null;
  groupName?: string | null;
  parentDividerId: string | null;
  part: number | null;
};

export type ReceiptOrder = {
  storeName: string;
  number: number;
  createdAt: Date | string;
  totalCents: number;
  lines: { name: string; qty: number; unitPriceCents: number; categoryName?: string | null; modifiers: ReceiptMod[] }[];
};

/** One printed row. `size` 2 = double width + height. */
export type Row =
  | { kind: "text"; left: string; right?: string; bold?: boolean; size?: 1 | 2; center?: boolean }
  | { kind: "rule"; char?: string }
  | { kind: "feed"; lines: number };

/** Printers use a plain code page: strip accents (Jalapeños → Jalapenos) and map a few symbols. */
export function toAscii(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[×]/g, "x")
    .replace(/[–—]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...")
    .replace(/[^\x20-\x7e]/g, "?");
}

function modText(m: ReceiptMod): string {
  if (m.kind === "divider") return `${m.name} with`;
  if (m.parentDividerId || !m.prefix) return m.name;
  return `${m.part ? `${ordinal(m.part)} ` : ""}${m.prefix} ${m.name}`;
}

function when(d: Date | string): string {
  const t = new Date(d);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}`;
}

export function receiptRows(order: ReceiptOrder): Row[] {
  const rows: Row[] = [
    { kind: "text", left: order.storeName, bold: true, center: true },
    { kind: "text", left: `ORDER #${order.number}`, bold: true, size: 2, center: true },
    { kind: "text", left: when(order.createdAt), center: true },
    { kind: "rule" },
  ];
  for (const sec of byCategory(order.lines)) {
    if (sec.category) rows.push({ kind: "text", left: `-- ${sec.category.toUpperCase()} --`, bold: true });
    for (const l of sec.lines) {
      rows.push({ kind: "text", left: `${l.qty > 1 ? `${l.qty} x ` : ""}${l.name}`, right: formatCents(l.unitPriceCents * l.qty), bold: true, size: 1 });
      for (const g of byGroup(l.modifiers)) {
        if (g.name) rows.push({ kind: "text", left: `  ${g.name}:${g.source === "library" ? " (add-on)" : ""}` });
        for (const m of g.mods) {
          const indent = m.parentDividerId ? "      " : "    ";
          const tag = !g.name && m.source === "library" ? " (add-on)" : "";
          rows.push({ kind: "text", left: `${indent}${modText(m)}${tag}`, right: m.priceCents > 0 ? formatCents(m.priceCents * l.qty) : undefined });
        }
      }
    }
  }
  rows.push({ kind: "rule" }, { kind: "text", left: "TOTAL", right: formatCents(order.totalCents), bold: true, size: 2 }, { kind: "feed", lines: 1 });
  return rows;
}

/** Fit left + right into `width` columns; a long left side wraps onto following lines. */
function layout(left: string, right: string | undefined, width: number, center?: boolean): string[] {
  const out: string[] = [];
  let rest = left;
  const room = right ? width - right.length - 1 : width;
  while (rest.length > room) {
    let cut = rest.lastIndexOf(" ", room);
    if (cut <= 0) cut = room;
    out.push(rest.slice(0, cut));
    rest = "  " + rest.slice(cut).trimStart();
  }
  if (right) out.push(rest + " ".repeat(Math.max(1, width - rest.length - right.length)) + right);
  else out.push(rest);
  return center ? out.map((l) => " ".repeat(Math.max(0, Math.floor((width - l.length) / 2))) + l) : out;
}

/** Plain text (for the browser print window and tests). */
export function receiptText(rows: Row[], width = RECEIPT_WIDTH): string {
  const out: string[] = [];
  for (const r of rows) {
    if (r.kind === "rule") out.push((r.char ?? "-").repeat(width));
    else if (r.kind === "feed") for (let i = 0; i < r.lines; i++) out.push("");
    else out.push(...layout(toAscii(r.left), r.right && toAscii(r.right), r.size === 2 ? Math.floor(width / 2) : width, r.center));
  }
  return out.join("\n");
}

const ESC = 0x1b;
const GS = 0x1d;

/** ESC/POS bytes: initialise, rows, feed and cut. */
export function receiptEscPos(rows: Row[], width = RECEIPT_WIDTH): Uint8Array {
  const b: number[] = [ESC, 0x40];
  const text = (s: string) => {
    for (const ch of s) b.push(ch.charCodeAt(0) & 0x7f);
    b.push(0x0a);
  };
  for (const r of rows) {
    if (r.kind === "rule") text((r.char ?? "-").repeat(width));
    else if (r.kind === "feed") b.push(ESC, 0x64, r.lines);
    else {
      const big = r.size === 2;
      b.push(ESC, 0x61, r.center ? 1 : 0, ESC, 0x45, r.bold ? 1 : 0, GS, 0x21, big ? 0x11 : 0x00);
      // Double-size text is twice as wide: half the columns. Centering is done by the printer.
      for (const l of layout(toAscii(r.left), r.right && toAscii(r.right), big ? Math.floor(width / 2) : width)) text(l);
    }
  }
  b.push(ESC, 0x61, 0, ESC, 0x45, 0, GS, 0x21, 0x00, ESC, 0x64, 4, GS, 0x56, 66, 0);
  return Uint8Array.from(b);
}
