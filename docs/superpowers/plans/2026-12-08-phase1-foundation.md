# Jolt — Phase 1: Foundation (Identity, Design System, Database) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A running Next.js app with Jolt's visual identity, a tested RTL component library, and the complete PostgreSQL schema (all tables, RLS isolation, booking-overlap protection, append-only ledger, feature flags, audit log) proven by automated tests.

**Architecture:** Next.js (App Router) single project. Database lives in `supabase/migrations/*.sql`, written to run unchanged on Supabase. Locally, migrations run against the installed PostgreSQL 16 with a small `auth` shim that mimics Supabase's `auth.uid()` and the `anon`/`authenticated`/`service_role` roles, so RLS is tested for real. DB tests use Vitest + `pg`.

**Tech Stack:** Next.js 16, React 19, TypeScript (strict), Tailwind CSS v4, Radix UI primitives, lucide-react, sonner, zod, Vitest, @testing-library/react, pg, Playwright (pre-installed), PostgreSQL 16 (btree_gist, pgcrypto, citext).

**Spec:** `docs/superpowers/specs/2026-12-08-jolt-platform-design.md`

**Scope note:** The spec is 12 phases. This plan covers spec §16 steps 1 (foundation). Each later phase (homepage, auth, owner dashboard, …) gets its own plan written when this one is done, built on the interfaces produced here.

## Global Constraints

