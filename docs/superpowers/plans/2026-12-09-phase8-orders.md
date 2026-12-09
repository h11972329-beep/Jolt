# Phase 8 — Service Orders, Commissions, Countdown, ETA and Messaging Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A guest orders an extra service for a chalet and pays cash. They can order from the printed in-chalet QR page `/c/[slug]/services` (any guest, with name, phone and OTP), or from their booking tracking page `/t/[token]` (the token proves who they are). The provider gets the order:
- on `/provider` and `/provider/orders`
- with a repeating three-note alert and a 15-minute countdown

The provider accepts or rejects it, then moves it through «في الطريق» → «وصلت» → «اكتمل». After «في الطريق» the guest sees an arrival countdown. Guest and provider can message each other inside the order. On completion, the commission is calculated from the snapshot taken at creation and posted to the ledger. The owner sees the orders on their chalet. The Phase 7 deferred minors are fixed first.

**Architecture:**
- **Database:** every order rule lives in `SECURITY DEFINER` RPCs in migration 0020:
  - creation: one function each for the QR path and the booking path
  - `provider_order_action`
  - guest messaging by order token
  - expiry
  - `complete` posting the commission and the ledger in the same transaction

  Providers lose direct `UPDATE` on `service_orders`, so a status can never move without its side effects.
- **Pages:** guest pages call these as anon through `createPublicSupabase()`; provider and owner pages use their RLS session.
- **Live updates:** pages refresh with a small `LiveRefresh` client component (`router.refresh()` every 10 s while the tab is visible) instead of Supabase Realtime. Realtime and Web Push arrive with notifications in Phase 11. See Ruling R1.
- **Payments:** cash only. A request for online payment is refused with `ONLINE_UNAVAILABLE` until Phase 9.

