# JayMenu

A restaurant menu editor where modifier groups are **shared templates** and every item can carry its **own overrides**. Edit "Protein" on one item without touching the others, or change it once for everyone. See `JAYMENU_PLAN.md` for the full design.

## Local setup

1. Copy the env file and fill in values (generate a secret with `openssl rand -base64 32`):
   ```bash
   cp .env.example .env
   ```
2. Start Postgres (this also creates the `jaymenu_test` database used by the tests):
   ```bash
   docker compose up -d
   ```
3. Install packages, apply migrations and load the demo data:
   ```bash
   npm install
   npm run db:migrate
   npm run db:seed
   ```
4. Run the app and open http://localhost:3000. Sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD` from `.env`.
   ```bash
   npm run dev
   ```

> If your Postgres volume existed before `docker/initdb` was added, create the test DB once:
> `docker compose exec db psql -U jaymenu -c "CREATE DATABASE jaymenu_test;"`

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Generate the Prisma client and build for production |
| `npm run start:prod` | `prisma migrate deploy` → add Big Demo Diner when there are no menus at all (never wipes) → `next start` |
| `npm test` | Vitest: resolver unit tests + change-engine tests against `TEST_DATABASE_URL` (uses the small Demo Diner fixture in `test/fixtures/`) |
| `npm run db:migrate` | Create/apply migrations in development |
| `npm run db:seed` | Wipe and recreate Big Demo Diner |
| `npm run db:studio` | Prisma Studio |

## Deploy to Railway

1. **Create a project** at railway.com → *New Project* → *Deploy from GitHub repo* → pick this repo/branch.
2. **Add Postgres**: in the project, *New* → *Database* → *PostgreSQL*.
3. **Set variables** on the app service (*Variables* tab):
   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` (reference the Postgres service) |
   | `NEXTAUTH_SECRET` | output of `openssl rand -base64 32` |
   | `NEXTAUTH_URL` | your public URL, e.g. `https://jaymenu-production.up.railway.app` |
   | `ADMIN_EMAIL` | the admin login email |
   | `ADMIN_PASSWORD` | the admin password |
4. **Generate a domain**: app service → *Settings* → *Networking* → *Generate Domain*. Put that URL in `NEXTAUTH_URL` and redeploy.
5. Deploy. `railway.json` sets the build (`npm run build`) and start (`npm run start:prod`) commands. On first start the migrations run and Big Demo Diner is created. Later deploys never wipe it.

To reset the demo data on Railway, run `npm run db:seed` from a Railway shell (this wipes and recreates Big Demo Diner).

## Menus and the demo store

JayMenu holds any number of **menus**, each completely separate (items, modifier groups, order-screen layout, orders, publish history). **Menus** (`/stores`, or tap the menu name in the top bar → All menus) lists them with New menu, New menu from CSV, Rename, Duplicate (full copy to experiment on), Import / Export CSV and Delete (type the name to confirm).

The menu you opened last is this device's **selected menu**: `/` opens its editor and `/order` its order screen (the POS app starts at `/order`). Switch with the menu name in the editor's top bar, or the menu name above the ticket on the order screen.

### Online ordering (website & delivery apps)