- Arabic is the default and only shipped locale: `<html lang="ar" dir="rtl">`. All UI copy in Arabic.
- Font: IBM Plex Sans Arabic, weights 400/500/600/700, via `next/font/google`.
- Colors (exact): Jolt Blue `#174BFF`, Navy `#0B1E5B`, Success `#16A36A`, Gold `#C9A24B`, Background `#F7F6F1`, White `#FFFFFF`, Text `#20212A`, Danger `#DC4545`, Warning `#E08A00`, Muted `#6B6E7B`.
- Radius: cards 16px, buttons/inputs 12px. Spacing grid 4px. Card padding 24px.
- Icons: lucide-react, stroke width 1.75.
- Money is always `bigint` halalas in DB and `number` halalas (integer) in TS. Never floats for money. Display with Latin digits: locale `ar-SA-u-nu-latn`, suffix "ر.س".
- IDs `uuid` (`gen_random_uuid()`), times `timestamptz`.
- RLS enabled on **every** table in `public`. No table is readable by `anon` except through explicit public policies/views listed in this plan.
- `ledger_entries` and `audit_logs`: no UPDATE/DELETE by any role except none (enforced by trigger).
- Logo source: `brand/jolt-logo-original.jpg` (blue rounded hexagon with white chevron-check, black geometric "Jolt" wordmark).
- Commit messages end with:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_014BEXX3SJ2YYDFb5qZ84Xtt
  ```

## Review Focus

1. **Two pending holds for the same dates** (two guests checking out simultaneously): the second insert must fail at the DB, not only in app code → test in Task 10 (`rejects overlapping pending_payment holds`).
2. **Back-to-back stays** (checkout day = next check-in day) must be allowed; ranges are `[)` → test in Task 10 (`allows back-to-back stays`).
3. **A self-registering user trying to become super_admin** via signup metadata → test in Task 7 (`signup metadata cannot grant super_admin`).
4. **Owner reading the service provider's phone/name** through any table or view → test in Task 11 (`owner cannot read provider contact`).
5. **Money rounding when splitting fees** (e.g. 7.50 SAR across 73.33%/26.67%) must sum exactly to the fee → test in Task 4 (`splitByRatio preserves total`).

---

## File Structure

```
jolt/
  brand/jolt-logo-original.jpg            (exists)
  public/brand/jolt-logo.svg              full logo
  public/brand/jolt-mark.svg              hexagon mark only
  public/brand/jolt-logo-white.svg        white version
  public/icons/icon-192.png, icon-512.png, apple-touch-icon.png
  public/sounds/jolt-alert.wav
  scripts/gen-icons.mjs                   SVG → PNG icons (sharp)
  scripts/gen-alert-sound.mjs             writes jolt-alert.wav
  scripts/db-reset.sh                     recreate local DB + apply shim + migrations
  src/app/layout.tsx                      RTL root, font, Toaster
  src/app/globals.css                     Tailwind v4 @theme tokens
  src/app/page.tsx                        placeholder home (replaced in Phase 2)
  src/app/design/page.tsx                 design-system showcase
  src/components/brand/Logo.tsx
  src/components/ui/*.tsx                 button, input, label, textarea, card, stat-card,
                                          badge, status-badge, dialog, sheet, tabs, stepper,
                                          skeleton, empty-state, error-state, toaster
  src/lib/cn.ts
  src/lib/money.ts
  src/lib/dates.ts
  src/lib/status.ts                       status → label/tone maps
  src/lib/sound/alert.ts
  src/lib/env.ts
  src/lib/supabase/{server,client,admin}.ts
  supabase/shim/auth_shim.sql             LOCAL ONLY — never deployed
  supabase/migrations/0001_identity.sql
  supabase/migrations/0002_properties.sql
  supabase/migrations/0003_bookings.sql
  supabase/migrations/0004_services.sql
  supabase/migrations/0005_finance.sql
  supabase/migrations/0006_platform.sql
  tests/unit/*.test.ts(x)
  tests/db/helpers.ts
  tests/db/*.test.ts
  vitest.config.ts  vitest.db.config.ts
  .env.example  README.md
```

---

### Task 1: Project scaffold with RTL root layout

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`, `vitest.config.ts`, `src/app/layout.tsx`, `src/app/globals.css`, `src/app/page.tsx`, `src/lib/cn.ts`, `.gitignore`, `.env.example`
- Test: `tests/unit/layout.test.tsx`

**Interfaces:**
- Produces: `cn(...classes: ClassValue[]): string` (clsx + tailwind-merge) in `src/lib/cn.ts`. Path alias `@/*` → `src/*`. Scripts: `dev`, `build`, `lint`, `test` (unit), `test:db`.

- [ ] **Step 1:** `npx create-next-app@latest . --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-npm` (accept other defaults) inside `/home/user/jolt` (keep existing `docs/`, `brand/`). Add deps: `clsx tailwind-merge lucide-react sonner zod @radix-ui/react-dialog @radix-ui/react-tabs @radix-ui/react-slot @radix-ui/react-label class-variance-authority`; dev: `vitest @vitejs/plugin-react jsdom @testing-library/react @testing-library/jest-dom pg @types/pg`.
- [ ] **Step 2: Write the failing test** `tests/unit/layout.test.tsx`:

```tsx
import RootLayout, { metadata } from "@/app/layout";
test("root layout is Arabic RTL", () => {
  const el = RootLayout({ children: null }) as React.ReactElement<{ lang: string; dir: string }>;
  expect(el.props.lang).toBe("ar");
  expect(el.props.dir).toBe("rtl");
});
test("metadata title mentions Jolt", () => {
  expect(String((metadata.title as { default: string }).default)).toContain("Jolt");
});
```
- [ ] **Step 3:** Run `npm test -- layout` → FAIL (lang missing).
- [ ] **Step 4:** Implement `layout.tsx`: `<html lang="ar" dir="rtl">`, IBM Plex Sans Arabic via `next/font/google` (`subsets: ["arabic","latin"]`, weights 400–700, CSS var `--font-plex`), `metadata.title = { default: "Jolt — إدارة حجوزات الشاليهات", template: "%s | Jolt" }`, `<Toaster />` placeholder comment until Task 5. `vitest.config.ts`: jsdom env, `@` alias, setup file importing `@testing-library/jest-dom/vitest`, include `tests/unit/**`.
- [ ] **Step 5:** `npm test -- layout` → PASS; `npm run build` → succeeds.
- [ ] **Step 6:** Commit `feat: scaffold Next.js app with Arabic RTL root layout`.

---

### Task 2: Design tokens and brand assets

**Files:**
- Modify: `src/app/globals.css`
- Create: `public/brand/jolt-logo.svg`, `public/brand/jolt-mark.svg`, `public/brand/jolt-logo-white.svg`, `scripts/gen-icons.mjs`, `public/icons/*`, `src/app/icon.svg` (copy of mark), `src/components/brand/Logo.tsx`
- Test: `tests/unit/logo.test.tsx`, `tests/unit/tokens.test.ts`

**Interfaces:**
- Produces: Tailwind color utilities `bg-jolt`, `bg-navy`, `bg-success`, `bg-gold`, `bg-canvas` (#F7F6F1), `text-ink` (#20212A), `bg-danger`, `bg-warning`, `text-muted`; radii `rounded-card` (16px), `rounded-control` (12px); shadows `shadow-soft`, `shadow-lift`.
- Produces: `<Logo variant?: "full" | "mark" | "white" ; className?: string />` — renders inline SVG with `role="img"` and `aria-label="Jolt"`.

- [ ] **Step 1: Write failing tests.** `tokens.test.ts` reads `src/app/globals.css` and asserts each exact hex from Global Constraints appears under `@theme` as `--color-jolt: #174BFF`, `--color-navy: #0B1E5B`, `--color-success: #16A36A`, `--color-gold: #C9A24B`, `--color-canvas: #F7F6F1`, `--color-ink: #20212A`, `--color-danger: #DC4545`, `--color-warning: #E08A00`, `--color-muted: #6B6E7B`. `logo.test.tsx`: `render(<Logo />)` → `getByRole("img", { name: "Jolt" })`; `render(<Logo variant="mark" />)` → the SVG contains no `<text>`/wordmark path group with `data-part="wordmark"`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Redraw the logo from `brand/jolt-logo-original.jpg` as SVG: rounded hexagon (pointy-top, corner radius ≈ 12% of width) fill `#174BFF`, white chevron-check stroke (round caps, stroke ≈ 14% of hex width) centered slightly below middle; wordmark "Jolt" as outlined paths (geometric bold sans, black `#20212A`), group `data-part="wordmark"`. Mark-only and white (all `#FFFFFF`, hexagon `#FFFFFF` with chevron in `#174BFF`) variants. Compare visually against the original with a Playwright screenshot side by side before committing.
- [ ] **Step 4:** `scripts/gen-icons.mjs` uses `sharp` (dev dep) to render `jolt-mark.svg` → `icon-192.png`, `icon-512.png`, `apple-touch-icon.png` (180, mark on white with 12% padding). Run it.
- [ ] **Step 5:** Write tokens in `globals.css` `@theme { … }` plus `--radius-card: 16px; --radius-control: 12px;` soft layered shadows; `body { background: var(--color-canvas); color: var(--color-ink); font-family: var(--font-plex) }`.
- [ ] **Step 6:** Tests → PASS. Commit `feat: brand tokens, SVG logo and app icons`.

---

### Task 3: Core UI components

**Files:**
- Create: `src/components/ui/{button,input,label,textarea,card,stat-card,badge,dialog,sheet,tabs,stepper,skeleton,empty-state,error-state,toaster}.tsx`
- Modify: `src/app/layout.tsx` (mount `<Toaster />`)
- Test: `tests/unit/ui.test.tsx`

**Interfaces:**
- Produces:
  - `Button` props: `variant: "primary" | "success" | "outline" | "ghost" | "danger"` (default primary = Jolt Blue), `size: "sm" | "md" | "lg"`, `loading?: boolean` (shows spinner, sets `disabled` and `aria-busy`), `asChild?: boolean`.
  - `Input`, `Textarea`, `Label` (Label shows red `*` when `required`). `Input` accepts `error?: string` → sets `aria-invalid` and renders message with `role="alert"`.
  - `Card`, `CardHeader`, `CardTitle`, `CardContent`, `CardFooter`.
  - `StatCard({ label: string; value: string; icon?: LucideIcon; trend?: { value: string; direction: "up" | "down" } ; loading?: boolean })`.
  - `Badge({ tone: "blue" | "green" | "gold" | "red" | "amber" | "gray"; children })`.
  - `Dialog*` and `Sheet*` (Radix Dialog; Sheet slides from the bottom on mobile, from the inline-start side on desktop).
  - `Tabs*` (Radix).
  - `Stepper({ steps: { key: string; label: string }[]; current: number; completed: string[] })` — shows "اكتمل الملف ٪N" where N = `Math.round(completed.length / steps.length * 100)`; hexagon-check icon on completed steps.
  - `Skeleton`, `EmptyState({ title; description?; action?: ReactNode; icon? })`, `ErrorState({ title?: default "حدث خطأ غير متوقع"; onRetry?: () => void })` with button "إعادة المحاولة".
  - `Toaster` (sonner, `dir="rtl"`, `position="top-center"`, success color `#16A36A`).

- [ ] **Step 1: Write failing tests:** `Button loading` → `toBeDisabled()` and `aria-busy="true"`; `Input error="مطلوب"` → `aria-invalid="true"` and `getByRole("alert")` has text "مطلوب"; `Stepper steps=4 completed=["a","b"]` shows text containing "50"; `ErrorState onRetry` click on "إعادة المحاولة" calls handler once; `EmptyState` renders title and action.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement components with `cva` variants using the tokens from Task 2 (no shadcn CLI — hand-written in shadcn style). Use logical properties (`ps-`, `pe-`, `ms-`, `me-`, `start-`, `end-`) everywhere so RTL is correct; directional icons (ChevronLeft/Right, arrows) get `rtl:-scale-x-100` where they mean "next/back".
- [ ] **Step 4:** Tests → PASS. Commit `feat: RTL UI component library`.

---

### Task 4: Money, dates and status helpers

**Files:**
- Create: `src/lib/money.ts`, `src/lib/dates.ts`, `src/lib/status.ts`, `src/components/ui/status-badge.tsx`
- Test: `tests/unit/money.test.ts`, `tests/unit/dates.test.ts`, `tests/unit/status.test.ts`

**Interfaces:**
- Produces (`money.ts`):
  - `toHalalas(sar: number | string): number` — parses "300", "300.5", "٣٠٠" (Arabic-Indic digits) → integer halalas; throws `RangeError` on negative or >2 decimals.
  - `formatSAR(halalas: number): string` → `"300 ر.س"` / `"300.50 ر.س"` (Latin digits, thousands separator `,`, decimals only if non-zero).
  - `splitByRatio(total: number, weights: number[]): number[]` — integer split, largest-remainder method, result sums exactly to `total`.
- Produces (`dates.ts`): `formatDateAr(d: Date | string): string` (e.g. "الخميس 10 ديسمبر 2026", Gregorian, Latin digits, tz `Asia/Riyadh`); `nightsBetween(checkIn: string, checkOut: string): number` (ISO dates, throws if ≤ 0).
- Produces (`status.ts`): `BOOKING_STATUS`, `ORDER_STATUS`, `PAYMENT_STATUS` maps: `{ [status]: { label: string; tone: BadgeTone } }` using the status enums of Tasks 10–12 exactly. Labels: `pending_payment` "بانتظار الدفع" amber, `pending_approval` "بانتظار الموافقة" amber, `confirmed` "مؤكد" green, `rejected` "مرفوض" red, `cancelled` "ملغي" red, `completed` "مكتمل" blue, `expired` "منتهي" gray; payments `receipt_review` "إيصال قيد التحقق" amber, `paid` "مدفوع" green, `failed` "فشل الدفع" red, `refunded` "مسترد" gray. `StatusBadge({ kind: "booking" | "order" | "payment"; status: string })`.

- [ ] **Step 1: Write failing tests:**

```ts
test("toHalalas parses Arabic digits", () => expect(toHalalas("٣٠٠")).toBe(30000));
test("toHalalas rejects 3 decimals", () => expect(() => toHalalas("1.234")).toThrow(RangeError));
test("formatSAR", () => { expect(formatSAR(30000)).toBe("300 ر.س"); expect(formatSAR(1234550)).toBe("12,345.50 ر.س"); });
test("splitByRatio preserves total", () => {
  const parts = splitByRatio(750, [7333, 2667]);
  expect(parts.reduce((a, b) => a + b, 0)).toBe(750);
  expect(parts).toEqual([550, 200]);
});
test("nightsBetween", () => expect(nightsBetween("2026-12-10", "2026-12-12")).toBe(2));
test("every booking status has a label", () => {
  for (const s of ["pending_payment","pending_approval","confirmed","rejected","cancelled","completed","expired"])
    expect(BOOKING_STATUS[s].label).toBeTruthy();
});
```
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: money, date and status helpers`.

---

### Task 5: Provider alert sound

**Files:**
- Create: `scripts/gen-alert-sound.mjs`, `public/sounds/jolt-alert.wav`, `src/lib/sound/alert.ts`
- Test: `tests/unit/alert.test.ts`

**Interfaces:**
- Produces: `ALERT_NOTES: readonly { freq: number; start: number; duration: number }[]` — three rising notes E5 659.25Hz @0s, G#5 830.61Hz @0.14s, B5 987.77Hz @0.28s, each 0.22s, sine + soft triangle overtone, quick attack, exponential decay. `createAlertLoop(src = "/sounds/jolt-alert.wav", intervalMs = 2000): { start(): Promise<void>; stop(): void }` — plays the file repeatedly via `HTMLAudioElement`; `start()` rejects with `Error("AUDIO_BLOCKED")` if autoplay is blocked (UI will show a "تفعيل الصوت" button in Phase 8).
- [ ] **Step 1: Failing tests:** `ALERT_NOTES` frequencies strictly increasing and length 3; `createAlertLoop` with a mocked `HTMLMediaElement.prototype.play` that rejects → `start()` rejects with message `AUDIO_BLOCKED`; `stop()` after `start()` calls `pause`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement `alert.ts`; `gen-alert-sound.mjs` synthesizes a 44.1kHz 16-bit mono WAV from `ALERT_NOTES` (duplicated as plain JS constants) with 0.6s total length, peak −3 dBFS. Run it. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat: Jolt provider alert sound`.

---

### Task 6: Design system showcase page

**Files:**
- Create: `src/app/design/page.tsx`
- Test: `tests/e2e/design.spec.ts` (Playwright, run with `--trace off`), `playwright.config.ts`

**Interfaces:**
- Consumes: everything from Tasks 2–5.
- Produces: route `/design` with `robots: { index: false }` showing: logo variants on white/navy, color swatches with hex labels, type scale, all button variants/sizes/loading, form fields with error, stat cards (incl. loading), every status badge, stepper, empty/error states, a dialog and a sheet trigger, a toast trigger, and a "تشغيل صوت التنبيه" button.
- [ ] **Step 1: Failing e2e test:** visit `/design` at 390×844 and 1440×900; assert `html[dir=rtl]`, heading "النظام التصميمي", 10 swatches present, no horizontal scroll (`document.documentElement.scrollWidth <= innerWidth`), no console errors; save screenshots to the scratchpad for visual review.
- [ ] **Step 2:** FAIL. **Step 3:** Build the page. **Step 4:** PASS; inspect screenshots by eye for spacing/RTL defects and fix.
- [ ] **Step 5:** Commit `feat: design system showcase page`.

---

### Task 7: Local database harness + identity schema

**Files:**
- Create: `supabase/shim/auth_shim.sql`, `scripts/db-reset.sh`, `supabase/migrations/0001_identity.sql`, `tests/db/helpers.ts`, `vitest.db.config.ts`, `tests/db/identity.test.ts`

**Interfaces:**
- `auth_shim.sql` (local only): roles `anon`, `authenticated`, `service_role` (NOLOGIN; `service_role` BYPASSRLS); schema `auth`; table `auth.users(id uuid pk default gen_random_uuid(), email text, phone text, raw_user_meta_data jsonb default '{}', created_at timestamptz default now())`; `auth.uid()` = `nullif(current_setting('request.jwt.claims', true)::jsonb->>'sub','')::uuid`; `auth.role()`. Grant usage on schemas public/auth to the three roles.
- `scripts/db-reset.sh`: starts the PG16 cluster if down, drops/creates DB `jolt_test`, enables `pgcrypto`, `btree_gist`, `citext`, applies shim then `supabase/migrations/*.sql` in order with `ON_ERROR_STOP=1`.
- `tests/db/helpers.ts` produces:
  - `db(): Promise<pg.Client>` (connects as superuser to `jolt_test`; `DATABASE_URL` env or default `postgres://postgres@localhost/jolt_test`).
  - `createUser(c, { role: "owner" | "provider"; email?: string; meta?: object }): Promise<string>` — inserts into `auth.users`, returns id.
  - `makeAdmin(c, userId): Promise<void>` — superuser-side insert into `user_roles`.
  - `as(c, userId | null, fn: () => Promise<T>): Promise<T>` — `BEGIN; SET LOCAL ROLE authenticated|anon; SET LOCAL request.jwt.claims = '{"sub": …}'`, runs fn, then `COMMIT` (or `ROLLBACK` if fn throws, rethrowing). Tests isolate by creating fresh users per test, never by rolling back.
  - `expectDenied(p: Promise<unknown>)` — asserts rejection with SQLSTATE `42501` or a RLS "violates row-level security" message.
- `0001_identity.sql` produces: enum `app_role ('super_admin','owner','provider')`; tables `roles(id smallserial, key app_role unique, name text)` seeded (مدير المنصة/صاحب الشاليه/مقدم الخدمة); `users(id uuid pk references auth.users on delete cascade, full_name text, phone text, email citext, status text check in ('active','suspended') default 'active', created_at, updated_at)`; `user_roles(user_id, role_id, pk(user_id, role_id))`; trigger `on_auth_user_created` copying name/phone/email from `raw_user_meta_data` and assigning role from `raw_user_meta_data->>'role'` **only if it is 'owner' or 'provider'** (otherwise 'owner'); `SECURITY DEFINER STABLE` functions `public.has_role(r app_role) returns boolean`, `public.is_admin() returns boolean`. RLS: users select/update own row (cannot change `status`, enforced by trigger unless `is_admin()`); admin all; `user_roles` select own, admin all, no self-insert.
- [ ] **Step 1: Failing tests** (`identity.test.ts`): `user sees only own profile` (A selects users → 1 row, its own id); `admin sees all profiles`; `signup metadata cannot grant super_admin` (create with `meta: { role: "super_admin" }` → `has_role('super_admin')` false as that user, role is owner); `user cannot suspend self or change roles` (update own status → expectDenied/exception; insert into user_roles → expectDenied); `anon sees no users` (0 rows).
- [ ] **Step 2:** `bash scripts/db-reset.sh && npm run test:db -- identity` → FAIL (no migration).
- [ ] **Step 3:** Write shim, script, migration. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(db): local harness and identity schema with RLS`.

---

### Task 8: Properties schema

**Files:** Create `supabase/migrations/0002_properties.sql`, `tests/db/properties.test.ts`

**Interfaces:**
- Produces tables exactly as spec §6 "العقارات": `cities` (seed: الرياض، جدة، مكة المكرمة، المدينة المنورة، الدمام، الخبر، الطائف، أبها، القصيم، الأحساء), `properties`, `property_images`, `amenities` (seed ~15: مسبح، مسبح أطفال، جلسة خارجية، شواية، ملعب، ألعاب أطفال، واي فاي، مطبخ مجهز، تكييف، مواقف، غرفة سائق، سماعات، شاشة عرض، إضاءة ليلية، مسطحات خضراء), `property_amenities`, `cancellation_policies` (seed one platform policy "مرنة"), `availability`, `pricing_rules`, `property_periods`.
- `properties.slug`: `citext unique`, check `^[a-z0-9]+(-[a-z0-9]+)*$`, 3–60 chars. `properties.location`: `lat double precision, lng double precision` (no PostGIS). Enums `property_type`, `booking_mode ('instant','request')`, `booking_unit ('night','period')`, `property_status ('draft','pending_review','active','suspended')`.
- Function `owns_property(p uuid) returns boolean` (SECURITY DEFINER STABLE).
- RLS: owner full CRUD on own rows (all child tables via `owns_property`); owner **cannot** change `bookings_enabled`, `license_approved_at`, `status` to `active`/`suspended` (trigger raises unless `is_admin()`); admin all; `anon`+`authenticated` may SELECT `properties`, `property_images`, `property_amenities`, `property_periods`, `pricing_rules` only where the property `status = 'active'`; `availability` never public (public availability comes from a function in Phase 6).
- [ ] **Step 1: Failing tests:** `owner B cannot read owner A draft property`; `anon reads active property but not draft`; `owner cannot enable bookings on own property` (update `bookings_enabled=true` → exception); `admin can enable bookings`; `slug rejects uppercase and spaces`; `deleting property cascades images`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. **Step 5:** Commit `feat(db): properties, pricing and availability schema`.

---

### Task 9: Shared audit + updated_at triggers (folded into 0002 consumers)

Folded into Task 13 (`audit_logs` table) and Task 7 (`updated_at` trigger function `public.touch_updated_at()` created in 0001 and attached to every table with `updated_at`). No separate task.

---

### Task 10: Bookings schema with overlap protection

**Files:** Create `supabase/migrations/0003_bookings.sql`, `tests/db/bookings.test.ts`

**Interfaces:**
- Enum `booking_status ('pending_payment','pending_approval','confirmed','rejected','cancelled','completed','expired')`.
- `bookings(id, reference text unique not null default public.gen_reference('JLT'), property_id, stay tstzrange not null check (not isempty(stay)), period_id uuid null, nights int, subtotal bigint, services_total bigint default 0, total bigint, status booking_status, payment_status text default 'unpaid', hold_expires_at timestamptz, tracking_token text unique default encode(gen_random_bytes(24),'hex'), source text check in ('web','owner_manual') default 'web', is_test boolean default false, cancellation_policy_snapshot jsonb, created_at, updated_at)` + `EXCLUDE USING gist (property_id WITH =, stay WITH &&) WHERE (status IN ('pending_payment','pending_approval','confirmed'))`.
- `gen_reference(prefix text) returns text` → prefix + '-' + 6 chars from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`.
- `booking_guests(booking_id pk/fk, name, phone, email, guests_count, notes)`, `otp_verifications(id, phone, code_hash, purpose, expires_at, attempts int default 0, consumed_at)` — no policies for anon/authenticated (service_role only).
- RLS: owner SELECT/UPDATE bookings of own properties (owner cannot change `total`, `subtotal`, `payment_status` — trigger); owner INSERT only with `source='owner_manual'`; admin all; anon none (guest access goes through server with tracking token in Phase 6).
- [ ] **Step 1: Failing tests:** `rejects overlapping confirmed bookings` (10→12 Dec confirmed, then 11→13 → SQLSTATE `23P01`); `rejects overlapping pending_payment holds`; `cancelled booking frees dates`; `allows back-to-back stays` (`[10,12)` and `[12,14)` both OK); `owner B cannot see owner A bookings`; `owner cannot edit booking total`; `reference format` matches `/^JLT-[A-HJ-NP-Z2-9]{6}$/`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. **Step 5:** Commit `feat(db): bookings with DB-level overlap protection`.

---

### Task 11: Service marketplace schema

**Files:** Create `supabase/migrations/0004_services.sql`, `tests/db/services.test.ts`

**Interfaces:**
- Tables per spec §6 "الخدمات والموردون": `service_providers`, `provider_coverage`, `service_categories` (seed 4 in order: `entertainment` ترفيه، `events` تجهيز المناسبات والحفلات، `beverage_carts` عربات المشروبات، `sweets_machines` آلات الحلويات والضيافة), `services`, `service_images`, `service_availability`, `property_services`, `service_orders`, `order_messages`.
- Enum `order_status ('pending_payment','awaiting_provider','accepted','rejected','expired','on_the_way','arrived','completed','cancelled','refunded')`. `service_orders.booking_id` **nullable** (QR orders without a booking — spec decision), `guest_name`, `guest_phone`, `property_id not null`, `payment_method ('online','cash')`, `respond_by timestamptz`, `commission_snapshot jsonb`, `tracking_token`.
- Function `is_provider_user(p uuid) returns boolean`.
- View `public_services` (security_invoker = false, owned by postgres, granted SELECT to anon/authenticated): `service id, category_id, name, description, price, rental_duration_minutes, delivery_terms, setup_terms, images[], covered city ids + delivery_fee + travel_minutes` — **no provider id, business name, phone, or location**; only `services.status='active'` and provider `status='approved'`.
- RLS: provider full CRUD on own provider row/coverage/services/images/availability; provider SELECT/UPDATE own `service_orders` (status transitions only — trigger whitelists columns `status, eta_minutes, accepted_at, completed_at`); owner manages `property_services` for own properties and SELECTs `service_orders` of own properties through view `owner_service_orders` that omits `provider_id`; owner has **no** policy on `service_providers`; admin all.
- [ ] **Step 1: Failing tests:** `owner cannot read provider contact` (owner selects `service_providers` → 0 rows; `owner_service_orders` columns exclude provider fields); `anon sees active approved services via public_services without contact columns` (assert column list); `provider B cannot read provider A orders`; `provider cannot change order total`; `order without booking is allowed`; `4 categories seeded in order`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. **Step 5:** Commit `feat(db): service marketplace schema with provider privacy`.

---

### Task 12: Finance schema with append-only ledger

**Files:** Create `supabase/migrations/0005_finance.sql`, `tests/db/finance.test.ts`

**Interfaces:**
- Tables per spec §6 "المال": `commission_rules` (check `provider_pct + owner_pct + platform_pct = 10000` — basis points; `fee_bearer jsonb` default `{"mode":"proportional"}`; seed one global rule `provider 7333 / owner 2667 / platform 0` flagged `needs_review = true`), `payments` (`gateway text check in ('bank_transfer','moyasar','manual')`, `status ('initiated','receipt_review','paid','failed','refunded','partially_refunded','disputed')`, `is_test`), `transfer_receipts(id, payment_id, file_path, extracted jsonb, checks jsonb, match_status ('unmatched','matched','rejected'), bank_txn_id text unique, reviewed_by, reviewed_at)`, `bank_statement_lines(id, txn_date, amount bigint, description, bank_txn_id unique, imported_by, matched_payment_id)`, `payment_allocations`, `commissions`, `ledger_entries(id bigserial, txn_id uuid not null, account text not null, amount bigint not null, ref_type, ref_id, memo, is_test, created_at)`, `refunds`, `disputes`, `bank_accounts` (IBAN check `^SA[0-9]{22}$`), `payouts`.
- `post_ledger(txn jsonb) returns uuid` — SECURITY DEFINER, executable by `service_role` only; input `{ entries: [{account, amount, ref_type, ref_id, memo}], is_test }`; raises `'LEDGER_UNBALANCED'` if amounts don't sum to 0 or fewer than 2 entries; all rows share one `txn_id`.
- Trigger on `ledger_entries` and (Task 13) `audit_logs`: BEFORE UPDATE OR DELETE → raise `'APPEND_ONLY'`.
- View `my_ledger` (security_invoker): entries where `account = 'owner:'||auth.uid()` or `'provider:'||<caller's provider id>` or `'cash_receivable:'||<caller's provider id>`.
- RLS: no direct SELECT on `ledger_entries` except admin; owners/providers use `my_ledger`; `bank_accounts` own rows only (insert/update own; `verification_status` admin-only via trigger); `payments`/`refunds`/`payouts` SELECT for the beneficiary, writes service_role/admin; `commission_rules` admin only.
- [ ] **Step 1: Failing tests:** `ledger rejects unbalanced txn` (`LEDGER_UNBALANCED`); `ledger rows cannot be updated or deleted even by superuser` (`APPEND_ONLY`); `authenticated cannot call post_ledger` (42501); `owner sees only own ledger lines via my_ledger`; `commission rule must sum to 10000`; `invalid IBAN rejected`; `owner cannot self-verify bank account`; `duplicate bank_txn_id on receipts rejected`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. **Step 5:** Commit `feat(db): finance schema and append-only double-entry ledger`.

---

### Task 13: Platform schema — subscriptions, notifications, flags, audit

**Files:** Create `supabase/migrations/0006_platform.sql`, `tests/db/platform.test.ts`

**Interfaces:**
- `plans` seeded: `basic` "الأساسية" 15000 halalas `{"services_marketplace": false}`, `premium` "بريميوم" 20000 `{"services_marketplace": true}`, `audience='owner'`; `subscriptions` (status enum per spec §9), `invoices` (vat bigint), `notifications`, `reviews`, `complaints`, `inquiries` (anon INSERT allowed, nothing else), `feature_flags` seeded exactly: `public_marketing=false, owner_signup=true, stay_bookings=false, online_payments=false, services_marketplace=false, provider_signup=true`, `audit_logs` (append-only trigger from Task 12).
- Generic `audit_row()` trigger (SECURITY DEFINER) writing `actor_id = auth.uid()`, action `TG_OP`, entity `TG_TABLE_NAME`, before/after jsonb; attached to `properties`, `bookings`, `feature_flags`, `commission_rules`, `payouts`, `bank_accounts`, `user_roles`, `plans`, `subscriptions`.
- `public.flag(key text) returns boolean` (SECURITY DEFINER STABLE, executable by anon) for the app to read flags.
- RLS: flags/plans readable by everyone, writable by admin only; notifications own rows (`user_id = auth.uid()`), may update only `read_at`; subscriptions/invoices own read, admin write; audit_logs admin read only.
- [ ] **Step 1: Failing tests:** `feature flags default to safe values` (the six exact values); `owner cannot change a feature flag`; `admin flag change writes audit row with before/after`; `audit_logs append-only`; `anon can submit inquiry but not read inquiries`; `user reads only own notifications`; `plans priced 15000 and 20000`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Run the full DB suite `bash scripts/db-reset.sh && npm run test:db` → all PASS. Commit `feat(db): subscriptions, notifications, flags and audit log`.

---

### Task 14: App ↔ Supabase wiring, env validation, README

**Files:** Create `src/lib/env.ts`, `src/lib/supabase/server.ts`, `src/lib/supabase/client.ts`, `src/lib/supabase/admin.ts`, `.env.example`, `README.md`; Test `tests/unit/env.test.ts`

**Interfaces:**
- `env` (zod-parsed): required `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`; server-only optional `SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY`, `JOLT_IBAN`, `JOLT_BENEFICIARY_NAME`, `MOYASAR_SECRET_KEY`, `MOYASAR_PUBLISHABLE_KEY`, `SMS_PROVIDER`, `SMS_API_KEY`, `RESEND_API_KEY`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, `APP_ENV ('development'|'production')`. Rule: if `APP_ENV=production` and `MOYASAR_SECRET_KEY` starts with `sk_test_` → throw `"TEST_KEY_IN_PRODUCTION"`; if `APP_ENV=development` and key starts with `sk_live_` → throw `"LIVE_KEY_IN_DEVELOPMENT"`. `JOLT_IBAN` if present must match `^SA[0-9]{22}$`.
- `createServerSupabase()` (@supabase/ssr, cookies), `createBrowserSupabase()`, `createAdminSupabase()` (service role; file starts with `import "server-only"`).
- [ ] **Step 1: Failing tests:** the two key-mixing rules throw the exact messages; bad IBAN throws; missing optional keys parse fine.
- [ ] **Step 2:** FAIL. **Step 3:** Implement; README lists: how to run (`npm i`, `bash scripts/db-reset.sh`, `npm test`, `npm run test:db`, `npm run dev`), how to deploy migrations to a Supabase project (`supabase db push`, never the shim), and the external-integrations table from spec §15 with what each key unlocks. **Step 4:** PASS.
- [ ] **Step 5:** `npm run lint && npm test && npm run test:db && npm run build` all green. Commit `feat: env validation, Supabase clients and README`.

---

## Self-review notes

- Spec §4 identity → Tasks 2, 3, 6. §6 every table listed → Tasks 7, 8, 10–13 (`roles`, `users`, `properties`, `property_images`, `property_amenities`, `availability`, `pricing_rules`, `bookings`, `booking_guests`, `service_providers`, `services`, `service_categories`, `property_services`, `service_orders`, `subscriptions`, `payments`, `payment_allocations`, `commissions`, `payouts`, `notifications`, `reviews`, `cancellation_policies`, `audit_logs` all present). §8.2أ bank-transfer tables → Task 12. §10 flags → Task 13. §11 sound → Task 5. Pages, flows, gateways, notifications delivery → later phase plans.
- Task 9 intentionally folded (kept the number so later references stay stable).
