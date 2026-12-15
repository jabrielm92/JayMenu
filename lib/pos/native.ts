/**
 * Bridge to the JayMenu POS Android app (android/). In a normal browser there is no bridge and
 * every helper is a no-op / returns null, so the web app works the same everywhere.
 */
"use client";

import { useSyncExternalStore } from "react";

type Bridge = {
  info(): string;
  print(requestId: string, target: string, base64: string): void;
  testPrint(requestId: string, target: string): void;
  openSettings(): void;
};

export type PosAppPrinter = { id: string; name: string };
export type PosAppInfo = { app: string; version: string; versionCode: number; builtinPrinter: boolean; printers?: PosAppPrinter[]; defaultPrinter?: string };
/** "default" = the printer marked default in App settings; "builtin" = the Sunmi printer; or "host:port". */
export type PrintTarget = "default" | "builtin" | `${string}:${number}`;
export type PrintResult = { ok: boolean; message: string };

declare global {
  interface Window {
    JayPOS?: Bridge;
    JayPOS_onResult?: (id: string, ok: boolean, message: string) => void;
  }
}

const bridge = (): Bridge | null => (typeof window !== "undefined" && window.JayPOS ? window.JayPOS : null);

export const inPosApp = () => bridge() !== null;

export function posAppInfo(): PosAppInfo | null {
  const b = bridge();
  if (!b) return null;
  try {
    const info = JSON.parse(b.info());
    return info.app ? (info as PosAppInfo) : null;
  } catch {
    return null;
  }
}

export function openAppSettings() {
  bridge()?.openSettings();
}

const pending = new Map<string, (r: PrintResult) => void>();

function call(start: (b: Bridge, id: string) => void): Promise<PrintResult> {
  const b = bridge();
  if (!b) return Promise.resolve({ ok: false, message: "Printing needs the JayMenu POS app." });
  window.JayPOS_onResult ??= (id, ok, message) => {
    pending.get(id)?.({ ok, message });
    pending.delete(id);
  };
  const id = Math.random().toString(36).slice(2);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      resolve({ ok: false, message: "The printer didn't answer. Check it's on and has paper, then try again." });
    }, 15_000);
    pending.set(id, (r) => {
      clearTimeout(timer);
      resolve(r);
    });
    try {
      start(b, id);
    } catch (e) {
      clearTimeout(timer);
      pending.delete(id);
      resolve({ ok: false, message: `POS app error: ${e instanceof Error ? e.message : String(e)}` });
    }
  });
}

/** Send ESC/POS bytes to a printer through the app. */
export function nativePrint(target: PrintTarget, data: Uint8Array): Promise<PrintResult> {
  let s = "";
  for (const byte of data) s += String.fromCharCode(byte);
  // App 1.0 has no printer list / "default": it only knows "builtin".
  const t = target === "default" && (posAppInfo()?.versionCode ?? 1) < 2 ? "builtin" : target;
  return call((b, id) => b.print(id, t, btoa(s)));
}

/** The app's own test page. */
export function nativeTestPrint(target: PrintTarget): Promise<PrintResult> {
  return call((b, id) => b.testPrint(id, target));
}

const noop = () => () => {};
/** True only inside the POS app (false during server render, so hydration matches). */
export function useInPosApp() {
  return useSyncExternalStore(noop, inPosApp, () => false);
}