**Tech Stack:** Next.js 16 App Router (cacheComponents, Server Actions, `useActionState`), Supabase Postgres (RLS, pg_cron), Zod 4, Vitest + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-jolt-platform-design.md`. Relevant sections:
- §5د (`/c/[slug]/services`, `/t/[token]`)
- §5هـ (`/provider`, `/provider/orders`, `/provider/orders/[id]`)
- §6 (`service_orders`, `order_messages`, `commissions`)
- §7.3 (the order flow)
- §8.1 point 5 (commission snapshot)
- §8.3 (split, cash receivable, delivery fee to the provider)
- §10 (`services_marketplace`, `online_payments`)
- §11 (events, sound alert)
- §12 (ETA)
- §16 step 8

## Global Constraints

- **Layout and language:** Arabic-first, RTL, mobile-first. No horizontal scroll at 360px on any new page. Latin digits; Arabic-Indic input is accepted (`toLatinDigits`).
- **Money:** integer halalas in the DB.
  - Commission percentages are basis points (10000 = 100%).
  - Commission base = `price` only. The delivery fee goes fully to the provider (§8.3).
- **No hard-coded split:** the split comes from `commission_rules` only. Ordering is open only when all of these hold:
  - flag `services_marketplace` is on
  - an active rule with `needs_review = false` applies to the service (§8.3: «لا يُفعّل سوق الخدمات إلا بعد وجود قاعدة عمولة سارية»)
- **Snapshot:** the chosen rule is copied into `service_orders.commission_snapshot` at creation. Later rule edits never change an existing order (§8.1 point 5).
- **Provider identity:** guests never see the provider's business name, contact phone or location.
  - Guest and provider talk through `order_messages`.
  - The guest's «اتصال» button calls the provider's `contact_phone` only after acceptance and while the order is active (§5د «مراسلة واتصال»). Provider identity stays hidden; the number is the contact channel the spec asks for.
  - Owners see orders through `owner_service_orders` (no provider identity).
- **Time:** Asia/Riyadh for availability and display. `respond_by = now() + 15 minutes` (§6).
- **Out of scope:**
  - online payment, refunds and payouts (Phase 9)
  - the admin commission editor (Phase 10; rules change by SQL until then)
  - Web Push, SMS and WhatsApp delivery (Phase 11; notifications are written to the outbox as before)
  - the earnings page (Phase 9; the nav keeps «الأرباح» as «قريباً»)
- **Data hygiene:** no sample data live. Walkthrough data is deleted afterwards. Every flag or rule changed for the walkthrough is restored.
- **Shim:** never deploy `supabase/shim/auth_shim.sql` to live.
- **Commits:** standard trailers; no model ids.

## Rulings made while planning

- **R1 — polling instead of Realtime.** §3 names Supabase Realtime for live updates. Anon guests cannot subscribe to `service_orders` without exposing rows, and providers would need a publication plus RLS-aware channel setup. A 10 s `router.refresh()` while visible gives the same experience at this scale. Realtime is revisited in Phase 11 together with Web Push. Cost if wrong: up to 10 s delay before a new order alerts.
- **R2 — a separate order tracking page `/o/[token]`.** §5د puts order statuses on `/t/[token]`, which covers orders tied to a booking. QR orders have no booking, so they get `/o/[token]` (the order's own `tracking_token`). `/t/[token]` lists the booking's orders and links each to `/o/[token]`. Cost if wrong: one extra page.
- **R3 — the split rounding.** `owner_amount = floor(base × owner_pct / 10000)`, `platform_amount = floor(base × platform_pct / 10000)`, and `provider_amount` takes the remainder. The sum always equals the base, and the halala left over goes to whoever did the work.
- **R4 — the cash ledger sign.** This follows 0005's convention (beneficiary accounts positive = owed to them, as in `finance.test.ts`). On completion of a cash order, post:
  - `owner:<owner id>` +owner_amount
  - `platform` +platform_amount
  - `cash_receivable:<provider id>` −(owner_amount + platform_amount)

  The provider's share and the delivery fee are already in their hand, so they get no line. Nothing is posted when owner + platform = 0. `commissions` gets one row in every case.

---

## Review Focus

1. **A guest bypasses the rules over REST.** Calling the order RPCs as anon with:
   - a service the owner did not enable
   - a provider that does not cover the city
   - a time outside the service's availability
   - a basic-plan owner
   - the flag off
   - no reviewed commission rule
   - `online`
   - another booking's token

   Each is refused with its own code. Tested in Task 2.
2. **A provider skips the commission.** Direct `UPDATE service_orders set status='completed'` by the provider is denied (no update policy). Only `provider_order_action('complete')` completes, and it writes `commissions` + ledger exactly once (a second call raises `BAD_TRANSITION`). Tested in Task 2.
3. **The 15-minute window.** Accepting after `respond_by` raises `EXPIRED` and leaves the order `expired`. `expire_stale_orders()` expires and notifies once. Accepting and rejecting racing each other end in one state (row lock). Tested in Task 2.
4. **Token leakage.**
   - `order_by_token` returns only that order, its messages, and nothing about the provider until acceptance.
   - Malformed tokens return null.
   - A guest cannot post to another order's thread or after the order closed.
   - Message flood is capped at 30 per order per hour per side.

   Tested in Task 2.
5. **Countdown and ETA edge cases in the browser.** All of these must hold:
   - a `respond_by` already in the past shows «انتهت المهلة», not negative time
   - the arrival countdown after ETA passes shows «قريباً» and never goes negative
   - the alert loop stops when no order is waiting and when the tab leaves the page
   - blocked autoplay shows «تفعيل الصوت»

   Tested in Tasks 3 and 5.

---

### Task 1: Phase 7 deferred minors

**Files:**
- Create: `supabase/migrations/0019_phase7_minors.sql`
- Modify:
  - `src/app/provider/onboarding/actions.ts:41-48` (coverage: upsert first, then delete)
  - `src/app/provider/page.tsx:27` (copy at 100%)
  - `src/components/app/owner-nav.tsx` (`MOBILE` gains «الخدمات»)
- Test:
  - `tests/db/providers.test.ts`
  - `tests/unit/owner-nav.test.tsx`
  - `tests/unit/provider-home-copy.test.ts` (new)

**Interfaces:**
- Produces:
  - `public.owner_is_premium_internal(p_owner uuid) returns boolean`: DEFINER; execute revoked from public, anon and authenticated; used by 0020.
  - `public.owner_is_premium(p_owner uuid)`: answers only when `p_owner = auth.uid() or is_admin()`, else `false`.
  - `providerHomeHint(progress: number, submitted: boolean): string` in `src/lib/provider/steps.ts`.

- [ ] **Step 1: Write the failing DB tests** in `tests/db/providers.test.ts`:
  - `submit_provider refuses a suspended or already-submitted provider`:
    - submit twice → the second raises `BAD_TRANSITION`
    - approve, suspend, then submit → `BAD_TRANSITION`, and `review_note` is unchanged
  - `admin approve re-checks completion`: submit, then delete the provider's coverage as admin, then approve → `INCOMPLETE`.
  - `owner_is_premium answers only for yourself`:
    - a premium owner asking about themselves → true
    - another user asking about that owner → false
    - anon → false
    - `owner_is_premium_internal` as authenticated → permission denied (`expectDenied`)
    - enabling a service as a premium owner still works (the guard uses the internal function)
  - `a provider cannot delete their own provider row`: delete as the provider affects 0 rows; as admin it succeeds.
- [ ] **Step 2:** Run `./scripts/db-reset.sh && npx vitest run tests/db/providers.test.ts`. Expected: the 4 new tests FAIL.
- [ ] **Step 3: Write `0019_phase7_minors.sql`:**
  - `submit_provider`: after the `NOT_FOUND` check, raise `BAD_TRANSITION` unless `status = 'pending' and submitted_at is null`.
  - `admin_review_provider`: in the `approve` branch, re-run `provider_completion(r.id)` and raise `INCOMPLETE` if any of business / coverage / payments / services is false.
  - `owner_is_premium_internal(p_owner)`: body of the old `owner_is_premium`.
  - `owner_is_premium(p_owner)`: `select (p_owner = auth.uid() or public.is_admin()) and public.owner_is_premium_internal(p_owner)`.
  - `guard_property_service`: call the internal function.
  - Replace the `providers_self` policy with:
    - `providers_self_read` (select)
    - `providers_self_insert` (insert; same check as before)
    - `providers_self_update` (update; same using and check)
    - `providers_admin_delete` (delete; `is_admin()`)
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5: Write the failing unit tests:**
  - `tests/unit/provider-home-copy.test.ts`:
    - `providerHomeHint(100, false)` → `"اكتمل ملفك — أرسله للمراجعة من صفحة المراجعة."`
    - `providerHomeHint(60, false)` → `"اكتمل 60٪ — أكمل الخطوات الناقصة ثم أرسل للمراجعة."`
  - `tests/unit/owner-nav.test.tsx`: the mobile bar includes «الخدمات».
- [ ] **Step 6:** Implement `providerHomeHint` and use it on `src/app/provider/page.tsx:27`. Add «الخدمات» to `MOBILE` in owner-nav, making 5 items. Check that `AreaNav`'s bottom bar spreads 5 items without overflow at 360px.
- [ ] **Step 7:** In `saveProviderStep` coverage, run the upsert first and the delete only when the upsert succeeded. A failure then leaves extra rows, never none.
- [ ] **Step 8:** Run `npm test && npx tsc --noEmit`. Expected: green.
- [ ] **Step 9: Commit:**
  - `git add supabase/migrations/0019_phase7_minors.sql tests src`
  - `git commit -m "fix: phase 7 review minors (submit state, premium check, approve re-check, provider delete, coverage order, copy, nav)"`

### Task 2: Migration 0020 — orders, commission, ledger, expiry, messages

**Files:**
- Create:
  - `supabase/migrations/0020_orders.sql`
  - `tests/db/orders.test.ts`
- Modify: `tests/db/fixtures.ts` (add `marketplaceReady(c)`, `premiumOwnerWithEnabledService(c)`)

**Interfaces:**
- Consumes: `owner_is_premium_internal` (Task 1), `check_otp`, `check_guest` (0015), `post_ledger` (0005), `expire_stale_bookings` pattern.
- Produces (all `security definer set search_path = public, extensions`; error codes are the exception messages):
  - **`service_available_at(p_service uuid, p_at timestamptz) returns boolean`**, using Riyadh-local date, weekday (0 = Sunday) and time:
    - false if a row with `exception_date = date` and `available = false` exists
    - true if an exception row for that date with `available` covers the time
    - true if the service has no weekly rows
    - otherwise true only if a weekly row has the weekday and `start_time <= time <= end_time`
  - **`commission_rule_for(p_service uuid) returns public.commission_rules`:**
    - the active rule with `effective_from <= now()` and the most specific scope
    - scope order: provider (`scope_id = provider_id::text`), then service, then category, then global
    - ties go to the latest `effective_from`
    - null if none
  - **`guest_services(p_property uuid)`**, anon:
    - returns `(service_id uuid, category_id int, category_name text, name text, description text, price bigint, rental_duration_minutes int, delivery_fee bigint, travel_minutes int, images text[], accepts_cash boolean, accepts_online boolean)`
    - only rows that are enabled for this property, active, from an approved provider covering the property's city, under a reviewed rule
    - empty unless all of these hold: the flag is on, the property is active, and the owner is premium
  - **`create_service_order_qr(p_property uuid, p_service uuid, p_at timestamptz, p_method text, p_name text, p_phone text, p_code text, p_notes text) returns table (reference text, tracking_token text, error text)`**, anon. OTP failures are returned as `OTP_*` like `create_booking_request`.
  - **`create_service_order_booking(p_booking_token text, p_service uuid, p_at timestamptz, p_method text, p_notes text) returns table (reference text, tracking_token text)`**, anon:
    - the booking must be `confirmed`
    - `p_at` must fall within its stay
    - guest name and phone come from `booking_guests`
  - Both create functions share **`place_order(...)`** (internal, execute revoked). Its checks, in order:
    1. Gates: `SERVICES_CLOSED` (flag off, property not active, or owner not premium), `SERVICE_UNAVAILABLE` (not enabled, inactive or not covered), `NO_COMMISSION_RULE` (none, or `needs_review`).
    2. `ONLINE_UNAVAILABLE` for `online`; `CASH_NOT_ACCEPTED` if the provider does not accept cash.
    3. `TIME_INVALID` unless `now() - 5 min <= p_at <= now() + 14 days`; `NOT_AVAILABLE_AT_TIME`.
    4. `TOO_MANY_ORDERS`: 3 or more `awaiting_provider` orders for the phone.
    5. `NOTES_TOO_LONG`: notes over 300 characters.

    The order is then inserted with:
    - `status = 'awaiting_provider'`, `payment_method = 'cash'`, `respond_by = now() + interval '15 minutes'`
    - `eta_minutes = travel_minutes`; `delivery_fee` from coverage; `total = price + delivery_fee`
    - `commission_snapshot = jsonb {rule_id, scope, provider_pct, owner_pct, platform_pct, fee_bearer}`

    Notes go in as the first guest message. Notifications:
    - in_app to the provider user: `service_order_new` `{order_id, reference}`
    - sms to the guest: `service_order_received` `{reference, token}`
  - **`order_by_token(p_token text) returns jsonb`**, anon:
    - calls `expire_stale_orders()` first
    - returns reference, status, scheduled_at, created_at, respond_by, accepted_at, on_the_way_at, arrived_at, completed_at, eta_minutes, price, delivery_fee, total, payment_method, the service `{name, images}`, the property `{name, slug}`, `booking_token`, and `messages[] {sender, body, created_at}` ordered by time
    - `provider_phone` only while the status is accepted, on_the_way or arrived
    - null for a malformed or unknown token
  - **`booking_orders(p_booking_token text) returns jsonb`**, anon: `[ {reference, tracking_token, service_name, status, scheduled_at, total} ]` for that booking.
  - **`guest_send_message(p_token text, p_body text) returns void`**, anon:
    - `MESSAGE_INVALID` unless the trimmed length is 1–1000
    - `ORDER_CLOSED` unless the status is awaiting_provider, accepted, on_the_way or arrived
    - `MESSAGE_RATE_LIMIT` at 30 guest messages in the last hour
  - **`provider_send_message(p_order uuid, p_body text) returns void`**, authenticated:
    - same checks, for the caller's own order
    - `NOT_FOUND` for others
  - **`provider_order_action(p_order uuid, p_action text, p_note text default null) returns void`**, authenticated, own order only (`NOT_FOUND` for others), row lock:
    - **accept / reject:** from `awaiting_provider`. If `respond_by < now()`, set `expired`, notify, and raise `EXPIRED`. A rejection takes an optional note of up to 300 characters.
    - **on_the_way:** from accepted.
    - **arrived:** from on_the_way.
    - **complete:** from arrived. Insert into `commissions` using R3, with `base = price` and the snapshot as `rule_snapshot`. Post the ledger per R4 with `is_test` from the order. Notify the owner in-app: `service_order_completed`.
    - Anything else raises `BAD_TRANSITION`.
    - Each step sets its timestamp and sends the guest an sms (`service_order_<status>` with reference and token).
    - Because the database trigger `guard_order_provider_fields` must let these updates through, the function runs as the owner, who is trusted.
  - **`expire_stale_orders() returns int`:**
    - `awaiting_provider` past `respond_by` → `expired`
    - sms to the guest: `service_order_expired`
    - in_app to the provider: `service_order_expired`
    - scheduled with pg_cron every minute (`jolt-expire-orders`), when pg_cron exists
  - **Policy changes:**
    - drop `orders_provider_update`
    - drop `messages_provider_insert` (messages are written only through the RPCs)
    - grant execute on the anon RPCs to anon and authenticated, and on the provider RPCs to authenticated
  - Recreate **`owner_service_orders`** with the same columns plus `respond_by, on_the_way_at, arrived_at`, and `owner_amount` from `commissions` (left join).

- [ ] **Step 1: Write `tests/db/orders.test.ts`**, one test per bullet, with exact codes:
  - `guest_services lists only enabled, covered, active services of a premium chalet under a reviewed rule`:
    - empty when the flag is off
    - empty when the only rule `needs_review`
    - excludes a disabled service and one from a provider covering another city
  - `create_service_order_qr places a cash order with snapshot, fee, total, respond_by ≈ now()+15m, eta from coverage, provider notification, guest sms`
  - `the QR path refuses …`, asserted per code:
    - `SERVICES_CLOSED` (flag off, basic owner)
    - `SERVICE_UNAVAILABLE`
    - `NO_COMMISSION_RULE`
    - `ONLINE_UNAVAILABLE`
    - `CASH_NOT_ACCEPTED`
    - `TIME_INVALID`
    - `NOT_AVAILABLE_AT_TIME` (a weekly row Sun–Thu 08:00–12:00 and an order on a Friday; plus an `exception_date` closing a date)
    - `TOO_MANY_ORDERS` on the 4th
    - a wrong OTP returns `OTP_INVALID` without an order
  - `the booking path uses the booking's guest and refuses an unconfirmed booking or a time outside the stay`
  - `commission_rule_for picks provider over service over category over global, and the latest effective_from`
  - `the snapshot does not change when the rule changes later`
  - `provider_order_action walks accepted → on_the_way → arrived → complete and stamps each time`
  - `complete writes one commission (220/80/0 on 30000 with 7333/2667/0 → 22000/8000/0 … per R3) and a balanced ledger per R4; a second complete raises BAD_TRANSITION`
  - `a cash order with owner_pct = platform_pct = 0 writes a commission and no ledger txn`
  - `providers cannot update service_orders directly or act on another provider's order (NOT_FOUND)`
  - `accept after respond_by raises EXPIRED and leaves the order expired`
  - `expire_stale_orders expires once and notifies guest and provider`
  - `order_by_token hides provider_phone until accepted and returns null for malformed tokens`
  - `guest_send_message`:
    - refuses an empty message, one over 1000 characters, a closed order, and the 31st within an hour
    - a provider cannot read another order's messages
  - `owner_service_orders shows the owner their chalet's orders with owner_amount after completion, and nothing for another owner`
