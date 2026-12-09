# Phase 7 — Service Providers, Services, Provider Dashboard and PWA Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A service provider who signed up at `/signup/provider` finishes onboarding at `/provider/onboarding`:
- business details
- cities covered, with a delivery fee and travel time for each
- accepted payment methods
- services, with photos, price, duration, terms and weekly availability
- an optional bank account

They then send it for review. A Jolt admin approves or returns the provider and each service from `/admin`. A premium owner chooses, at `/owner/services`, which approved services covering their chalet's city appear on their page. The owner and provider dashboards install as a PWA (manifest, icons, splash, offline fallback, install prompt).

**Architecture:**
- **Provider edits:** they go through the provider's own RLS session, which already exists from 0004. New rules sit in guard triggers and a few `SECURITY DEFINER` RPCs that check the caller themselves:
  - `submit_provider`, with a completeness gate mirrored in TypeScript
  - `admin_review_provider` and `admin_review_service`
  - `services_for_property`, the owner's catalog, without provider identity
- **Owner choices:** written to `property_services` under RLS. A guard trigger refuses services that are not active, not in the chalet's city, or chosen by a non-premium owner.
- **Service photos:** go to a new public bucket `service-images/<service uuid>/<file>`, using the same pattern and client-side resize as property photos.
- **PWA:** two manifests served by route handlers outside the protected paths. One hand-written service worker (`public/sw.js`) caches visited dashboard pages and the offline page. Push notifications and orders are out of scope (Phases 11 and 8).

