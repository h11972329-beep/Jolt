# Phase 4 — Owner Dashboard & Multi-step Onboarding Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed-in owner adds a chalet through a 7-step wizard: progress bar, every step saved, and they can leave and resume. They then submit it for Jolt's review and see their properties and stats on `/owner`.

**Architecture:**
- Each wizard step is its own route `/owner/onboarding/[id]/[step]` with a Server Action that validates with zod (Arabic errors) and writes through RLS as the owner.
- Unsaved typing is kept in `localStorage` per property and step, and restored on return. Saved data lives in the existing Phase 1 tables (`properties`, `property_amenities`, `property_images`, `pricing_rules`, `property_periods`, `bank_accounts`).
- Photos are resized in the browser to WebP and uploaded straight to the `property-images` bucket (`<property id>/<uuid>.webp`), which Storage RLS already restricts to the owner.
- Migration 0011 adds the database-side gate: a property can't move to `pending_review` until the required data exists. It also adds the owner's plan choice.

**Tech Stack:** Next.js 16 (App Router, cacheComponents, Server Actions), @supabase/ssr, Supabase Storage, zod, Vitest (unit + Postgres), Playwright via Vitest.

**Spec:** `docs/superpowers/specs/2026-12-08-jolt-platform-design.md`
- §5ج: `/owner`, `/owner/onboarding`
- §6: properties tables
- §7.1: the 7 steps
- §9: plans
- §10: license number, `bookings_enabled` is admin-only
- §14: server validation

## Global Constraints
- Routes:
  - `/owner/onboarding/new` (step 1 for a new property)
  - `/owner/onboarding/[id]/[step]`, where step ∈ `details · facilities · photos · pricing · policies · plan · payments`
  - `/owner` (dashboard)
- Steps and titles, verbatim and in order:
  1. `بيانات الشاليه`
  2. `المرافق`
  3. `الصور`
  4. `الأسعار والأوقات`
  5. `السياسات`
  6. `الخطة`
  7. `المدفوعات`

  Steps 1–6 are required for submission. Step 7 is optional (§7.1: "اختيارية حتى التفعيل").
- Progress: `onboarding_progress` is `round(100 × completed required steps / 6)`. `onboarding_step` holds the furthest step saved.
- Money is entered in riyals and stored as integer halalas via `toHalalas`. Arabic and Persian digits are accepted everywhere.
- The owner can never set `status = active`, `bookings_enabled` or `license_approved_at`. The existing guards enforce this; nothing in this phase may weaken them.
- Weekend nights = Thursday and Friday (JS `getDay()` 4 and 5). They are stored as a `pricing_rules` row with `kind='weekday'` and `weekdays='{4,5}'`. The base price is `kind='base'`.
- Photos: at least 3 photos and exactly one cover to submit. Each upload is at most 5 MB after resizing (the bucket limit), WebP, longest side ≤ 2000px. A property holds at most 30 photos.
- Arabic RTL, mobile-first (360px), existing UI kit, logical CSS properties.
- Read `node_modules/next/dist/docs/` for anything about routing/forms/caching before writing it (AGENTS.md).

## Review Focus
1. **Another owner's property id in the URL or a hidden field** (`/owner/onboarding/<their id>/details`, or a forged `propertyId` posted to an action): the page renders 404 and the action changes nothing. This holds because RLS filters the row; tested in Task 1 (DB) and Task 3 (action returns `notFound`).
2. **Submitting an incomplete property straight through the API** (status → `pending_review` with no photos, price or license): the database refuses with `INCOMPLETE_<FIELD>`, even when the UI is bypassed. Tested in Task 1.
3. **Leaving mid-step and coming back** (closed tab, refresh, other device): saved steps come back from the DB, and unsaved typing on the same device comes back from `localStorage`. Tested in Task 2 (pure draft-merge) and Task 5 (E2E reload).
4. **Messy owner input:** Arabic digits in prices and counts, a Google Maps link instead of coordinates, a slug that is taken or has capitals or spaces, a huge or non-image file. Each gets a specific Arabic message or is normalised. Tested in Task 2 (unit) and Task 4 (uploader rejects non-image before upload).
5. **Duplicate cover or racing photo actions** (two quick "set cover" clicks): there is still exactly one cover. The unique partial index enforces this; `setCover` clears and sets in one RPC. Tested in Task 1.

