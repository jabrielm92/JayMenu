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
| `npm run start:prod` | `prisma migrate deploy` → add Big Demo Diner if missing (never wipes) → `next start` |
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

## Demo store

The site opens straight into **Big Demo Diner** (`/` redirects to `/stores/big-demo-diner/menu`).


- **Big Demo Diner** (`big-demo-diner`): a large Foodhub-style menu (12 categories, 72 items, 26 group modifiers; Add Cheese is shared by 25 items, Choice of Toast by 18, Choice of Meat by 15), with ~25 item-only customizations already applied. Defined in `prisma/big-demo-data.ts`.

## Login (off by default)

There is no login: anyone with the URL can view and edit the menu. To require a login, set these on Railway and redeploy:

| Variable | Value |
|---|---|
| `REQUIRE_LOGIN` | `true` |
| `NEXTAUTH_SECRET` | output of `openssl rand -base64 32` |
| `NEXTAUTH_URL` | your public URL |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | the admin login |

## Order screen (POS view)

Open **`/order`** (or **Order screen** in the editor's top bar). Built for a landscape tablet (works from 1024px wide), modeled on an old in-store POS layout:

- **Ticket** (left): item lines with modifier rows indented underneath. Modifiers always apply to the **selected** line (the last one added, or tap a line). Tap a selected line or a modifier for Edit mods / quantity / Remove.
- **Item grid**: 6 columns, saved positions with gaps allowed, and **folders** ("Cheesesteaks ▸").
- **Mod Bar** (always visible): prefixes **No · Lite · Extra · Side · 1/2 · 1/4** (armed for the next modifier tap, e.g. Lite → Mayo = "Lite Mayo"), the modifier groups pinned for the category, and **All Mods** — the searchable Modifier Library, so *any* modifier group can be applied from *any* category (saved as `source: "library"`).
- **Category bar** (always visible): 3×6, fixed positions and colors. A "mods" category (e.g. **Sandwich Mods**) shows a modifier group's modifiers as buttons.
- **Required pop-up**: adding an item with required modifier groups opens a pop-up that can't be closed until every minimum is met ("You must make N selections").
- **1/2 and 1/4** toppings are grouped under a $0 "1/2 with" line; prefix prices follow each group's rules (defaults: No/Lite $0, Extra/Side full, 1/2 half, 1/4 quarter).
- **Save order** stores the ticket (names and prices are snapshots); **Orders** shows recent ones.

The order screen uses the **draft** menu and the resolver, so per-item modifier-group changes apply there too, and editor changes show up immediately.

## POS Layout (editor) — full control of the order screen

Everything here only affects the order screen (not the customer menu), is undoable, and is kept on Publish.

- **POS Settings**: background, default item / category / folder / modifier button colors, accent (Save, Done, All Mods), button text size, category bar rows × columns, item grid columns. Default look: white background, green buttons.
- **Time slots**: named windows (e.g. Breakfast, Mon–Fri 06:00–11:00; overnight allowed). Attach them to categories, items, folders, shortcuts, Mod Bar pins and modifier groups. The order screen's **All times** switch shows everything.
- **Category bar & item grids**: drag-and-drop (mouse) or select → Move / row & column (touch); gaps allowed; colors; folders; **shortcuts** (an item from another category on this grid — same item, not a copy); **Show on order screen**; **Button name** (short label).
- **Per item**: modifier pop-up opens *always*, *only if required* (default) or *never*; on an item's modifier-group card (⋯) **Hide from order-screen pop-up**; group order (⋯ → Move up / down) = pop-up order.
- **Per modifier group** (Modifier Groups → Order screen): show in All Mods, default button color, time slots, type tag, allowed prefixes and prefix prices; each modifier's button name, color, show/hide and order.
- **Mod Bar pins** per category and for every category, each with optional time slots.
- **Pizza halves**: tickets print each topping with its position — `1st 1/2 Pepperoni`, `2nd 1/2 Mushrooms`, `3rd 1/4 Olives`. Prefix buttons appear in the modifier pop-ups (and on the Mod Bar only while a "mods" category is open).

## Public API

`GET /api/public/stores/{storeId}/menu` returns the latest **published** menu (no auth). Draft edits never appear here until you Publish. The demo store id is `big-demo-diner`.

## Architecture

- `lib/menu/resolve.ts` — pure resolution: template + item overrides → what the item offers. Every screen, the preview, publish snapshots and the API use it.
- `lib/menu/changes.ts` — the change engine. **All menu writes** go through it: one transaction, one `ChangeLog` row with before/after rows, scope handling (`item` / `items` / `all`), conflicts, detach, undo, publish.
- `app/stores/[storeId]/actions.ts` — Zod-validated, auth-checked server actions that call the engine.
- `proxy.ts` + `lib/auth/guard.ts` — every page and action requires the admin session; `/api/public/*` stays open.