**Tech Stack:** Next.js 16 App Router (cacheComponents, Server Actions, `useActionState`), Supabase Postgres (RLS, Storage), Zod 4, Vitest + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-jolt-platform-design.md`. Relevant sections:
- §5هـ (`/provider/onboarding`, `/provider`, `/provider/services`, `/provider/settings`)
- §5ج (`/owner/services`: premium only, services available in the owner's city)
- §6 الخدمات والموردون, and the RLS rows for المورد / المالك / العامة
- §7.4 (provider flow: business → coverage → services → bank → admin review → install the PWA)
- §9 (basic plan: no services marketplace)
- §10 (`provider_signup`, `services_marketplace`)
- §13 PWA
- §16 step 7

## Global Constraints

- **Layout and language:** Arabic-first, RTL, mobile-first. No horizontal scroll at 360px on any new page. Latin digits. Arabic-Indic digits typed by users are accepted (`toLatinDigits`).
- **Money:** integer halalas in the DB. Riyal input is parsed with the existing `money()` helper from `src/lib/onboarding/schemas.ts`.
- **Provider identity:** business name, CR number, contact phone and location are readable only by the provider and admins. The owner catalog and `public_services` never include them.
- **Admin only:** provider `status`, service `status = 'active'`, `review_note`, `submitted_at`. These are enforced in triggers, not only in the UI.
- **Out of scope:**
  - Orders, the 15-minute countdown and the sound alert (Phase 8).
  - Earnings and payouts (Phase 9).
  - Web Push and VAPID (Phase 11).
  - Showing services on `/c/[slug]` to guests (Phase 8, with ordering).
- **Coming-soon links:** the nav shows «الطلبات» and «الأرباح» disabled with «قريباً».
- **Data hygiene:** no sample data live. Walkthrough data is deleted afterwards.
- **Shim:** never deploy `supabase/shim/auth_shim.sql` to live.
- **Commits:** standard trailers; no model ids.

## Review Focus

1. **A provider tries to publish their own service or approve themselves over REST:**
   - Setting `services.status='active'`, `service_providers.status`, `review_note` or `submitted_at` directly fails with `ADMIN_ONLY_FIELD`.
   - Editing the name, description or category of an active service sends it back to `pending_review`.
   - Tested in Task 1.
2. **One provider reaches another's data:**
   - Coverage, services, images, availability, bank account and storage objects of another provider are invisible and unwritable.
   - The owner catalog exposes no provider name, phone or location.
   - Tested in Task 1.
3. **An owner shows a service they should not:**
   - Refused when the owner is on the basic plan (`PLAN_REQUIRED`).
   - Refused when the service is not active (`SERVICE_UNAVAILABLE`).
   - Refused when the provider does not cover the chalet's city (`NOT_IN_CITY`).
   - Refused for someone else's chalet (RLS).
   - Tested in Task 1.
4. **Submitting an incomplete provider:** `submit_provider` raises `INCOMPLETE` when any of these is missing:
   - business name
   - mobile number
   - base city
   - at least one coverage city
   - at least one payment method
   - at least one service with at least one image

   The UI's progress mirrors the same rules (`providerCompleted`). Tested in Tasks 1 and 2.
5. **The offline or installed app does not leak another user's pages:**
   - The service worker caches only same-origin GET navigations under `/owner` and `/provider`, plus `/offline`.
   - It never caches `/api`, server-action POSTs or `/admin`.
   - Logging out clears the cache.
   - Tested in Task 7.

---

### Task 1: Migration 0017 — provider review, service rules, owner catalog, service images

**Files:**
- Create: `supabase/migrations/0017_providers.sql`
- Test: `tests/db/providers.test.ts`, using `as`, `createUser`, `makeAdmin` and `expectError` from `tests/db/helpers.ts`. Add `completeProvider(c, userId) → providerId` to `tests/db/fixtures.ts`.

**Interfaces — Produces:**

- **Columns on `service_providers`:**
  - `submitted_at timestamptz` (null means draft)
  - `review_note text`
  - `description text check (length <= 500)`
  - The guard (`guard_provider_admin_fields`, replaced) makes `status`, `user_id`, `submitted_at` and `review_note` admin-only. Trusted callers are `is_trusted_caller()` or `current_user not in ('anon','authenticated')`, the same rule as 0015.
- **Columns on `services`:**
  - `review_note text`
  - Constraints: `name` 2–80 characters; `description <= 1000`; `price` between 0 and 10,000,000 halalas.
  - The guard (`guard_service_admin_fields`, replaced), for untrusted callers:
    - INSERT requires `status = 'pending_review'`.
    - `review_note` is admin-only.
    - Setting status to `active` is refused.
    - `provider_id` is immutable.
    - Moving `inactive → pending_review` (resubmit) is allowed.
    - When `name`, `description` or `category_id` change on an `active` row, status is set to `pending_review`.
- **Bucket `service-images`:**
  - public; limited to webp, jpeg, png and avif; 5 MB.
  - No anon SELECT policy.
  - Insert, update, delete and select through `can_write_service_object(name text) returns boolean`: DEFINER. The folder must be a uuid of a service whose provider is `my_provider_id()`, or the caller is an admin. Its shape is copied from `can_write_property_object`.
  - Guarded by `if to_regclass('storage.objects') is not null`.
- **`provider_completion(p uuid) returns jsonb`** (DEFINER; executable by authenticated only; returns null unless `is_provider_user(p)` or admin). It returns:
  - `{business, coverage, payments, services, bank}` as booleans.
  - **`business`:** `business_name` has 2–80 characters, `contact_phone` matches `^05[0-9]{8}$`, and `base_city_id` is not null.
  - **`coverage`:** at least one `provider_coverage` row.
  - **`payments`:** `accepts_cash or accepts_online`.
  - **`services`:** at least one service that is not `inactive` and has at least one `service_images` row.
  - **`bank`:** a `bank_accounts` row exists with `holder_type='provider'` and `holder_id=p`. It is optional.
- **`submit_provider() returns void`** (DEFINER; authenticated). For the caller's provider (`my_provider_id()`):
  - If there is none, it raises `NOT_FOUND`.
  - If any required part (all but bank) is false, it raises `INCOMPLETE` (23514).
  - Otherwise it sets `submitted_at = now()` and `review_note = null`.
  - It inserts one `notifications` row (`type 'provider_submitted'`, `channel 'in_app'`, `user_id` null, payload `{provider_id}`) for the admin outbox.
  - Submitting again while pending only refreshes `submitted_at`.
- **`admin_review_provider(p_provider uuid, p_decision text, p_note text) returns void`** (DEFINER; authenticated; non-admins get `NOT_FOUND`):

  | Decision | Allowed when | Result |
  |---|---|---|
  | `approve` | status is `pending` and `submitted_at` is not null | `status='approved'`, note null |
  | `return` | status is `pending` | `submitted_at=null`, `review_note=p_note` (required, 3–500 chars, else `NOTE_REQUIRED`) |
  | `suspend` | status is `approved` | `status='suspended'`, `review_note=p_note` |
  | `reinstate` | status is `suspended` | `status='approved'` |

  - Any other decision raises `BAD_TRANSITION`.
  - Each decision notifies the provider's user (`type 'provider_' || decision`, in_app).
- **`admin_review_service(p_service uuid, p_decision text, p_note text) returns void`** (DEFINER; admin else `NOT_FOUND`):
  - **`approve`:** needs `pending_review`, the provider `approved`, and at least one image (else `NO_IMAGES`). Sets `active`, note null.
  - **`reject`:** needs `pending_review`, note required. Sets `inactive` and `review_note`.
  - Otherwise it raises `BAD_TRANSITION`.
  - It notifies the provider's user (`service_approved` / `service_rejected`).
- **`owner_is_premium(p_owner uuid) returns boolean`** (DEFINER; authenticated): the user's `selected_plan_id` points at a plan whose `features->>'services_marketplace' = 'true'`. Subscriptions arrive in Phase 9; until then the selected plan decides.
- **`services_for_property(p_property uuid) returns table(service_id uuid, category_id int, name text, description text, price bigint, rental_duration_minutes int, delivery_fee bigint, travel_minutes int, images text[], accepts_cash boolean, accepts_online boolean, enabled boolean)`** (DEFINER; authenticated):
  - Owner of the property or admin only; otherwise zero rows.
  - It lists active services of approved providers whose `provider_coverage` includes the property's `city_id`.
  - `enabled` comes from `property_services`; missing means false.
  - It is ordered by category `sort_order`, then name.
  - It has no provider columns.
- **`guard_property_service()` trigger**, before insert or update on `property_services`, for untrusted callers when `new.enabled`:
  - `SERVICE_UNAVAILABLE` unless the service is active, its provider is approved and `services.active` is true.
  - `NOT_IN_CITY` unless the provider covers the property's city.
  - `PLAN_REQUIRED` unless `owner_is_premium(owner of property)`.
  - All three use errcode 23514. Disabling (`enabled = false`) or deleting is always allowed.
- **Coverage check:** `provider_coverage` gets `check (delivery_fee <= 100000 and travel_minutes <= 600)`.

- [ ] **Step 1: Write the failing tests** in `tests/db/providers.test.ts`:
  - **`"providers cannot approve themselves, publish services or set review fields"`:**
    - As a provider: an update of own `status` → `ADMIN_ONLY_FIELD`; `submitted_at` → `ADMIN_ONLY_FIELD`.
    - Service insert with status `active` → `ADMIN_ONLY_FIELD`.
    - An admin-approved active service: the provider renames it, then status reads `pending_review`. The provider changes the price only, and status stays `active`.
  - **`"submit_provider requires the required parts and is mirrored by provider_completion"`:**
    - A fresh provider row → `INCOMPLETE`, and completion is all false except `payments` (both default true).
    - After filling business, coverage and one service with one image row: completion is `{business:true, coverage:true, payments:true, services:true, bank:false}`, submit succeeds, `submitted_at` is not null, and one `provider_submitted` notification exists.
  - **`"admin review moves providers and services only along allowed paths"`:**
    - approve before submit → `BAD_TRANSITION`.
    - return without a note → `NOTE_REQUIRED`.
    - return → `submitted_at` null and note set.
    - Resubmit, approve → `approved`.
    - Service approve with no image → `NO_IMAGES`; with an image → `active`.
    - A non-admin calling either RPC → `NOT_FOUND`.
    - suspend, then reinstate.
  - **`"providers see only their own coverage, services, images, availability and bank account"`:** two providers; B selects from A's rows and gets 0 rows; B's update of A's service affects 0 rows; B inserting coverage for A's id → RLS error.
  - **`"owners pick only active services in their city, and only on premium"`:**
    - A premium owner with a property in city 1. Provider X covers city 1 (active service) and provider Y covers only city 2.
    - `services_for_property` lists X's service with `enabled=false`, and the result has no `business_name` or `contact_phone` columns.
    - Enabling X → ok. Enabling Y → `NOT_IN_CITY`. Enabling a `pending_review` service → `SERVICE_UNAVAILABLE`.
    - Switching the owner's plan to basic and enabling → `PLAN_REQUIRED`. Disabling is still allowed.
    - Another owner calling `services_for_property` gets 0 rows.
  - **`"service-images objects are writable only by the service's provider"`**, skipped when `storage.objects` is absent, as in the existing storage tests:
    - `can_write_service_object('<A service>/x.webp')` is true for A, false for B, and false for a path without a uuid folder.
- [ ] **Step 2:** `./scripts/db-reset.sh && npx vitest run --config vitest.db.config.ts tests/db/providers.test.ts`. Expected: FAIL (functions and columns missing).
- [ ] **Step 3:** Write `0017_providers.sql` as specified above. End it with a grants block: revoke from public, anon and authenticated, then grant per function as listed. Keep `search_path` pinned.
- [ ] **Step 4:** Re-run the file, then `npm run test:db`. Expected: all pass. The earlier tests still pass, including those that insert providers with status `pending`.
- [ ] **Step 5:** Commit `feat(db): provider review, service rules, owner service catalog`.

### Task 2: Provider library — schemas, steps, data loaders

**Files:**
- Create:
  - `src/lib/provider/schemas.ts`
  - `src/lib/provider/steps.ts`
  - `src/lib/provider/errors.ts`
  - `src/lib/provider/data.server.ts`
- Test:
  - `tests/unit/provider-schemas.test.ts`
  - `tests/unit/provider-steps.test.ts`
  - `tests/unit/provider-errors.test.ts`

**Interfaces — Produces:**

- **Schemas** (in `schemas.ts`; reuse `run`, `str`, `digits`, `money` and `Parsed` from `src/lib/onboarding/schemas.ts`, and `normalizeSaudiMobile`):

  | Function | Fields | Rules and messages |
  |---|---|---|
  | `parseBusiness(raw) → Parsed<"business_name"\|"cr_number"\|"contact_phone"\|"city"\|"description", BusinessData>` | `BusinessData = {businessName, crNumber: string\|null, contactPhone, cityId: number, description: string\|null}` | `cr_number`: optional, 10 digits, «رقم السجل التجاري 10 أرقام»; phone: «أدخل رقم جوال سعودي يبدأ بـ 05»; name: «اكتب اسم المنشأة (2–80 حرفاً)»; description ≤ 500 |
  | `parseCoverage(raw) → Parsed<"coverage", CoverageRow[]>` | `CoverageRow = {cityId, deliveryFee: number (halalas), travelMinutes}` | Input is `city_<id>` checkboxes plus `fee_<id>` and `minutes_<id>`. At least one city: «اختر مدينة واحدة على الأقل». Fee 0–1000 SAR. Minutes 5–600: «زمن الوصول بالدقائق بين 5 و600» |
  | `parsePaymentMethods(raw) → Parsed<"methods", {acceptsCash, acceptsOnline}>` | — | At least one: «اختر طريقة دفع واحدة على الأقل» |
  | `parseService(raw) → Parsed<"name"\|"category"\|"description"\|"price"\|"duration"\|"delivery_terms"\|"setup_terms", ServiceData>` | `ServiceData = {name, categoryId, description: string\|null, price, durationMinutes: number\|null, deliveryTerms: string\|null, setupTerms: string\|null}` | Price via `money("أدخل السعر بالريال، مثل 350")`. Duration optional, 15–1440 minutes. Terms ≤ 300 each |
  | `parseAvailability(raw) → Parsed<"weekdays"\|"start"\|"end", AvailabilityData>` | `AvailabilityData = {weekdays: number[], start: "HH:MM", end: "HH:MM"}` | At least one weekday: «اختر يوماً واحداً على الأقل»; `end` after `start`: «وقت النهاية بعد وقت البداية» |

  Bank details reuse `parseBank` from onboarding.
- **`steps.ts`:**
  - `ProviderStepKey = "business" | "coverage" | "services" | "payments" | "bank"`
  - `PROVIDER_STEPS` with these titles, and `required` false only for `bank`:

    | Key | Title |
    |---|---|
    | `business` | بيانات المنشأة |
    | `coverage` | المدن والتغطية |
    | `services` | الخدمات |
    | `payments` | طرق الدفع |
    | `bank` | الحساب البنكي |

  - `ProviderCompletion = {business, coverage, payments, services, bank: boolean}` (the shape `provider_completion` returns)
  - `providerProgress(c) → number`: 0–100, the required steps weighted equally.
  - `canSubmit(c) → boolean`
  - `providerStage(row: {status, submittedAt}) → "draft" | "in_review" | "approved" | "suspended"`
- **`errors.ts`:** `providerErrorMessage(e: {code?: string, message?: string}) → string`. The mapping:

  | Code | Message |
  |---|---|
  | `INCOMPLETE` | أكمل الخطوات المطلوبة قبل الإرسال |
  | `PLAN_REQUIRED` | ربط الخدمات متاح في خطة بريميوم |
  | `NOT_IN_CITY` | هذه الخدمة لا تغطي مدينة شاليهك |
  | `SERVICE_UNAVAILABLE` | الخدمة غير متاحة حالياً |
  | `NO_IMAGES` | أضف صورة واحدة للخدمة على الأقل |
  | `NOTE_REQUIRED` | اكتب سبباً واضحاً للمورد |
  | `BAD_TRANSITION` | لا يمكن تنفيذ هذا الإجراء على حالته الحالية |
  | `ADMIN_ONLY_FIELD` | هذا التعديل من صلاحية فريق Jolt |
  | anything else | تعذر الحفظ، حاول مرة أخرى |

- **`data.server.ts`:**
  - `loadMyProvider() → ProviderRecord | null`. `ProviderRecord` is `{id, businessName, crNumber, contactPhone, cityId, description, acceptsCash, acceptsOnline, status, submittedAt, reviewNote, coverage: CoverageRow[], completion: ProviderCompletion, bank: BankAccount | null}`.
  - `listMyServices(providerId) → ServiceRow[]`, where `ServiceRow` is `{id, name, categoryId, price, status, active, reviewNote, coverUrl: string | null, imageCount}`.
  - `loadMyService(id) → ServiceDetail | null`, which adds `{description, durationMinutes, deliveryTerms, setupTerms, images: {id, path, url, sortOrder}[], availability: AvailabilityData | null}`.

- [ ] **Step 1:** Write the tests. They cover every message above and these cases:
  - Arabic digits in fee, minutes and phone.
  - `parseCoverage` with 2 cities, one of them unchecked, so its fee is ignored.
  - `providerProgress` returns 0, 50 and 100.
  - `canSubmit` returns false when `services` is false.
  - `providerStage` for each status.
- [ ] **Step 2:** `npx vitest run tests/unit/provider-*.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Re-run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(provider): schemas, steps and loaders`.

### Task 3: Provider shell, onboarding wizard and home

**Files:**
- Create:
  - `src/components/app/provider-nav.tsx`
  - `src/app/provider/onboarding/[step]/page.tsx`
  - `src/app/provider/onboarding/review/page.tsx`
  - `src/app/provider/onboarding/actions.ts`
  - `src/components/provider/wizard-frame.tsx`
  - `src/components/provider/business-form.tsx`
  - `src/components/provider/coverage-form.tsx`
  - `src/components/provider/payments-form.tsx`
- Modify:
  - `src/components/app/area-gate.tsx` (provider nav)
  - `src/app/provider/page.tsx`
- Test:
  - `tests/unit/provider-nav.test.tsx`
  - `tests/unit/coverage-form.test.tsx`
  - `tests/e2e/provider.e2e.ts` (signed-out `/provider/onboarding/business` → `/login`)

**Interfaces:**
- **Consumes:** Task 2 (all) and Task 1 RPCs.
- **Produces:**
  - `ProviderNav`. Items:
    - الرئيسية `/provider`
    - الخدمات `/provider/services`
    - الإعداد `/provider/onboarding/business`
    - الطلبات (disabled, «قريباً»)
    - الأرباح (disabled, «قريباً»)
    - الإعدادات `/provider/settings`

    The mobile bar shows الرئيسية، الخدمات، الطلبات، الإعدادات.
  - **Server actions** in `actions.ts`. Each returns `{ok, errors?, message?, savedAt?}`. The step forms advance with `redirect` on success:
    - `saveBusiness(prev, fd)`: upserts the caller's `service_providers` row, with `user_id` set to the caller.
    - `saveCoverage(prev, fd)`: replaces the coverage rows in one go (delete the rows not chosen, then upsert).
    - `savePayments(prev, fd)`
    - `saveProviderBank(prev, fd)`: holder_type `'provider'`, holder_id = provider id.
    - `submitProvider()`: calls the RPC and redirects to `/provider` with a toast.

**Behaviour:**
- The **wizard** steps are business → coverage → services → payments → bank → review. The `services` step page is a link card to `/provider/services`, showing how many services are ready.
- **Review** lists each part with ✓ or «ناقص» and its link. The send button is enabled only when `canSubmit`.
- **Read-only while in review:** while the stage is `in_review`, the wizard pages are read-only and show «بياناتك قيد المراجعة». They are editable again when the provider is returned (`review_note` is shown in an amber alert) or approved (edits save without re-review).
- **`/provider` home by stage:**

  | Stage | Shows |
  |---|---|
  | `draft` | progress card and «أكمل الإعداد» |
  | `in_review` | «حسابك قيد المراجعة» |
  | `approved` | counts of active, pending and returned services, plus «الطلبات قريباً» |
  | `suspended` | red alert with the note |

  When no `service_providers` row exists yet, `/provider` shows draft at 0% and the business form creates the row.

- [ ] **Step 1:** Write the unit tests:
  - `ProviderNav` renders the disabled items with «قريباً» and marks the active link with `aria-current`.
  - `CoverageForm` shows the fee and minutes inputs only for checked cities, and keeps typed values after a failed save (`state.values`).
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement the pages and forms. Follow the owner onboarding patterns: `WizardFrame` look, `Stepper`, `useActionState`, `defaultValue` from `state.values`. Reuse `PaymentsForm`'s bank fields by extracting them if needed, and ledger the ruling.
- [ ] **Step 4:** Run `npm test`, `npx tsc --noEmit` and `npx eslint .`. Expected: clean.
- [ ] **Step 5:** Commit `feat(provider): onboarding wizard and home`.

### Task 4: Provider services — list, form, photos, availability

**Files:**
- Create:
  - `src/app/provider/services/page.tsx`
  - `src/app/provider/services/new/page.tsx`
  - `src/app/provider/services/[id]/page.tsx`
  - `src/app/provider/services/actions.ts`
  - `src/components/provider/service-form.tsx`
  - `src/components/provider/service-photos.tsx`
  - `src/components/provider/availability-form.tsx`
- Test:
  - `tests/unit/service-form.test.tsx`
  - `tests/unit/availability-form.test.tsx`

**Interfaces:**
- **Consumes:** Task 2's `parseService`, `parseAvailability`, `listMyServices` and `loadMyService`. Also `resizeToWebp` and the upload pattern in `src/components/owner/photo-uploader.ts` (generalize it to take the bucket and folder; ledger it).
- **Produces:** the actions below.

  | Action | Behaviour |
  |---|---|
  | `createService(prev, fd)` | inserts `pending_review` with a default availability row (all week, 08:00–23:00), then redirects to `/provider/services/<id>?new=1` to add photos |
  | `updateService(id, prev, fd)` | |
  | `saveAvailability(id, prev, fd)` | replaces the weekly row |
  | `setServiceActive(id, active: boolean)` | provider's on/off switch; `services.active` |
  | `addServiceImages(id, paths: string[])` | |
  | `removeServiceImage(imageId)` | |
  | `resubmitService(id)` | `inactive → pending_review` |

**Behaviour:**
- **The list** is cards: cover, name, category, price, status badge, active switch.
- **Service statuses** (add to `src/lib/status.ts` as `SERVICE_STATUS`):

  | Status | Label | Colour |
  |---|---|---|
  | `pending_review` | قيد المراجعة | amber |
  | `active` | منشورة | green |
  | `inactive` | معادة للتعديل | red |

  The review note shows under a returned service, with a «أعد الإرسال» button.
- **Photos:** 1–10 photos per service, uploaded to `service-images/<id>/<uuid>.webp`.
- **Weekday picker:** starts on Sunday (الأحد … السبت).
- **Date exceptions:** `service_availability.exception_date` rows stay unused in this phase. A provider closes a single day by switching the service off; per-date exceptions come with ordering in Phase 8, where the order time is checked against them.

- [ ] **Step 1:** Write the tests:
  - `ServiceForm` shows the category options from props and a field error under price for «abc».
  - `AvailabilityForm` keeps checked days after an error.
  - A pure `weekdayLabels()` order test: Sunday first.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test`, `npx tsc --noEmit` and `npx eslint .`. Expected: clean.