- [ ] **Step 2:** Run `./scripts/db-reset.sh && npx vitest run tests/db/orders.test.ts`. Expected: FAIL (functions missing).
- [ ] **Step 3:** Write `0020_orders.sql` as specified in Interfaces.
- [ ] **Step 4:** Run the same command, then the whole `npm run test:db`. Expected: all PASS.
- [ ] **Step 5: Commit:**
  - `git add supabase/migrations/0020_orders.sql tests/db`
  - `git commit -m "feat(db): service orders, commission snapshot, ledger on completion, expiry, messages"`

### Task 3: Orders library — schemas, errors, countdown, status copy

**Files:**
- Create:
  - `src/lib/orders/schemas.ts`
  - `src/lib/orders/errors.ts`
  - `src/lib/orders/time.ts`
  - `src/lib/orders/data.server.ts`
  - `src/components/orders/countdown.tsx`
  - `src/components/orders/live-refresh.tsx`
  - `src/components/orders/message-thread.tsx`
- Test:
  - `tests/unit/order-schemas.test.ts`
  - `tests/unit/order-errors.test.ts`
  - `tests/unit/order-time.test.ts`
  - `tests/unit/countdown.test.tsx`
  - `tests/unit/message-thread.test.tsx`

**Interfaces:**
- Consumes: the RPC names and codes from Task 2.
- Produces:
  - `parseOrderRequest(values) → {ok, data: {serviceId, at: string /* ISO */, method: "cash" | "online", notes}} | {ok: false, errors}`. It combines the `date` (YYYY-MM-DD) and `time` (HH:MM) fields as Riyadh time (`+03:00`). The `time` value `"now"` means now.
  - `parseMessage(body) → {ok, body} | {ok: false, error}` (1–1000 after trim).
  - `orderErrorMessage(code?: string): string`: Arabic text for every code in Task 2 plus `OTP_*`, with a generic fallback. Includes `EXPIRED` → «انتهت مهلة الرد على هذا الطلب».
  - `remainingMs(until: string | Date, now: number): number`: never negative.
  - `formatRemaining(ms): string`: `mm:ss` under one hour, `h:mm:ss` above.
  - `etaDeadline(o: {on_the_way_at: string | null; eta_minutes: number | null}): Date | null`.
  - `<Countdown until={iso} expiredLabel="…" />`:
    - client component
    - ticks each second
    - renders `formatRemaining`, or `expiredLabel` at 0
    - `aria-live="off"` on the digits, with a visually hidden minute-level label
  - `<LiveRefresh everyMs={10000} />`: calls `router.refresh()` only while `document.visibilityState === "visible"`.
  - `<MessageThread messages sender="guest" | "provider" send={action} />`:
    - bubbles aligned by sender
    - a textarea and «إرسال»
    - disabled when `closed`
  - Loaders in `data.server.ts`:
    - `loadOrderByToken(token)`
    - `loadBookingOrders(token)`
    - `loadGuestServices(propertyId)`
    - `loadProviderOrders(tab: "new" | "active" | "done" | "closed")`
    - `loadProviderOrder(id)` (includes the property name, address, lat/lng and guest name/phone)
    - `loadOwnerServiceOrders(propertyId)`

    All of them throw on a query error, as the Phase 7 lesson requires (`loadReviewQueues`).

