"use client";

/** Print an order ticket: through the POS app's default printer, or the browser's print window. */
import { receiptEscPos, receiptRows, receiptText, type ReceiptOrder } from "@/lib/order/receipt";
import { inPosApp, nativePrint, type PrintResult } from "./native";

/** Never throws: the result says what happened (shown to the user as a toast). */
export async function printOrder(order: ReceiptOrder): Promise<PrintResult> {
  try {
    const rows = receiptRows(order);
    if (inPosApp()) return await nativePrint("default", receiptEscPos(rows));
    browserPrint(receiptText(rows), `Order #${order.number}`);
    return { ok: true, message: "Opened the print window" };
  } catch (e) {
    return { ok: false, message: `Couldn't print: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** Hidden iframe → print dialog (not blocked like a pop-up window, even after an await). */
function browserPrint(text: string, title: string) {
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write("<!doctype html><title></title><style>@page{margin:4mm}body{margin:0}pre{font:12px/1.35 monospace;white-space:pre}</style><pre></pre>");
  doc.close();
  doc.title = title;
  doc.querySelector("pre")!.textContent = text;
  const win = frame.contentWindow!;
  win.focus();
  win.print();
  setTimeout(() => frame.remove(), 60_000);
}