- [ ] **Step 5:** Commit `feat(provider): services with photos and availability`.

### Task 5: Provider settings and admin review queues

**Files:**
- Create:
  - `src/app/provider/settings/page.tsx` (reuses the business, coverage, payments and bank forms in sections, with no wizard)
  - `src/components/admin/review-queue.tsx`
  - `src/lib/admin/review.server.ts`
  - `src/app/admin/actions.ts`
- Modify: `src/app/admin/page.tsx`
- Test: `tests/unit/review-queue.test.tsx`

**Interfaces:**
- **Produces:**
  - **`loadReviewQueues()`** returns:
    - `providers`: rows of `{id, businessName, crNumber, phone, city, coverageCities: string[], serviceCount, submittedAt}`, for pending providers with `submitted_at` set, oldest first.
    - `services`: rows of `{id, name, category, price, providerName, imageUrls: string[], description}`, for `pending_review` services of approved providers, oldest first.
  - **Admin actions:** `reviewProvider(prev, fd)` and `reviewService(prev, fd)`, with fields `id`, `decision` and `note`. They call the Task 1 RPCs and map errors with `providerErrorMessage`.

**Behaviour:**
- `/admin` gains two cards: «موردون بانتظار المراجعة» and «خدمات بانتظار المراجعة».
- Each row expands to show the details.
- Approve, return and reject open a confirm dialog. Return and reject need a note.
- A new stat card «موردون بانتظار المراجعة» is added.