Preview → **Online** shows the menu the way customers see it online. Set a markup % and
price rounding (in-store prices don't change). Toppings in groups that use the Mod Bar get
**Where** (whole / left half / right half) and **How much** (light / regular / extra / on the
side) right on the item, priced by the same rules as the register, and the kitchen ticket
reads like the register's ("1/2 Extra Pepperoni (L)"). Feed for the website / Foodhub:
`/api/public/stores/<menu-id>/menu?channel=online` (published version).

### CSV import / export

Menu name → **Import / Export CSV** (`/stores/{id}/import`). Two files: `items.csv` (Category, Item, Price, … Modifier Groups as `A | B`; a row with no Item gives its groups to every item in the category) and `modifiers.csv` (Group, Modifier, Price, Min, Max, In Stock, Prefixes, Only for Item for this-item-only prices or `hide`). Templates: `public/csv-templates/`. **Check files** shows problems by row and what would change (nothing saved); **Import** is one undoable change, a draft until you publish. Modes: Add & update (default, never deletes) or Replace whole menu. **Export this menu** writes the same two files.

On a fresh database the app adds **Big Demo Diner** (only when there are no menus at all).


- **Big Demo Diner** (`big-demo-diner`): a large Foodhub-style menu (12 categories, 72 items, 26 group modifiers; Add Cheese is shared by 25 items, Choice of Toast by 18, Choice of Meat by 15), with ~25 item-only customizations already applied. Defined in `prisma/big-demo-data.ts`.

## Login (off by default)

There is no login: anyone with the URL can view and edit the menu. To require a login, set these on Railway and redeploy:

| Variable | Value |
|---|---|
| `REQUIRE_LOGIN` | `true` |
| `NEXTAUTH_SECRET` | output of `openssl rand -base64 32` |
| `NEXTAUTH_URL` | your public URL |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | the admin login |

## Assign and combine modifier groups (Modifier Groups)

- **Assign** (open a group → Assign): tick whole **categories** (every item in them gets the group linked) and/or single items. It's the same shared group on every item — not copies. Items that already have it are skipped.
- **Combine** (list header → Combine): pick 2+ groups, **name** the new group, set min/max. It gets every modifier (a name in two groups is kept once), prefixes and type. Optionally assign it to categories/items and **replace** the combined groups on those items (asks to confirm; their this-item-only changes on the old groups go with them). The old groups stay in the library. One undoable change.

## Two sections: Menu Editor and Order Screen (Beta)

The header switch (also on phones, under the top bar) separates the app into:

- **Menu Editor** — the original JayMenu: Categories · Items · Modifier Groups · Modifiers and Publish. The top bar's **Order screen** button opens the register (it replaced the old customer-menu Preview button; `/stores/{id}/preview` still works). The register's **Menu Editor** link goes back to Categories.
- **Order Screen (Beta)** — the POS register and its **POS Layout** editor (bottom tabs on phones: Layout · Order screen). Order-screen settings that live inside the editor (an item's *Order screen* section, each modifier group's *Order screen* panel) carry a **Beta** badge.

Publish is shared: one publish sends menu and order-screen changes together.

## Order screen (POS view)

Open **`/order`** (or **Order screen** in the editor's top bar). Built for a landscape tablet (works from 1024px wide; on a phone it works best sideways — in portrait the ticket moves under the buttons), modeled on an old in-store POS layout:

- **Ticket** (right): lines grouped under their **category heading** (BURGERS, PIZZA…), and each line's modifiers under their **modifier group heading** ("Add Cheese:", "Condiments:") so cooks can read it at a glance — saved orders keep both. Modifiers always apply to the **selected** line (the last one added, or tap a line). Tap a selected line or a modifier for Edit mods / quantity / Remove.
- **Item grid**: 6 columns, saved positions with gaps allowed, and **folders** ("Cheesesteaks ▸").
- **Mod Bar** (always visible): prefixes **No · Lite · Extra · Side · 1/2 · 1/4** (armed for the next modifier tap, e.g. Lite → Mayo = "Lite Mayo"), the modifier groups pinned for the category, and **All Mods** — the searchable Modifier Library, so *any* modifier group can be applied from *any* category (saved as `source: "library"`).
- **Category bar** (always visible): 3×6, fixed positions and colors; under the items by default, or on top (POS Settings → **Category bar position**). A "mods" category (e.g. **Sandwich Mods**) shows a modifier group's modifiers as buttons.
- **Required pop-up**: adding an item with required modifier groups opens a pop-up that can't be closed until every minimum is met ("You must make N selections").
- **1/2 and 1/4** toppings print one per line (`1/2 Pepperoni`, `1/2 Mushrooms`); prefix prices follow each group's rules (defaults: No/Lite $0, Extra/Side full, 1/2 half, 1/4 quarter).
- **Add-ons**: a modifier applied from the Modifier Library (All Mods) that isn't one of the item's own modifier groups is tagged **add-on** on the ticket and saved orders. It uses the shared group's prices; the item's own groups use the item's values.
- **Condiments** (Ketchup, Mayo, Mustard, Salt, Pepper, Hot Sauce…, all $0 with No / Lite / Extra / Side): a shared library group pinned on **every** category's Mod Bar, plus a **Condiments** key on the category bar.
- **Save order** stores the ticket (names and prices are snapshots); **Orders** shows recent ones.

**The register rings from the published menu**, like customers and the public API, so half-finished edits never reach it. The bar above the ticket says which menu is showing ("Published menu v3 · 2 edits not published"). **Preview edits** shows the working copy (unpublished edits) for testing; **Back to published** returns. Stock (in / out of stock, item available) is always live — no publish needed to 86 something. If nothing was ever published (or the last version predates the order screen), the working copy shows with a **Publish** button.

### One model everywhere: shared → this item only

The order screen follows the same rule as the menu editor. A modifier group is shared; any item can have its own values on top, shown in **amber** with a reset, listed in **Compare with shared**, and removed automatically when they match the shared value again. Each change asks **This item only / All linked items**.

| Setting | Shared (Modifier Groups) | This item only (item → modifier group → Order screen) |
|---|---|---|
| Name, price, min/max, hide a modifier | ✓ | ✓ (hiding here removes it from the menu **and** the order screen) |
| Modifier button name, color, **On order screen** | ✓ | ✓ (order screen only; the menu keeps it) |
| Prefixes, prefix prices, group button color | ✓ | ✓ |
| Show this group in the item's pop-up | — | ✓ |
| Type, Show in All Mods, order-screen times | ✓ | — (describe the group itself) |

The three "hide" switches: **eye icon** = off this item everywhere (menu + order screen); **On order screen** = off the register only (shared or this item); **Show in this item's pop-up** = the whole group off this item's pop-up.

## POS Layout (editor) — full control of the order screen

Everything here only affects the order screen (not the customer menu) and is undoable. Like every edit it reaches the register when you **Publish** (or right away with **Preview edits**).

- **POS Settings**: background, default item / category / folder / modifier button colors, accent (Save, Done, All Mods), button text size, category bar rows × columns, item grid columns, **category bar position** (bottom or top). Default look: white background, green buttons.
- **Time slots**: named windows (e.g. Breakfast, Mon–Fri 06:00–11:00; overnight allowed). Attach them to categories, items, folders, shortcuts, Mod Bar pins and modifier groups. The order screen's **All times** switch shows everything.
- **Category bar & item grids**: drag-and-drop (mouse) or select → Move / row & column (touch); gaps allowed; colors; folders; **shortcuts** (an item from another category on this grid — same item, not a copy); **Show on order screen**; **Button name** (short label).
- **Per item** (POS Layout, or the item's **Order screen** section in Items — same controls): show, button name, times, modifier pop-up opens *always*, *only if required* (default) or *never*. Group order (⋯ → Move up / down) = pop-up order.
- **Per modifier group** (Modifier Groups → Order screen, shared; or item → modifier group → **Order screen**, per item — see the table above).
- **Mod Bar pins** per category and for every category, each with optional time slots.
- **Pizza halves**: tickets print `1/2 Pepperoni`, `1/2 Mushrooms`, `1/4 Olives` — one topping per line. Prefix buttons appear in the modifier pop-ups (and on the Mod Bar only while a "mods" category is open).

## POS app (Android, e.g. Sunmi T3)

`android/` is a small Android app (plain Java WebView, no framework) that opens JayMenu full screen — order screen and Menu Editor — and adds printing through `window.JayPOS` (`lib/pos/native.ts` on the web side; only pages from the configured server may use it).

- **Install**: open **`/pos-app`** on the device → Download APK → Install (allow "unknown apps" once). Also linked from POS Layout.
- **App settings** (**⚙ App** on the ticket, only shown inside the app): **Printers** — the built-in Sunmi printer (default) plus network printers: **Search for printers** (scans the device's /24 network for port 9100) or type an IP, then **Test print**, **Make default**, **Remove**. Also the server address and start page.
- **Printing orders**: **Save & print** on the ticket and **Print** on each order in Recent orders send the kitchen-style ticket (category + modifier-group headings, prices, total; `lib/order/receipt.ts`, ESC/POS 48 columns) to the default printer. Outside the app they open the browser's print window.
- **Build a new APK**: `npm run apk` (needs JDK 17+ and the Android SDK, `ANDROID_HOME` or `android/local.properties`), bump `versionCode`/`versionName` in `android/app/build.gradle` and `lib/pos/app-release.ts`, commit `public/downloads/jaymenu-pos.apk`. It is signed with the committed **demo** key (`android/app/demo.keystore`) so new APKs install over old ones — fine for an office demo, not for an app store.

## Public API

`GET /api/public/stores/{storeId}/menu` returns the latest **published** menu (no auth). Draft edits never appear here until you Publish. The demo store id is `big-demo-diner`.

## Architecture

- `lib/menu/resolve.ts` — pure resolution: template + item overrides → what the item offers. Every screen, the preview, publish snapshots and the API use it.
- `lib/menu/changes.ts` — the change engine. **All menu writes** go through it: one transaction, one `ChangeLog` row with before/after rows, scope handling (`item` / `items` / `all`), conflicts, detach, undo, publish.
- `app/stores/[storeId]/actions.ts` — Zod-validated, auth-checked server actions that call the engine.
- `proxy.ts` + `lib/auth/guard.ts` — every page and action requires the admin session; `/api/public/*` stays open.
