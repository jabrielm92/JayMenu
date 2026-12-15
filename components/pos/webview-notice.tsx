"use client";

/**
 * Inside the POS app only: warns when the device's web engine (Android System WebView) is old.
 * Older engines miss newer CSS (e.g. dvh, individual transforms), which can break layouts.
 */
import { useState, useSyncExternalStore } from "react";

const MIN_CHROME = 111;
const noop = () => () => {};

function engineVersion(): number | null {
  if (typeof navigator === "undefined" || !navigator.userAgent.includes("JayMenuPOS/")) return null;
  const m = navigator.userAgent.match(/Chrome\/(\d+)/);
  return m ? Number(m[1]) : null;
}

export function WebViewNotice() {
  const version = useSyncExternalStore(noop, engineVersion, () => null);
  const [hidden, setHidden] = useState(false);
  if (hidden || version === null || version >= MIN_CHROME) return null;
  return (
    <div className="fixed inset-x-0 bottom-0 z-[100] flex items-center gap-3 bg-amber-300 px-4 py-2 text-sm text-black">
      <span className="flex-1">
        This device&apos;s web engine is old (Chrome {version}). For the best layout, open <b>Play Store</b> → update <b>Android System WebView</b> (and Chrome), then reopen JayMenu POS.
      </span>
      <button type="button" onClick={() => setHidden(true)} className="rounded bg-black/80 px-3 py-1.5 font-semibold text-white">
        OK
      </button>
    </div>
  );
}
