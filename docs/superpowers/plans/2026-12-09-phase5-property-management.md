# Phase 5 — Property Management Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the owner the pages to run a property after onboarding: `/owner/property` (edit data), `/owner/photos` (drag-reorder, captions, cover, preview), `/owner/calendar` (close days, weekday/season/date prices, minimum stay) and `/owner/share` (link, copy, WhatsApp, booking QR and in-chalet services QR as PNG/PDF).

**Architecture:** One SQL source of truth for the daily price (`price_calendar`), which Phase 6's booking quote will reuse. Multi-row edits (pricing replace, amenities replace, photo reorder, closing days) go through SECURITY INVOKER RPCs, so each is one transaction under RLS. Pages pick the property from `?p=<id>` (default: the owner's oldest), with a switcher when the owner has more than one. QR and print files are made in the browser: `qrcode` draws the code, a canvas lays out the Arabic card (canvas shapes Arabic), and `pdf-lib` wraps that PNG in an A5 PDF.

**Tech Stack:** Next.js 16 App Router (cacheComponents), Supabase (Postgres RLS, Storage), Zod 4, `@dnd-kit/core` + `@dnd-kit/sortable`, `qrcode`, `pdf-lib`, Vitest + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-jolt-platform-design.md` (§5ج `/owner/calendar`, `/owner/property`, `/owner/photos`, `/owner/share`; §6 العقارات; §16 step 5). Prior plan: `docs/superpowers/plans/2026-12-08-phase4-owner-onboarding.md` (deferred items #3, #4, and drafts on logout are picked up here).

## Global Constraints

- Arabic-first, RTL, mobile-first. No horizontal scroll at 360px on any new page.
- Money is integer halalas everywhere. Owners type riyals (Arabic digits and `٫` accepted).
- Every write goes through the RLS client. Multi-row changes run in one RPC (SECURITY INVOKER, pinned `search_path`).
- The week starts on Sunday (الأحد … السبت), and weekday numbers are 0–6 as stored in `working_days`.
- Dates are Gregorian and shown in Arabic with Latin digits (`ar-SA-u-nu-latn-ca-gregory`). Ranges are inclusive days.
- No fake or sample financial data. No test data left in the live project.
- Never deploy `supabase/shim/auth_shim.sql` to live.
- The QR codes encode `${siteUrl()}/c/<slug>` and `${siteUrl()}/c/<slug>/services`. Those pages arrive in Phase 6.
- Commit trailers as in earlier phases. No model ids in code or commits.

## Review Focus

1. **Closing a day that already has a booking** (pending_approval or confirmed covering that night): it is refused with `يوجد حجز في هذا اليوم`, and the calendar shows that day as booked, not closable. Tested in Task 1 (`set_closed_days` raises `DAY_BOOKED`).
2. **Overlapping seasons or special dates:** a second rule overlapping an existing one of the same kind is refused with `تتداخل مع فترة أخرى`. A season and a date rule may overlap, and the date rule wins. Tested in Task 1 (exclusion constraint) and Task 2 (message mapping).
3. **Reordering from a stale list** (a photo added or removed in another tab): the reorder is refused (`IMAGE_SET_MISMATCH`), the page refreshes, and the message is `تغيّرت الصور، أعدنا تحميلها`. Tested in Task 1.
4. **An active or pending property losing what review approved:** removing photos below 3, or saving pricing without a base price (night unit) or periods (period unit), is refused. The slug cannot change after the property leaves draft, because printed QR codes would break. Tested in Task 1 (`MIN_PHOTOS`, `INCOMPLETE_PRICING` from the RPC, `SLUG_LOCKED`).
5. **Long Arabic names on the printed card:** a 60-character name wraps to at most two lines, then ellipsis, inside the card. Checked in the Task 6 live walkthrough by screenshotting the generated PNG.

---

### Task 1: Migration 0013 — pricing calendar, transactional edits, edit gates

**Files:**
- Create: `supabase/migrations/0013_property_management.sql`
- Test: `tests/db/property-management.test.ts`

**Interfaces:**
- Produces (all `language plpgsql` or `sql`, `set search_path = public`, SECURITY INVOKER unless noted, granted to authenticated + service_role, revoked from public/anon):
  - Constraints on `pricing_rules`:
    - `season`/`date` rows need `date_from` and `date_to`. A `date` row has `date_from = date_to`.
    - `weekday` rows need a non-empty `weekdays` with values 0–6.
    - Exclusion `pricing_rules_no_overlap`: `(property_id with =, kind with =, daterange(date_from, date_to, '[]') with &&) where (kind in ('season','date'))`.
  - `property_images.caption`: `check (char_length(caption) <= 140)`.
  - `price_calendar(p_property uuid, p_from date, p_to date) returns table(day date, price bigint, source text, closed boolean, booked boolean, min_nights int)`:
    - One row per day, from `p_from` to `p_to` inclusive. Raises `RANGE_TOO_LONG` above 400 days.
    - Price precedence: `date` > `season` > `weekday` (containing `extract(dow)`) > `base`. Ties go to the higher `priority`, then the newest `created_at`. `source` is the winning kind, or null with a null price.
    - `closed`: an `availability` row exists, or the weekday is not in `working_days`.
    - `booked`: a booking with status `pending_payment|pending_approval|confirmed` whose `stay` covers that night's check-in (`day + check_in_time` in Asia/Riyadh).
    - `min_nights`: the winning season/date rule's `min_nights`, else `properties.min_nights`.
  - `set_closed_days(p_property uuid, p_days date[], p_closed boolean) returns void`:
    - Closing inserts `availability` rows (ignoring ones already there). Opening deletes them.
    - Closing a booked day raises `DAY_BOOKED` (23514) and changes nothing.
  - `save_property_pricing(p_property uuid, p_unit text, p_base bigint, p_weekend bigint, p_periods jsonb) returns void`:
    - In one transaction it replaces the `base` rule, the weekday `{4,5}` rule and all `property_periods`, and sets `booking_unit`.
    - `p_periods` is `[{name,start,end,price}]`.
    - If the property is not `draft` and the result lacks a base price (night) or periods (period), it raises `INCOMPLETE_PRICING`.
  - `set_property_amenities(p_property uuid, p_ids int[]) returns void`: replaces the set.
  - `reorder_property_images(p_property uuid, p_ids uuid[]) returns void`:
    - Sets `sort_order` to each id's index.
    - Raises `IMAGE_SET_MISMATCH` unless `p_ids` is exactly the property's image ids.
  - Trigger `guard_image_delete` (BEFORE DELETE on `property_images`): when the property still exists, is not `draft`, the caller is not trusted and fewer than 3 images would remain, it raises `MIN_PHOTOS` (23514).
  - Trigger `guard_slug_change` (BEFORE UPDATE OF slug on `properties`): when `old.status <> 'draft'` and the caller is not trusted, it raises `SLUG_LOCKED`.
- [ ] **Step 1: Failing tests** (fixtures `completeProperty`, `createProperty`, `as`):
  - `price_calendar: base everywhere; Thu/Fri weekday rule; season overrides weekday; date overrides season; min_nights from season`
  - `price_calendar marks closed (availability + non-working weekday) and booked (confirmed booking)`
  - `overlapping seasons refused (23P01); season + date overlap allowed`
  - `set_closed_days closes and reopens; closing a booked day → DAY_BOOKED and nothing inserted`
  - `save_property_pricing replaces atomically; on an active property without base → INCOMPLETE_PRICING and old rules kept`
  - `reorder_property_images reorders; a missing or extra id → IMAGE_SET_MISMATCH`
  - `deleting the 3rd-last image of a pending_review property → MIN_PHOTOS; of a draft → allowed; deleting the property cascades`
  - `slug change on pending_review → SLUG_LOCKED; on draft → allowed`
  - `owner B cannot call any of the RPCs on A's property (0 rows / not found, no change)`