- [ ] **Step 1: Write the failing unit tests:**
  - Countdown at 0 and past → expired label.
  - `formatRemaining(14*60e3+5e3)` → `"14:05"`.
  - `etaDeadline` adds minutes and returns null before «في الطريق».
  - Schema: rejects a bad date, a past time over 5 minutes, and notes over 300 characters; Arabic digits are accepted.
  - Every Task 2 code has a non-fallback message.
  - The message thread disables sending when closed and on an empty body.
- [ ] **Step 2:** Run `npx vitest run tests/unit/order-*.test.ts tests/unit/countdown.test.tsx tests/unit/message-thread.test.tsx`. Expected: FAIL.
- [ ] **Step 3:** Implement the files listed under Interfaces.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5: Commit:**
  - `git add src/lib/orders src/components/orders tests/unit`
  - `git commit -m "feat(orders): schemas, errors, countdown, live refresh, message thread"`

### Task 4: Guest ordering — QR page, booking tracking, order tracking

**Files:**
- Modify: `src/app/c/[slug]/services/page.tsx` (replaces the «قريباً» page)
- Create:
  - `src/app/c/[slug]/services/actions.ts`
  - `src/components/orders/order-form.tsx`
  - `src/components/orders/service-card.tsx`
  - `src/app/o/layout.tsx`
  - `src/app/o/[token]/page.tsx`
  - `src/app/o/[token]/not-found.tsx`
  - `src/app/o/[token]/actions.ts`