- [ ] **Step 1:** Write the test: `ReviewQueue` renders the empty text «لا شيء بانتظار المراجعة الآن.», shows the coverage cities, and the return dialog refuses an empty note client-side with «اكتب سبباً واضحاً للمورد».
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test`, `npx tsc --noEmit` and `npx eslint .`. Expected: clean.
- [ ] **Step 5:** Commit `feat(admin): review queues for providers and services`.

### Task 6: Owner services page

**Files:**
- Create:
  - `src/app/owner/(manage)/services/page.tsx`
  - `src/app/owner/(manage)/services/actions.ts`
  - `src/components/owner/services-picker.tsx`
  - `src/lib/owner/services.server.ts`
- Modify: `src/components/app/owner-nav.tsx` (add «الخدمات» with the `Sparkles` icon, per property, after المشاركة)
- Test: `tests/unit/services-picker.test.tsx`

**Interfaces:**
- **Produces:**
  - `loadPropertyServices(propertyId) → {premium: boolean, rows: CatalogRow[]}`, built from `services_for_property` and `owner_is_premium`.
  - `toggleService(propertyId, serviceId, enabled) → {ok, message?}`: an upsert on `property_services`.

**Behaviour:**
- **Grouping:** rows are grouped by the four categories, in `sort_order`.
- **Each card shows:** cover, name, price, the delivery fee for the city, «يصل خلال N دقيقة», and a switch.
- **Basic plan:** the switches are disabled under a card: «ربط الخدمات متاح في خطة بريميوم — تزيد دخلك بعمولة على كل طلب».
- **No services in the city:** «لا توجد خدمات معتمدة في مدينتك بعد».
- **`services_marketplace` flag:** it does not block choosing. A note says «تظهر الخدمات لضيوفك عند تفعيل سوق الخدمات», shown while the flag is off.

- [ ] **Step 1:** Write the test: the picker groups by category, the switches are disabled with the premium card when `premium=false`, and a failed toggle reverts the switch and shows the message.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test`, `npx tsc --noEmit` and `npx eslint .`. Expected: clean.
- [ ] **Step 5:** Commit `feat(owner): choose services shown on the chalet page`.