- [ ] **Step 2: Run** `./scripts/db-reset.sh && npx vitest run -c vitest.db.config.ts tests/db/property-management.test.ts` → FAIL.
- [ ] **Step 3: Implement** the migration. Revoke EXECUTE on the trigger functions as in 0011.
- [ ] **Step 4: Run** `./scripts/db-reset.sh && npm run test:db` → all pass.
- [ ] **Step 5: Apply** to live as `0013_property_management` and run `get_advisors security`: there should be no new finding beyond the known set. **Commit** `feat(db): pricing calendar, transactional property edits, edit gates`.

### Task 2: Pure logic — calendar grid, share links, rule parsers, property pick

**Files:**
- Create:
  - `src/lib/calendar/month.ts`
  - `src/lib/share/links.ts`
  - `src/lib/owner/pick-property.ts`
  - `src/lib/owner/rules.ts`
- Modify: `src/lib/onboarding/errors.ts` (new codes)
- Test:
  - `tests/unit/calendar-month.test.ts`
  - `tests/unit/share-links.test.ts`
  - `tests/unit/owner-rules.test.ts`
  - `tests/unit/pick-property.test.ts`

**Interfaces:**
- Produces:
  - `monthGrid(year: number, month1: number): (string | null)[][]`: weeks Sunday→Saturday of ISO dates; padding cells are `null`. `addMonths(ym: string, n: number): string` on `"YYYY-MM"`.
  - `bookingUrl(base: string, slug: string)`, `servicesUrl(base, slug)`, `whatsappShareUrl(text: string)` → `https://wa.me/?text=<encodeURIComponent>`, and `shareText(name: string, url: string)` → `احجز في ${name} مباشرة من هنا: ${url}`.
  - `pickProperty<T extends {id: string}>(list: T[], requested: string | undefined): T | null`: returns the requested one if owned, else the first, else null.
  - Parsers (Zod, Arabic messages, same `Parsed` shape as onboarding):
    - `parseSeason({from, to, price, min_nights?})`. `from ≤ to`, span ≤ 366 days, price via `toHalalas`. Messages: `اختر تاريخ البداية`, `اختر تاريخ النهاية`, `تاريخ النهاية قبل البداية`, `الموسم أطول من سنة`, plus the price message from onboarding.
    - `parseDateRule({date, price})`.
    - `parseCaption(text)`: ≤ 140 chars, trimmed, `""` → null.
    - `parseMinNights(v)`: 1–30.
  - `submitErrorMessage` gains these codes:
    - `DAY_BOOKED` → `يوجد حجز في هذا اليوم`
    - `MIN_PHOTOS` → `يجب أن تبقى 3 صور على الأقل لشاليه قيد المراجعة أو نشط`
    - `SLUG_LOCKED` → `لا يمكن تغيير الرابط بعد إرسال الشاليه للمراجعة`
    - `IMAGE_SET_MISMATCH` → `تغيّرت الصور، أعدنا تحميلها`
    - `RANGE_TOO_LONG`
    - exclusion `23P01` → `تتداخل مع فترة أخرى`

    Expose it as `dbErrorMessage(err: {code?: string; message?: string})`.