- Modify:
  - `src/app/t/[token]/page.tsx` (a «الخدمات الإضافية» section)
  - `src/app/t/[token]/actions.ts` (new; the booking-path order)
- Test:
  - `tests/unit/order-form.test.tsx`
  - `tests/e2e/orders.e2e.ts` (new)

**Interfaces:**
- Consumes: Task 3 loaders, schemas and components; the existing OTP action pattern from `src/app/c/[slug]/actions.ts` (`requestOtp` / `OtpState`).
- Produces:
  - `placeQrOrder(propertyId, prev, form): Promise<RequestState>`: redirects to `/o/<token>`.
  - `placeBookingOrder(bookingToken, prev, form)`: redirects to `/o/<token>`.
  - `sendGuestMessage(token, prev, form)`: revalidates `/o/<token>`.

- [ ] **Step 1: Write the failing tests:**
  - `order-form.test.tsx`:
    - shows only payment methods the service accepts
    - «الدفع الإلكتروني» is disabled with «قريباً»
    - the total = price + delivery fee
    - the OTP step appears only on the QR path
    - field errors render under their fields
  - `orders.e2e.ts`, against the local DB with a seeded ready marketplace:
    - the QR page lists the enabled service; ordering with the OTP from the outbox lands on `/o/<token>` with «بانتظار رد المزود» and a countdown under 15:00
    - with the flag off, the QR page shows «الخدمات غير متاحة حالياً»
    - a 360px viewport has no horizontal overflow
