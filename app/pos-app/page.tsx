import { DownloadIcon } from "lucide-react";
import Link from "next/link";
import { POS_APP } from "@/lib/pos/app-release";

export const metadata = { title: "POS app · JayMenu" };

/** Download page for the Android POS app (Sunmi T3). Public: it holds no menu data. */
export default function PosAppPage() {
  return (
    <main className="mx-auto max-w-2xl space-y-8 p-6 sm:p-10">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold">JayMenu POS app</h1>
        <p className="text-muted-foreground">
          For Android POS terminals like the Sunmi T3. Opens JayMenu full screen (order screen and Menu Editor) and prints to the built-in printer and network printers.
        </p>
      </header>

      <a
        href={POS_APP.file}
        download="jaymenu-pos.apk"
        className="flex items-center justify-center gap-3 rounded-xl bg-green-600 px-6 py-5 text-xl font-bold text-white shadow hover:bg-green-700"
      >
        <DownloadIcon className="size-7" /> Download APK · v{POS_APP.version}
      </a>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Install on the T3</h2>
        <ol className="list-decimal space-y-2 pl-6">
          <li>Open this page on the T3 (Chrome) and tap <b>Download APK</b>.</li>
          <li>Open the downloaded file. If Android asks, allow <b>Install unknown apps</b> for Chrome, then go back and tap <b>Install</b>.</li>
          <li>
            Open <b>JayMenu POS</b>. It starts on the order screen. <b>Menu Editor</b> on the ticket goes to the editor, all inside the app.
          </li>
          <li>
            Tap <b>⚙ App</b> (top of the ticket) → <b>Printers</b>: the built-in printer is ready (tap <b>Test print</b>). To add a Wi-Fi printer tap <b>Search for printers</b> → <b>Add</b>{" "}
            (or type its IP), then <b>Test print</b>. <b>Make default</b> picks the printer orders go to.
          </li>
        </ol>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Updating</h2>
        <p>
          Screens and features come from the server, so most updates need nothing on the T3 — just reopen the app. When a new APK version is listed here, download it and tap
          Install; it updates in place and keeps the settings.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">If something goes wrong</h2>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            <b>&quot;Can&apos;t reach JayMenu&quot;</b>: check the T3&apos;s internet, or tap <b>App settings</b> and check the address.
          </li>
          <li>
            <b>Network printer fails</b>: the T3 and the printer must be on the same network; print the printer&apos;s self-test page to confirm its IP.
          </li>
          <li>
            <b>Printing orders</b>: <b>Save &amp; print</b> on the ticket, or <b>Orders</b> → <b>Print</b> on any recent order. Both use the default printer.
          </li>
          <li>
            <b>Swipe from the screen edge</b> shows Android&apos;s buttons if you need to leave the app.
          </li>
        </ul>
      </section>

      <p className="text-sm text-muted-foreground">
        <Link href="/" className="underline">
          Open JayMenu in the browser
        </Link>
      </p>
    </main>
  );
}