- [ ] **Step 1: Failing tests:**
  - `monthGrid(2026, 12)`: first week is `[null, null, "2026-12-01", …]` (Dec 1 2026 is a Tuesday), and the last cell is `2026-12-31` or null.
  - `addMonths("2026-12", 1) = "2027-01"`.
  - `whatsappShareUrl` encodes Arabic and `&`.
  - `pickProperty` falls back on an unknown id.
  - The season parser:
    - rejects `to < from` and spans over 366 days
    - accepts Arabic digits for the price
  - `dbErrorMessage({code: "23P01"})` returns the overlap copy.
- [ ] **Step 2: Run** `npx vitest run tests/unit` → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS. **Step 5: Commit** `feat: calendar grid, share links and rule parsers`.

### Task 3: Data layer and actions

**Files:**
- Create:
  - `src/lib/owner/current-property.server.ts`
  - `src/app/owner/(manage)/actions.ts`
- Modify: `src/app/owner/onboarding/actions.ts`
- Test: covered by Task 1 (DB) and Task 6 (live). Run `npm test && npx tsc --noEmit`.

**Interfaces:**
- Consumes: Task 1 RPCs; Task 2 parsers and `dbErrorMessage`; Phase 4 `loadProperty`, `listOwnerProperties`, `StepState`.
- Produces:
  - `requireOwnerProperty(requested?: string): Promise<{ user; property: OnboardingProperty; all: OwnerPropertyRow[] }>`. With no properties it redirects to `/owner/onboarding/new`.
  - In onboarding actions:
    - Extract `persistStep(id, step, values, userId): Promise<StepState>`.
    - Pricing calls `save_property_pricing`; facilities calls `set_property_amenities`.
    - `saveStep` keeps its redirect.
    - New `saveSection(id, step, prev, form)` returns `{ok: true, message: "تم الحفظ"}` and stays on the page.
    - `details` refuses a slug change on a non-draft property before writing (the DB also enforces it).
  - `removeImage` maps `MIN_PHOTOS`.
  - Manage actions, each `requireRole("owner")` → `loadProperty` ownership check → RPC/update → `revalidatePath`:
    - `reorderImages(id, ids: string[])`
    - `updateCaption(id, imageId, caption)`
    - `setClosedDays(id, days: string[], closed: boolean)`
    - `addSeason(id, prev, form)`
    - `addDateRule(id, prev, form)`
    - `deleteRule(id, ruleId)` (season/date only)
    - `setMinNights(id, prev, form)`
  - `loadCalendar(id, ym: string)` uses `price_calendar` for the month grid's range, plus `listRules(id)` for seasons and date rules `{id, kind, from, to, price, minNights}`. Rules have no name column, so seasons are listed by date range only.
  - `loadShare(id)` → `{ slug, name, status, bookingsEnabled, marketplace: boolean }`. `marketplace` comes from the owner's selected plan's `services_marketplace` feature.