- [ ] **Step 2:** Run `npx vitest run tests/unit/order-form.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Build `/c/[slug]/services`:**
  - services grouped by category, each card showing the image, name, price, delivery fee and duration
  - choosing one opens `OrderForm`: date (today default), time («الآن» or a time), payment, name, phone, OTP, notes
  - an empty state when there is nothing to order
- [ ] **Step 4: Build `/o/[token]`:**
  - a status badge and the next-step copy per status
  - while `awaiting_provider`: «ينتظر رد المزود» with `<Countdown until={respond_by}>`
  - after «في الطريق»: «الوصول المتوقع» with `<Countdown until={etaDeadline}>`, label «قريباً»
  - a timeline of the stamped steps; amounts with «يُدفع نقداً للمزود عند الوصول»
  - a call button while `provider_phone` is present; `MessageThread`; `LiveRefresh`
  - `robots: noindex`, `referrer: no-referrer`
- [ ] **Step 5: Extend `/t/[token]`:**
  - when the booking is `confirmed`, a «الخدمات الإضافية» section lists `booking_orders`, each linked to `/o/…`
  - plus «اطلب خدمة», which opens the same `OrderForm` without the OTP or name and phone fields
- [ ] **Step 6:** Run the unit test, then `npm run build && npm run test:e2e -- orders`. Expected: PASS.
- [ ] **Step 7: Commit:**
  - `git add src/app/c src/app/o src/app/t src/components/orders tests`
  - `git commit -m "feat(orders): guest ordering from QR and booking, order tracking with countdown and messages"`

### Task 5: Provider orders — alert, list, detail, actions

**Files:**
- Create:
  - `src/app/provider/orders/page.tsx`
  - `src/app/provider/orders/[id]/page.tsx`
  - `src/app/provider/orders/actions.ts`
  - `src/components/provider/new-orders-alert.tsx`
  - `src/components/provider/order-actions.tsx`
- Modify:
  - `src/app/provider/page.tsx` (the new-orders card for approved providers)
  - `src/components/app/provider-nav.tsx` (enable «الطلبات» → `/provider/orders`, prefix match)
- Test:
  - `tests/unit/new-orders-alert.test.tsx`
  - `tests/unit/order-actions.test.tsx`
  - `tests/unit/provider-nav.test.tsx`
  - `tests/e2e/orders.e2e.ts` (extend)

**Interfaces:**
- Consumes: `createAlertLoop()` (`src/lib/sound/alert.ts`), Task 3 components and loaders, and `provider_order_action` / `provider_send_message`.
- Produces:
  - `actOnOrder(orderId, action, prev, form): Promise<{ok, message?}>`
  - `sendProviderMessage(orderId, prev, form)`
  - `<NewOrdersAlert orders={[{id, reference, service_name, respond_by}]} />`:
    - starts the alert loop when the list is non-empty and stops it on unmount or empty
    - on `AUDIO_BLOCKED`, shows «تفعيل الصوت», which calls `start()`
    - one `<Countdown>` per order

- [ ] **Step 1: Write the failing tests:**
  - `new-orders-alert`: with a mocked `createAlertLoop`, start is called once with orders, stop on empty and unmount, and the button appears on rejection.
  - `order-actions`:
    - `awaiting_provider` shows «قبول» and «رفض» (a reject note is optional)
    - accepted → «في الطريق»; on_the_way → «وصلت»; arrived → «اكتمل»
    - «اكتمل» asks for confirmation; completed shows none
  - `provider-nav`: «الطلبات» is a link.
  - e2e:
    - the provider sees the order from Task 4 on `/provider/orders`, accepts it and walks it to complete
    - the guest page then shows «مكتمل»
    - the message sent by the guest is visible to the provider, and the reply is visible to the guest
- [ ] **Step 2:** Run `npx vitest run tests/unit/new-orders-alert.test.tsx tests/unit/order-actions.test.tsx tests/unit/provider-nav.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Build `/provider/orders`:**
  - tabs: جديدة (`awaiting_provider`), الجارية (accepted / on_the_way / arrived), المكتملة, الملغاة (rejected / expired / cancelled)
  - each row shows the reference, service, chalet, time, total and status