---

### Task 1: Migration 0011 — onboarding gate, plan choice, cancellation policies

**Files:**
- Create: `supabase/migrations/0011_onboarding.sql`
- Test: `tests/db/onboarding.test.ts`

**Interfaces:**
- Produces:
  - `users.selected_plan_id uuid null references plans(id)`. A trigger allows only an active plan with `audience='owner'`; otherwise it raises `INVALID_PLAN`.
  - Function `public.set_property_cover(p_image uuid) returns void`: SECURITY INVOKER (RLS applies). In one statement it clears the other covers of that property and sets this one.
  - Trigger `guard_property_submit` (BEFORE UPDATE on properties). When status changes to `pending_review` and the caller is not trusted, it raises errcode `23514` with the first missing item of:
    - `INCOMPLETE_DETAILS` (name, city, address, description)
    - `INCOMPLETE_FACILITIES` (max_guests)
    - `INCOMPLETE_PHOTOS` (≥3 images and 1 cover)
    - `INCOMPLETE_PRICING` (a `base` rule, or ≥1 `property_periods` row when `booking_unit='period'`)
    - `INCOMPLETE_POLICIES` (cancellation_policy_id, license_number)
    - `INCOMPLETE_PLAN` (owner's `selected_plan_id`)
  - Two more platform cancellation policies (owner_id null). Copy verbatim:
    - `متوسطة`: `استرداد كامل قبل 14 يوماً، 50٪ قبل 7 أيام، لا استرداد بعدها` → `[{"days_before":14,"refund_pct":100},{"days_before":7,"refund_pct":50},{"days_before":0,"refund_pct":0}]`
    - `صارمة`: `استرداد 50٪ قبل 14 يوماً، لا استرداد بعدها` → `[{"days_before":14,"refund_pct":50},{"days_before":0,"refund_pct":0}]`
- [ ] **Step 1: Failing tests:**
  - `owner sets selected_plan_id to an owner plan; provider-audience or inactive plan → INVALID_PLAN`
  - `submit refused with INCOMPLETE_PHOTOS when only 2 images`. Build an otherwise-complete property through a fixture, `completeProperty(c, owner)`, added to `tests/db/fixtures.ts`.
  - `submit refused with INCOMPLETE_PRICING for period unit without periods`
  - `submit refused with INCOMPLETE_POLICIES without license_number`
  - `complete property moves draft → pending_review; owner still cannot set active`
  - `set_property_cover leaves exactly one cover; owner B cannot set cover on A's image (0 rows changed)`
  - `owner B cannot read or update owner A's draft property, images, pricing_rules`
  - `three platform cancellation policies are readable by anon`
- [ ] **Step 2: Run** `./scripts/db-reset.sh && npx vitest run -c vitest.db.config.ts tests/db/onboarding.test.ts` → FAIL.
- [ ] **Step 3: Implement** the migration. Pin `search_path` on new functions. Revoke EXECUTE on trigger functions from public/anon/authenticated (as 0007 did). `set_property_cover` is granted to authenticated.
- [ ] **Step 4: Run** `./scripts/db-reset.sh && npm run test:db` → all pass.
- [ ] **Step 5: Apply** to Supabase as `0011_onboarding`, then run `get_advisors security`; there should be no new finding beyond the known set. **Commit** `feat(db): onboarding submit gate, plan choice, cancellation policies`.

### Task 2: Onboarding domain logic (pure)

**Files:**
- Create: `src/lib/onboarding/steps.ts`, `src/lib/onboarding/schemas.ts`, `src/lib/onboarding/location.ts`, `src/lib/onboarding/slug.ts`, `src/lib/onboarding/draft.ts`
- Test: `tests/unit/onboarding-steps.test.ts`, `tests/unit/onboarding-schemas.test.ts`, `tests/unit/onboarding-location.test.ts`, `tests/unit/onboarding-slug.test.ts`, `tests/unit/onboarding-draft.test.ts`

**Interfaces:**
- Produces:
  - `STEPS: readonly {key: StepKey; title: string; required: boolean}[]`, with `StepKey = "details"|"facilities"|"photos"|"pricing"|"policies"|"plan"|"payments"`
  - `completedSteps(snapshot: PropertySnapshot): Set<StepKey>`
  - `progressFor(snapshot): number` (0–100)
  - `nextStep(key): StepKey | null`
  - `PropertySnapshot`: the fields `completedSteps` needs (property row + `imageCount` + `hasCover` + `hasBasePrice` + `periodCount` + `amenityCount` + `selectedPlanId` + `hasBankAccount`)
  - `parseDetails`, `parseFacilities`, `parsePricing`, `parsePolicies`, `parsePlan`, `parseBank`. Each is `(raw: Record<string, unknown>) → {ok:true,data} | {ok:false,errors: Partial<Record<field|"form", string>>}`, the same shape as `src/lib/auth/schemas.ts`.
  - `parseLocation(input: string): {lat:number; lng:number} | null`
  - `suggestSlug(name: string, rand?: () => string): string`
  - `slugError(slug: string): string | null`
  - `mergeDraft<T>(saved: T, draft: Partial<T> | null, savedAt: string, draftAt: string | null): T`. The draft wins only when it is newer than the saved `updated_at`.
- [ ] **Step 1: Failing tests.** Exact values:

  | Case | Expected |
  |---|---|
  | `progressFor` with details+facilities+photos done | `50` |
  | all 6 required done, payments not | `100` |
  | details with name `ش` | `name: "اسم الشاليه قصير جداً"` |
  | details without city | `city: "اختر المدينة"` |
  | facilities `max_guests: "٢٠"` | `20` |
  | facilities `max_guests: 0` | `max_guests: "السعة يجب أن تكون 1 على الأقل"` |
  | pricing `base_price: "٨٥٠"` | `85000` halalas; weekend empty → `null` |
  | pricing `base_price: "abc"` | `base_price: "أدخل السعر بالريال، مثل 850"` |
  | pricing `check_in "16:00"`, `check_out "12:00"`, `working_days` empty | `working_days: "اختر يوماً واحداً على الأقل"` |
  | pricing unit `period` with no periods | `periods: "أضف فترة واحدة على الأقل"` |
  | policies without license | `license_number: "أدخل رقم ترخيص وزارة السياحة"` |
  | bank `iban "sa03 8000 0000 6080 1016 7519"` | `SA0380000000608010167519` |
  | bank IBAN failing mod-97 | `iban: "رقم الآيبان غير صحيح"` |
  | bank `national_id_last4 "١٢٣٤"` | `"1234"` |
  | `parseLocation("24.7136, 46.6753")` | `{lat:24.7136,lng:46.6753}` |
  | `parseLocation("https://www.google.com/maps/place/x/@21.4858,39.1925,15z")` | `{lat:21.4858,lng:39.1925}` |
  | `parseLocation("https://maps.google.com/?q=26.42,50.08")` | `{lat:26.42,lng:50.08}` |
  | `parseLocation("91,10")` / `"hello"` | `null` |
  | `slugError("Chalet One")` | `"استخدم حروفاً إنجليزية صغيرة وأرقاماً وشرطات فقط"` |
  | `slugError("ab")` | `"الرابط قصير جداً"` |
  | `suggestSlug("شاليه الورد", () => "k7p2qx")` | `"chalet-k7p2qx"` |
  | `suggestSlug("Rose Villa", …)` | `"rose-villa"` |
  | `mergeDraft` with older draft | saved values |
- [ ] **Step 2: Run** `npx vitest run tests/unit/onboarding-*.test.ts` → FAIL. **Step 3: Implement.** **Step 4: Run** `npm test` → PASS. **Step 5: Commit** `feat: onboarding steps, validation, location and slug helpers`.

### Task 3: Onboarding data and Server Actions

**Files:**
- Create:
  - `src/lib/onboarding/data.server.ts`:
    - `loadSnapshot(id): Promise<PropertySnapshot | null>`
    - `listOwnerProperties(): Promise<OwnerPropertyRow[]>`
    - `loadReference(): Promise<{cities, amenities, policies, plans}>`, with `"use cache"` and `cacheLife("hours")` (public data)
  - `src/app/owner/onboarding/actions.ts`:
    - `createProperty(prev, form)`: step 1 for a new property. On success it redirects to `/owner/onboarding/<id>/facilities`.
    - `saveStep(id, step, prev, form)`: one action dispatching on `StepKey`. It recomputes progress, writes `onboarding_step`/`onboarding_progress`, then redirects to the next step or to `/owner/onboarding/<id>/review`.
    - `registerImage(id, path)`, `removeImage(imageId)`, `setCover(imageId)`
    - `submitForReview(id)`: maps `INCOMPLETE_*` to Arabic and links back to the step.
- Test: `tests/unit/onboarding-errors.test.ts` (`submitErrorMessage(code) → {message, step}`)

**Interfaces:**
- Consumes: Task 2's parsers, `progressFor`, `nextStep`; Task 1's `set_property_cover` and the `INCOMPLETE_*` codes.
- Produces: `StepState = {ok:boolean; errors?: Record<string,string>; values?: Record<string,string>}`.
- Rules:
  - Every action starts with `requireRole("owner")`.
  - Every write goes through the RLS client. A property id the owner can't read returns `{ok:false, errors:{form:"لم نجد هذا العقار"}}` and writes nothing.
  - `registerImage` accepts only `path` matching `^<id>/[0-9a-f-]{36}\.webp$`. It refuses past 30 images. The first image becomes the cover.
  - `removeImage` also deletes the Storage object. If the removed image was the cover, the earliest remaining image becomes the cover.
  - Pricing save replaces the property's `base`/`weekday {4,5}` rules and its periods inside one RPC-free sequence. Delete-then-insert is acceptable because RLS scopes both.
  - Slug uniqueness conflict (23505 on `properties_slug_key`) → `slug: "هذا الرابط مستخدم، جرّب غيره"`.
- [ ] **Step 1: Failing test** for `submitErrorMessage`:
  - each `INCOMPLETE_*` → Arabic message + its step key
  - unknown → `{message:"حدث خطأ غير متوقع، حاول مرة أخرى", step:null}`

  Copy: `INCOMPLETE_PHOTOS` → `أضف 3 صور على الأقل واختر صورة رئيسية`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** the data layer and actions. **Step 4: Run** `npm test && npx tsc --noEmit` → PASS. **Step 5: Commit** `feat: onboarding data layer and actions`.

### Task 4: Wizard UI

**Files:**
- Create:
  - `src/app/owner/onboarding/new/page.tsx`
  - `src/app/owner/onboarding/[id]/[step]/page.tsx` (unknown step → `notFound()`; unreadable id → `notFound()`)
  - `src/app/owner/onboarding/[id]/review/page.tsx`: checklist of steps with ✓/missing, and a submit button. After submit it shows `أرسلنا شاليهك للمراجعة، سنبلغك فور اعتماده`.
  - `src/components/onboarding/wizard-frame.tsx`: stepper with the 7 titles, `progressbar` with `aria-valuenow`, back/next.
  - `src/components/onboarding/steps/{details,facilities,photos,pricing,policies,plan,payments}-form.tsx`
  - `src/components/onboarding/use-draft.ts`: `localStorage` key `jolt:onb:<id|new>:<step>`, debounced 600 ms, cleared on successful save.
  - `src/components/onboarding/image-resize.ts`: `resizeToWebp(file, maxSide=2000, quality=0.85): Promise<Blob>`, rejecting non-`image/*` with `اختر ملف صورة` and results over 5 MB with `الصورة كبيرة جداً`.
- Rules:
  - Details: the location field accepts coordinates or a Google Maps link, with a `استخدم موقعي الحالي` button (Geolocation API).
  - Photos: multi-select upload with per-file progress. Upload through `createBrowserSupabase().storage.from("property-images").upload(path, blob, {contentType:"image/webp"})`, then `registerImage`. Each photo has a cover choice (radio) and a delete button with a confirm dialog.
  - Plan: cards from `plans` (owner audience) with prices via `formatSAR`.
  - Payments: has a `تخطّي الآن` link to the review page.
  - Every form keeps the values typed on error.
- [ ] **Step 1:** Build the pages and components. **Step 2: Run** `npx tsc --noEmit && npx eslint src --max-warnings=0 && NODE_USE_ENV_PROXY=1 npm run build` → PASS. **Step 3: Commit** `feat: owner onboarding wizard`.

### Task 5: Owner dashboard, navigation and admin queue

**Files:**
- Modify: `src/app/owner/page.tsx`, `src/components/app/app-shell.tsx` (an optional `nav` prop)
- Create:
  - `src/components/app/owner-nav.tsx`: desktop sidebar and mobile bottom bar. Items: `الرئيسية /owner`, `إضافة شاليه /owner/onboarding/new`. Later sections (`الحجوزات`, `التقويم`, `الصور`, `المشاركة`, `الأرباح`, `الإعدادات`) render as disabled items with a `قريباً` badge, never as dead links.
  - `src/lib/owner/stats.server.ts`: `ownerStats(): Promise<OwnerStats>` with `{bookingsTotal, upcoming, completed, revenue, serviceOrders, commissionsEarned, payoutsDue, occupancyPct, monthly: {month: string; count: number}[]}` for the last 6 months. Read through RLS, using `my_ledger` for earned and due amounts.
  - `src/lib/owner/occupancy.ts`: pure `occupancyPct(bookedNights, openNights)` → integer 0–100; 0 when openNights is 0.
  - `src/components/owner/monthly-chart.tsx`: an SVG bar chart. Load the `dataviz` skill before writing it.
  - `src/app/admin/page.tsx`: adds a `بانتظار المراجعة` count and a read-only list of `pending_review` properties (name, owner, city, submitted date). Approval itself is Phase 10.
- Test: `tests/unit/occupancy.test.ts`, `tests/e2e/onboarding.e2e.ts`
- Owner home:
  - No properties → EmptyState `ابدأ بإضافة شاليهك` with a button to `/owner/onboarding/new`.
  - Otherwise a card per property: name, status badge (`مسودة` / `قيد المراجعة` / `نشط` / `موقوف`), progress bar, and `أكمل التسجيل` linking to the first incomplete step. Under the cards: stat cards and the chart.
- [ ] **Step 1: Failing tests:** `occupancyPct(9, 30) = 30`, `occupancyPct(0, 0) = 0`, `occupancyPct(40, 30) = 100`.
- [ ] **Step 2:** E2E, all signed out (no live account):
  - `/owner/onboarding/new` and `/owner/onboarding/<uuid>/details` redirect to `/login?next=…`.
  - The wizard pages have no horizontal scroll at 360px. This is checked in the live walkthrough (Task 6), because the pages need a session.
- [ ] **Step 3: Implement**, then **Run** `npm test && NODE_USE_ENV_PROXY=1 npm run build && NODE_USE_ENV_PROXY=1 npm run test:e2e` → PASS. **Commit** `feat: owner dashboard, navigation and review queue`.

### Task 6: Live walkthrough + verification

- [ ] **Step 1:** Create one confirmed owner in SQL, as in Phase 3 (email `jolt-live-check@example.com`). Then script the whole wizard in Playwright at 390×844 against `next start`:
  - details with a Maps link
  - facilities with Arabic digits
  - 3 generated JPEG photos (resized to WebP), choosing the second as cover
  - pricing with a weekend price
  - policies `متوسطة` + license
  - plan `بريميوم`
  - skip payments
  - review → submit

  Reload mid-step to prove the draft restores. Check there is no horizontal scroll on every step at 360px. Screenshot each step.
- [ ] **Step 2:** In SQL, verify that the property is `pending_review`, has 3 images and 1 cover, its prices are in halalas and its progress is 100. Then delete the user (cascade) and the Storage objects under the property folder, and confirm 0 rows remain.
- [ ] **Step 3: Full verification:** `npm test`, `npm run test:db`, `npx tsc --noEmit`, `npx eslint src tests --max-warnings=0`, build, E2E. Then the final whole-branch review on opus.

## Out of scope
- Photo drag-reordering and captions, price seasons and date rules, the closed-days calendar, sharing/QR → Phase 5 (`/owner/photos`, `/owner/calendar`, `/owner/share`).
- Paying for the plan and activating the subscription → Phase 9; this phase records the choice only.
- The beneficiary-ID document upload for the bank account → Phase 9 (`/owner/settings`); this phase stores bank name, IBAN, beneficiary name and the last 4 digits of the ID, with status `pending`.
- Admin approval of the property and licence, and `bookings_enabled` → Phase 10.
- An embedded map picker (needs a maps provider decision) → Phase 10 with the admin map. This phase accepts coordinates, a Google Maps link or the device location.