### Task 7: PWA — manifests, service worker, offline page, install prompt

**Files:**
- Create:
  - `src/app/manifest/owner.webmanifest/route.ts`
  - `src/app/manifest/provider.webmanifest/route.ts`
  - `src/lib/pwa/manifest.ts`
  - `public/sw.js`
  - `src/app/offline/page.tsx`
  - `src/components/app/pwa.tsx` (registers the worker, plus the install prompt)
  - `public/icons/maskable-512.png` (generated from the existing icon with padding)
- Modify:
  - `src/app/owner/layout.tsx` and `src/app/provider/layout.tsx` (`metadata.manifest`, `appleWebApp`, `themeColor` via viewport)
  - `src/components/app/logout-form.tsx` (post a `clear-cache` message to the worker before signing out)
- Test:
  - `tests/unit/pwa-manifest.test.ts`
  - `tests/unit/sw.test.ts` (loads `public/sw.js` in a fake worker scope)
  - `tests/e2e/pwa.e2e.ts`

**Interfaces — Produces:**
- **`buildManifest(area: "owner" | "provider")`:**

  | Field | Value |
  |---|---|
  | `name` | «Jolt — لوحة المالك» / «Jolt — مقدم الخدمة» |
  | `short_name` | «Jolt» |
  | `start_url` | `/owner` / `/provider` |
  | `scope` | the same as `start_url` |
  | `display` | `standalone` |
  | `dir` | `rtl` |
  | `lang` | `ar` |
  | `background_color` | `#F7F6F2` |
  | `theme_color` | `#174BFF` |
  | `icons` | 192, 512, and maskable 512 |

  It is served as `application/manifest+json`.