- [ ] **Step 4: Build `/provider/orders/[id]`:**
  - the chalet name and address
  - «فتح في خرائط Google» (`https://www.google.com/maps?q=lat,lng`) and «Apple» (`https://maps.apple.com/?q=lat,lng`)
  - the scheduled time and «زمن الوصول المقدر N دقيقة»
  - the guest's name, with `tel:` to the guest phone after acceptance
  - the amounts, with «تستلم نقداً: total» and «حصة المالك والمنصة المستحقة عليك» from the snapshot
  - `OrderActions`, `MessageThread`, `LiveRefresh`
- [ ] **Step 5:** On `/provider` for approved providers, show `NewOrdersAlert` for `awaiting_provider` orders and `LiveRefresh`.
- [ ] **Step 6:** Run the unit tests, then `npm run build && npm run test:e2e -- orders`. Expected: PASS.
- [ ] **Step 7: Commit:**
  - `git add src/app/provider src/components tests`
  - `git commit -m "feat(provider): orders inbox with alert and countdown, order detail with actions and messages"`

### Task 6: Owner view of service orders

**Files:**
- Modify: `src/app/owner/(manage)/services/page.tsx`
- Create: `src/components/owner/service-orders.tsx`
- Test: `tests/unit/owner-service-orders.test.tsx`