- [ ] **Step 1:** Implement. **Step 2: Run** `npm test && npx tsc --noEmit` → PASS. **Step 3: Commit** `feat: property management data layer and actions`.

### Task 4: `/owner/property` and `/owner/photos`

**Files:**
- Create:
  - `src/app/owner/(manage)/property/page.tsx`
  - `src/app/owner/(manage)/photos/page.tsx`
  - `src/components/owner/property-switcher.tsx`
  - `src/components/owner/photo-board.tsx`
  - `src/components/owner/photo-uploader.ts`: the upload loop moved out of `photos-manager.tsx`, shared by both
- Modify:
  - `src/components/onboarding/steps/photos-manager.tsx` (use the shared uploader)
  - step forms: accept an optional `footerLabel` / no `backHref`
  - `src/components/onboarding/steps/details-form.tsx`: `slugLocked` prop renders the slug read-only with the reason
- Add deps: `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities`.
- Rules:
  - **Property page:**
    - Tabs (`src/components/ui/tabs.tsx`): البيانات · المرافق · الأسعار الأساسية · السياسات.
    - Each tab reuses the step form with `saveSection`, button `حفظ التغييرات`, and a sonner toast `تم الحفظ`.
    - Status badge at the top.
    - A draft property shows a banner linking to the wizard's review page.
  - **Photos page:**
    - A sortable grid (pointer + touch + keyboard sensors; the keyboard announcer in Arabic). Dropping saves the new order immediately.
    - Cover star, delete with a confirm dialog, and a caption field per photo, saved on blur (max 140) with a counter.
    - Upload, as in onboarding.
    - `معاينة` opens a full-screen dialog gallery in the saved order with captions (swipe/arrow keys).
  - **Switcher:** `PropertySwitcher` renders only when the owner has more than one property. It is a `<select>` that navigates to `?p=<id>`.
- [ ] **Step 1:** Build. **Step 2: Run** `npx tsc --noEmit && npx eslint src --max-warnings=0 && NODE_USE_ENV_PROXY=1 npm run build` → PASS. **Step 3: Commit** `feat: owner property editing and photo management`.

### Task 5: `/owner/calendar`

**Files:**
- Create:
  - `src/app/owner/(manage)/calendar/page.tsx`
  - `src/components/owner/availability-calendar.tsx`
  - `src/components/owner/rules-panel.tsx`
