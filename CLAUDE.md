# JayMenu — Claude Code Rules

`JAYMENU_PLAN.md` is the source of truth. Build in the order of its Section 9, one step at a time.

## Rules (from JAYMENU_PLAN.md Section 10)

1. Money is **integer cents** everywhere. Format only in the UI.
2. **All menu writes go through `lib/menu/changes.ts`.** No direct Prisma writes from components or routes.
3. **All reads that show menu data go through `lib/menu/resolve.ts`.**
4. A "This item only" change must **never** modify `ModifierGroup` or `Modifier` rows.
5. Stock status (`inStock`) is global; hiding is per item. Don't mix them.
6. Every change writes one `ChangeLog` row with a clear human summary.
7. Delete overrides that equal the template value.
8. Destructive actions (delete template modifier/group/item/category) need a confirm dialog.
9. Keep components small; server actions in `app/**/actions.ts`; Zod-validate all inputs.
10. Finish one build step at a time and report what to check.

## Project notes

- Prisma 7: the connection URL is in `prisma.config.ts` (not the schema). The client is generated to `lib/generated/prisma` (gitignored; `npm install` runs `prisma generate`).
- Next.js 16: see `AGENTS.md` — read `node_modules/next/dist/docs/` before using unfamiliar APIs. Cache Components is on: pages that read the DB wrap their content in `<Suspense>` and call `await connection()`.
- shadcn/ui uses the Base UI flavour: compose with the `render` prop (not `asChild`).
- Auth: login is OFF unless `REQUIRE_LOGIN=true` (owner's choice). Keep calling `requireAdmin()` (lib/auth/guard.ts) at the top of every page content component and server action so it works when turned on. `/api/public/*` always stays open.
- Multiple menus (= stores). Menus page `/stores` (create / rename / duplicate / delete → `createStore` / `renameStore` / `duplicateStore` / `deleteStore` in `lib/menu/changes.ts`; only rename writes a ChangeLog). The selected menu is a cookie (`lib/menu/selected.ts`, set in proxy.ts, prefetches ignored); `/` (app/route.ts) and `/order` (app/order/route.ts) open it. Top-bar `MenuSwitcher`, register `MenuPicker`. Big Demo Diner (`prisma/big-demo-data.ts`) is seeded only on an empty database. Demo Diner exists only as a test fixture (`test/fixtures/demo-diner.ts`); its id `demo-diner` is reserved.
- CSV import / export: `lib/menu/csv.ts` (pure, tested: parse both files → `MenuPlan` + row-numbered errors; `exportMenuCsv`) → `previewImport` (dry run, rolled back) / `importMenu` (one ChangeLog, undoable; modes merge = add & update, replace) in `lib/menu/changes.ts`. Page `/stores/[storeId]/import`; templates in `public/csv-templates/`. Missing time slots named in the file are added as all-day.
- Order screen (POS): `/order/[storeId]`. Ticket logic is pure in `lib/order/ticket.ts` (tested); prefix price rules in `lib/order/prefixes.ts`; grid placement in `lib/menu/layout.ts`. Attached groups go through the resolver (`components/pos/pos-model.ts`), library groups use the shared group. Orders are saved by `lib/order/orders.ts` (not menu edits, so no ChangeLog). Layout/pins/prefix settings ARE menu edits → `lib/menu/changes.ts`.
- Order-screen customization: settings JSON on Store (`lib/order/settings.ts`, theme via CSS vars in `components/pos/theme.tsx`); time slots (`lib/order/timeslots.ts`, ids stored in `timeSlotIds[]` arrays); `posHidden`/`posName`/`posColor`/`posPopup` fields; `GridShortcut`. All edited through `lib/menu/changes.ts`.
- Order screen = same shared → this-item-only model as the editor: per-item order-screen values live on `ModifierOverride` (posName/posColor/posHiddenOverride) and `ItemGroupLink` (prefixes / prefixPriceRules / posColor overrides); the resolver returns effective values + `posOverridden`. `setModifierPos` / `setGroupPosSettings` take a Scope like `setModifierField`.
- The register (`/order`) reads the latest PUBLISHED snapshot (`getOrderScreenData` in `lib/order/pos-data.ts`, rebuilt via `storeInputFromRaw`), stock live; `?preview=1` = working copy. POS Layout and the editors always use the draft.
- Tickets/saved orders carry `categoryName` (OrderLine) and `groupName` (OrderLineModifier) for kitchen headings (`byCategory` / `byGroup` in `lib/order/ticket.ts`). Halves are plain `1/2 X` (no 1st/2nd).
- `assignGroup` (items + whole categories) and `combineGroups` (new named group, optional replace) live in `lib/menu/changes.ts`; UI in `components/groups/{assign-targets,assign-group-dialog,combine-groups-dialog}.tsx`.
- `prisma/bootstrap.ts` runs `applyPosSetup` on every production start: it only fills empty POS fields / missing demo categories, never overwrites edits (pins: all on first run, later only for groups it just created — e.g. Condiments).
- POS app: `android/` (Java WebView + `JsBridge` → `window.JayPOS`: info (printers + default) / print(base64 ESC/POS to default|builtin|host:port) / testPrint / openSettings; results via `window.JayPOS_onResult`). Printer list, search and default live on the device (`Prefs`). Tickets: `lib/order/receipt.ts` (pure, tested) → `lib/pos/print.ts`. Web helpers in `lib/pos/native.ts`. APK served from `public/downloads/` (`npm run apk`), download page `/pos-app` (open in proxy.ts).
- Full-height layouts use `h-[calc(var(--dvh)*100)]` (not `h-dvh`): `--dvh` is 1dvh where supported, else 1vh — older Android WebViews (Sunmi T3) don't know dvh. `WebViewNotice` (root layout) warns in the POS app when the engine is < Chrome 111.
- Old-WebView safe: dialogs are centered by a flex wrapper (no translate); `@supports not (translate: 0)` in globals.css maps translate-* to transform; on touch screens dialogs don't auto-focus fields (`lib/touch.ts`) and `KeyboardDismiss` blurs a field when you tap outside it.
- Tests: `npm test` needs Postgres with the `jaymenu_test` database (`TEST_DATABASE_URL`).

@AGENTS.md
- Online ordering (website / delivery apps): `lib/order/online.ts` (pure, tested) turns the resolved menu into an `OnlineMenu` — markup % + rounding (`Store.onlineSettings`, edited via `setOnlineSettings` in `lib/menu/changes.ts`), and each topping in a Mod Bar group gets Where (whole / left / right half, from "1/2") and How much (light / regular / extra / side) with prices from the group's prefix rules; `ticketWording` gives the kitchen line ("1/2 Extra Pepperoni (L)"). Read via `getOnlineMenu` (queries.ts); Preview page `?ch=online`; feed `/api/public/stores/[id]/menu?channel=online` (published).