**Interfaces:**
- Consumes: `loadOwnerServiceOrders(propertyId)` (Task 3).

- [ ] **Step 1: Write the failing test:**
  - lists the reference, service, guest, time, status badge and total
  - shows «حصتك» from `owner_amount` once completed and «تقديرية» from the snapshot before that (R3 rounding)
  - shows an empty state
- [ ] **Step 2:** Run `npx vitest run tests/unit/owner-service-orders.test.tsx`. Expected: FAIL.
- [ ] **Step 3:** Implement and render under the picker as «طلبات الخدمات على هذا الشاليه».
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5: Commit:**
  - `git add src tests`
  - `git commit -m "feat(owner): service orders on the chalet with the owner's share"`

### Task 7: Live migration and walkthrough

- [ ] **Step 1:** Full suite: `npm test`, `./scripts/db-reset.sh && npm run test:db`, `npm run build && npm run test:e2e`, `npx tsc --noEmit`, `npx eslint .`. Expected: all green.
- [ ] **Step 2:** Apply `0019_phase7_minors` and `0020_orders` live with `apply_migration`. Check:
  - the `jolt-expire-orders` cron job exists
  - the security advisors add only the intended RPCs
- [ ] **Step 3: Live walkthrough** at 390px and 360px. Run a local server against live with `APP_ENV=development`. Temporary accounts are made by SQL as before:
  - an approved provider with an active service covering Riyadh
  - a premium owner with an active Riyadh chalet and the service enabled

  For the walkthrough only:
  - turn `services_marketplace` on
  - insert a temporary reviewed provider-scoped rule (7333/2667/0) for the temporary provider

  Then:
  1. As a guest on the QR page: order with the OTP read from the outbox, with each validation message checked once.
  2. As the provider: the alert, «تفعيل الصوت» and the countdown on `/provider`; accept; «في الطريق».
  3. As the guest: the arrival countdown and a message; the provider replies.
  4. «وصلت», then «اكتمل»; check the `commissions` row and the ledger lines (owner +, cash_receivable −).
  5. As the owner: the order with its share.
  6. A second order left without a reply expires (set its `respond_by` into the past by SQL and call `expire_stale_orders()`); the guest sees «انتهت المهلة».
  7. Check for no overflow on every new page.
- [ ] **Step 4: Cleanup:**
  - delete the temporary rule
  - turn `services_marketplace` back off
  - delete the temporary orders, messages, commissions, notifications and users
  - ledger rows are append-only: the walkthrough orders are created with `is_test = true` (set by SQL before completion) so their ledger lines are marked as test

  Confirm 0 temporary rows remain apart from the `is_test` ledger lines, and that the flags are unchanged. Ledger the walkthrough and run `task-done`.