- **`sw.js`** (cache name `jolt-v1`):
  - **Install:** caches `/offline` and the icons.
  - **Fetch:** only same-origin GET requests with `mode === 'navigate'` and a path under `/owner` or `/provider` are handled. They are network-first: on success, store a copy; on failure, serve the cached copy or `/offline`. Everything else passes through untouched, including `/admin`, `/api`, `/c` and `/t`.
  - **Message:** `{type:'clear-cache'}` deletes all caches.
- **`/offline`:** «أنت غير متصل — تظهر آخر نسخة محفوظة من صفحاتك عند فتحها». It has a retry button and is `noindex`.
- **Install prompt:**
  - **Android:** captures `beforeinstallprompt` and shows a dismissible card «ثبّت Jolt على شاشتك الرئيسية» with «تثبيت».
  - **iOS Safari, not standalone:** shows the instructions «اضغط زر المشاركة ثم "إضافة إلى الشاشة الرئيسية"».
  - **Hidden when** already installed (`display-mode: standalone`), or for 14 days after it is dismissed (localStorage `jolt-install-dismissed`).

- [ ] **Step 1:** Write the tests:
  - `buildManifest("provider")` has `start_url "/provider"`, `dir "rtl"` and a maskable icon.
  - **`sw.test.ts`**, by evaluating the file with stubbed `self`, `caches` and `fetch`:
    - A `/provider/services` navigate with fetch rejecting returns the cached page, or `/offline` when none is cached.
    - A POST and an `/admin` navigate are not intercepted (no `respondWith` call).
    - `clear-cache` deletes every cache key.
  - **e2e:** `GET /manifest/provider.webmanifest` returns 200 with the JSON content type for a signed-out request; `/offline` renders its text.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test`, `npm run test:e2e`, `npx tsc --noEmit` and `npx eslint .`. Expected: clean.
- [ ] **Step 5:** Commit `feat(pwa): installable owner and provider dashboards with offline fallback`.

### Task 8: Live migration and walkthrough

- [ ] **Step 1:** Full suite: `npm test`, `./scripts/db-reset.sh && npm run test:db`, `npm run test:e2e`, `npx tsc --noEmit`, `npx eslint .`, `npm run build`. Expected: all green.
- [ ] **Step 2:** Apply 0017 live with `apply_migration` named `0017_providers`. Check that bucket `service-images` exists and that the security advisors add only the intended RPCs.
- [ ] **Step 3: Live walkthrough** at 390px and 360px. Run a local server against live with `APP_ENV=development`. Temporary accounts are made by SQL as before. Create:
  - a provider `jolt-live-provider@example.com`
  - an owner `jolt-live-check@example.com` with a property in the same city (onboarding script, then activate it by SQL)
  - an admin (an existing `super_admin` is never touched; grant `super_admin` to the temporary owner by SQL for the review step only)

  Then:
  1. As the provider: onboarding, with every validation message checked once.
  2. Add a service with 2 photos.
  3. Submit.
  4. As the admin: return with a note.
  5. As the provider: fix and resubmit.
  6. As the admin: approve the provider and the service.
  7. As the owner on premium: `/owner/services` shows the service; turn it on.
  8. As the owner on basic: the switches are locked.
  9. Check the manifest and the install card at 390px.
  10. Check for no overflow on every new page.
  11. **Cleanup:** delete the temporary users, their rows, notifications and storage objects in both buckets. Confirm 0 rows are left, and that the flags are unchanged.
- [ ] **Step 4:** Ledger the walkthrough and run `task-done`.