- Rules:
  - **Month view** (`?m=YYYY-MM`, default the current month in Asia/Riyadh): prev/next, Sunday-first header.
    - Each day cell shows the day number and the price (`formatSAR` without the currency on the cell; a legend states ر.س).
    - Cell states:
      - closed: hatched, `مغلق`
      - booked: navy dot, `محجوز`, not selectable
      - past: muted, not selectable
  - **Select mode:** tapping days toggles a selection. A sticky action bar shows `إغلاق (n)` / `فتح (n)` → `setClosedDays`.
  - **Rules panel:**
    - Base and weekend price, read-only, with a link to `/owner/property` (prices tab).
    - Seasons list (range, price, min nights, delete) + `إضافة موسم` form.
    - Special dates list + `إضافة سعر ليوم محدد`.
    - Minimum nights form.
  - Errors show inline in Arabic from `dbErrorMessage`.
- [ ] **Step 1:** Build. **Step 2: Run** tsc + eslint + build → PASS. **Step 3: Commit** `feat: owner availability and pricing calendar`.

### Task 6: `/owner/share`, navigation, verification

**Files:**
- Create:
  - `src/app/owner/(manage)/share/page.tsx`
  - `src/components/owner/share-panel.tsx`
  - `src/components/owner/qr-card.ts`: `renderQrCard({title, subtitle, url, kind}): Promise<HTMLCanvasElement>`, 1240×1748 (A5 at 150 dpi), logo from `/brand/jolt-logo.svg`, the name wrapped to two lines plus ellipsis, the QR at the centre, and the URL under it
- Modify:
  - `src/components/app/owner-nav.tsx`: enable بيانات العقار, الصور, التقويم, المشاركة; the mobile bar becomes الرئيسية · التقويم · الصور · المشاركة.
  - `src/app/owner/page.tsx`: non-draft cards link to `/owner/property?p=`, `/owner/calendar?p=`, `/owner/share?p=`.
  - `src/app/(auth)/actions.ts` logout path: clears `localStorage` keys starting `jolt:onb:` client-side before signing out (form `onSubmit`).
- Add deps: `qrcode`, `@types/qrcode`, `pdf-lib`.
- Test: `tests/e2e/manage.e2e.ts` (signed-out `/owner/photos`, `/owner/calendar`, `/owner/share`, `/owner/property` → `/login?next=…`)
- Rules:
  - **Share panel:**
    - The link in an ltr box with `نسخ` (clipboard, toast `تم النسخ`) and `مشاركة عبر واتساب`.
    - Two QR cards: `رمز الحجز` and `رمز الخدمات داخل الشاليه`. Each has `تحميل PNG` and `تحميل PDF`.
    - Status rules:
      - Property not active: amber banner `الرابط يعمل بعد اعتماد الشاليه وتفعيل الحجوزات`.
      - Owner plan without the marketplace: the services card is disabled with `متاح في خطة بريميوم`.
    - `معاينة صفحة العميل` is disabled with `قريباً` (Phase 6).
- [ ] **Step 1:** Build. Run `npm test && npm run test:db && npx tsc --noEmit && npx eslint src tests --max-warnings=0 && NODE_USE_ENV_PROXY=1 npm run build && NODE_USE_ENV_PROXY=1 npm run test:e2e` → PASS. **Commit** `feat: owner share page with booking and services QR`.
- [ ] **Step 2: Live walkthrough** (a temporary SQL-created owner, as in Phase 4, at 390×844, then 360 for overflow). Steps:
  1. Onboard a property quickly through the wizard and set its status to `pending_review` by submitting.
  2. Reorder photos by drag and check the order in SQL.
  3. Add a caption.
  4. Try deleting down to 2 photos and expect the `MIN_PHOTOS` message.
  5. Close two days, add a season and a special date, and check the cell prices.
  6. Try to change the slug and expect it locked.
  7. Download the PNG and PDF, and screenshot the PNG with a 60-character name.
  8. Delete the user and the storage objects, and confirm 0 rows remain.
- [ ] **Step 3:** Final whole-branch review on opus, the rulings list, then the finishing menu.

## Out of scope

- The public booking page `/c/[slug]`, the services page, and the real customer preview → Phase 6. The QR codes point there already.
- `/owner/bookings` and `/owner/services` → Phases 6–7.
- Admin approval and `bookings_enabled` → Phase 10.
- Named seasons: there is no name column. This can be added when the booking page needs labels.
