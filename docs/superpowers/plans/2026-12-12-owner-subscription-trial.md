# Owner Subscription and Free Trial Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Owners get a 14-day premium trial when their first chalet is approved, see and pay for their plan from a «اشتراكي» page by bank transfer, and the admin confirms the receipt to activate a month.

**Architecture:** One `subscriptions` row per owner (unique on `user_id`) is the single source of truth for premium. Payments reuse `payments` (purpose `subscription`, new `plan_id`) and `transfer_receipts` in the private `transfer-receipts` bucket. Every state change is a SECURITY DEFINER RPC; a daily sweep inside the existing outbox cron expires subscriptions and queues reminders.

**Tech Stack:** Next.js 16 (Server Actions, cacheComponents), Supabase Postgres, Vitest (unit + `npm run test:db`), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-12-owner-subscription-trial-design.md`

## Global Constraints

- Arabic RTL UI. Money is in halalas (`bigint`) and shown with `formatSAR`.
- Trial: **14 days**, plan **premium**. It starts when an owner first has a property with `status = 'active'`.
- A paid month extends from `greatest(now(), current_period_end)` by `interval '1 month'`.
- Expiry closes only the services marketplace. Bookings are untouched.
- Reminder: **3 days** before `current_period_end`, once per period.
- Receipts: PDF, JPEG, PNG or WebP, max 5 MB (reuse `RECEIPT_TYPES` and `RECEIPT_MAX_BYTES`).
- Bank details come from `JOLT_BANK_IBAN`, `JOLT_BANK_BENEFICIARY` and `JOLT_BANK_NAME` via `env()`.
- Commits end with the session trailers. Never deploy `supabase/shim/auth_shim.sql` live.

## Review Focus

1. **The existing guest-transfer admin queue would pick up subscription payments**, which have no booking. The queue must filter `purpose = 'booking'`. Test in Task 3.
2. **Double confirm by two admins:** the second call must fail with `NOT_IN_REVIEW` and leave the period unchanged. Test in Task 1.
3. **An owner submitting a receipt path outside `sub/<own uid>/`, or for another owner's payment,** is denied. Test in Task 1.
4. **A basic-plan payment while on the premium trial:** on confirm the plan becomes basic and premium is lost at once. This is intended, because paying for basic means choosing basic. The page must say so before payment. Test in Task 1 (asserting the premium flag) and copy in Task 4.
5. **Admin approval of a second chalet** must not reset or extend an existing trial or subscription. Test in Task 1.

---

### Task 1: Migration 0033 — subscriptions, trial, transfer RPCs, sweep

**Files:**
- Create: `supabase/migrations/0033_owner_subscriptions.sql`
- Create: `tests/db/subscriptions.test.ts`
- Modify: `tests/db/fixtures.ts`, plus `tests/db/orders.test.ts:54,119` and `tests/db/providers.test.ts:137`, where a test downgrades to basic to close the marketplace. Switch these to `expireSubscription(c, owner)`.

**Interfaces:**
- Produces, in SQL:
  - `subscriptions_user_key`: a unique index on `subscriptions(user_id)`.
  - `subscriptions.reminded_at timestamptz` and `payments.plan_id uuid references plans(id)`.
  - `owner_is_premium_internal(uuid) → boolean`: true when the owner's row has status `trialing` or `active`, `current_period_end > now()`, and a plan whose `features ->> 'services_marketplace' = 'true'`.
  - Trigger `properties_start_trial`: after insert or update of `status`. When the new status is `active` and the owner has no subscription row, it inserts `trialing` on premium ending `now() + 14 days`.
  - `my_subscription() → jsonb`, for authenticated callers:
    - `{plan_key, plan_name, status, period_end, days_left, premium, pending: {payment_id, plan_key, amount, reference, status} | null, last_rejection: text | null}`;
    - `null` when the caller has no row.
  - `open_subscription_transfer(p_plan_key text) → table(payment_id uuid, amount bigint, reference text)`, for authenticated owners:
    - reuses this owner's `initiated` subscription payment for the same plan;
    - raises `PLAN_INVALID` for an unknown or inactive owner plan;
    - raises `IN_REVIEW` while another receipt is in review;
    - the reference is `gen_reference('SUB')`.
  - `submit_subscription_receipt(p_payment uuid, p_path text) → void`, for authenticated callers. It requires:
    - the payment's `payer_user_id = auth.uid()`;
    - status in (`initiated`, `receipt_review`);
    - `p_path` matching `^sub/<auth.uid()>/[0-9a-f-]+\.(pdf|jpg|png|webp)$`.

    It supersedes earlier receipts, inserts a `transfer_receipts` row, and sets status `receipt_review`.
  - `admin_confirm_subscription(p_payment uuid) → void`, admin only. It requires status `receipt_review`, else raises `NOT_IN_REVIEW`. It then:
    - sets the payment `paid`, with `verified_at` and `verified_by`;
    - marks the receipt `matched`;
    - upserts the subscription (`plan_id` = the payment's plan, `status = 'active'`, start `now()`, end = `greatest(now(), current_period_end) + 1 month`, `reminded_at = null`);
    - inserts an `invoices` row (`status 'paid'`, `payment_id`, period);
    - queues the in-app and email notification `subscription_confirmed` with payload `{plan, period_end}`.
  - `admin_reject_subscription(p_payment uuid, p_reason text) → void`, admin only:
    - the reason is 3–300 characters, else raises `REASON_REQUIRED`;
    - status must be `receipt_review`;
    - it sets the payment `failed` (keeping the reason in `raw ->> 'rejection'`), marks the receipt `rejected`, and queues `subscription_rejected` with payload `{reason}`.
  - `sweep_subscriptions() → int`, service_role only. It:
    - sets `expired` on `trialing` or `active` rows with `current_period_end <= now()` and queues `subscription_expired`;
    - queues `subscription_ending` (payload `{days_left, trial: boolean}`) for live rows ending within 3 days with `reminded_at is null`, then sets `reminded_at`;
    - returns the number of rows touched.
  - Backfill: every owner with an `active` property and no subscription gets `trialing` premium ending `now() + 14 days`.
- Produces, in tests: the fixture helpers `expireSubscription(c, owner)` and `activeTrial(c, owner)`.
- Notifications go to `user_id` with channels `in_app` and `email`. Copy `email` from `users.email`, as other owner notifications do (see 0028).

- [ ] **Step 1: Write the failing DB tests** in `tests/db/subscriptions.test.ts`:
  - `approving the first chalet starts a 14-day premium trial`: `completeProperty` then `admin_review_property(approve)` gives one row, `trialing`, premium, and `period_end` between 13.9 and 14.1 days away; `owner_is_premium_internal` is true.
  - `a second approved chalet does not touch the trial`: `period_end` is unchanged.
  - `trial over: services close, bookings unaffected`: after `expireSubscription`, `owner_is_premium_internal` is false and `services_open_at(prop)` is false, while the property is still `active` with `bookings_enabled` unchanged.
  - `owner opens a transfer and reuses it`: two calls to `open_subscription_transfer('premium')` give the same `payment_id`; amount = premium `price_monthly` (20000); the reference starts with `SUB`.
  - `unknown plan rejected`: `PLAN_INVALID`.
  - `receipt path must be in the owner's folder`: `sub/<other uid>/x.pdf` is denied, and another owner's payment is denied.
  - `confirm activates a month and issues an invoice`:
    - on the trial, the end = old trial end + 1 month (±1 minute);
    - status is `active`;
    - there is one invoice with status `paid`;
    - a `subscription_confirmed` notification exists for the owner.
  - `second confirm fails and changes nothing`: `NOT_IN_REVIEW`, and the end is unchanged.
  - `confirming a basic payment drops premium`: `owner_is_premium_internal` is false after confirm.
  - `reject needs a reason and tells the owner`: `REASON_REQUIRED` for `''`; with `'المبلغ ناقص'` the payment is `failed`, `my_subscription()->>'last_rejection'` = `'المبلغ ناقص'`, and a `subscription_rejected` notification is queued.
  - `non-admin cannot confirm or reject`: denied.
  - `sweep expires ended rows and reminds once`:
    - a row ending in 2 days gets one `subscription_ending`, and a second sweep adds none;
    - a row that ended an hour ago becomes `expired` with one `subscription_expired`.
  - `sweep is service-only`: denied for `authenticated`.
- [ ] **Step 2: Run the tests and confirm they fail.**
  Run: `npm run test:db -- subscriptions`
  Expected: FAIL (functions do not exist).
- [ ] **Step 3: Write `0033_owner_subscriptions.sql`** to the Interfaces above. Grants:
  - the three owner RPCs and `my_subscription` to `authenticated` only;
  - the admin RPCs to `authenticated`, checking `public.is_admin()` inside;
  - `sweep_subscriptions` to `service_role` only;
  - revoke everything from `public` and `anon`.
- [ ] **Step 4: Update the fixtures.**
  - `premiumOwnerWithEnabledService` needs no change: inserting an active property triggers the trial. Verify this.
  - Add `expireSubscription` and `activeTrial`.
  - Replace the basic-downgrade lines in `orders.test.ts` and `providers.test.ts` with `expireSubscription`.
- [ ] **Step 5: Run the whole DB suite.**
  Run: `./scripts/db-reset.sh && npm run test:db`
  Expected: all pass.
- [ ] **Step 6: Commit** the migration, the new test, and the fixture and test updates: `feat(db): owner subscriptions with a 14-day premium trial, bank-transfer payment and daily sweep`.

### Task 2: Notification copy and the daily sweep

**Files:**
- Modify: `src/lib/notifications/templates.ts`, `src/app/api/cron/outbox/route.ts`
- Test: `tests/unit/notification-templates.test.ts`, `tests/unit/cron-outbox-route.test.ts`

**Interfaces:**
- Consumes: `sweep_subscriptions()` (Task 1).
- Produces: templates with `href: "/owner/subscription"`:
  - `subscription_ending`: title «اشتراكك ينتهي قريباً». Body: «تنتهي فترتك التجريبية بعد N أيام…» when `trial`, else «ينتهي اشتراكك بعد N أيام…», ending «جدّد الآن لتبقى خدماتك مفعّلة».
  - `subscription_expired`: title «انتهى اشتراكك». Body: «توقفت الخدمات الإضافية في شاليهاتك. الحجوزات تعمل كالمعتاد. فعّل اشتراكك لإعادتها».
  - `subscription_confirmed`: title «تم تفعيل اشتراكك». Body: «اشتراكك في باقة {plan} فعّال حتى {date}».
  - `subscription_rejected`: title «لم نتمكن من تأكيد التحويل». Body: «السبب: {reason}. ارفع إيصالاً صحيحاً من صفحة اشتراكي».

- [ ] **Step 1: Failing tests.**
  - Each of the four types returns the title above and `href` `/owner/subscription`. `subscription_ending` with `{days_left: 3, trial: true}` contains «التجريبية» and «3».
  - The cron route, with the correct bearer, calls RPC `sweep_subscriptions` once before `processOutbox`. A sweep error is logged and `processOutbox` still runs.
- [ ] **Step 2:** Run `npx vitest run tests/unit/notification-templates.test.ts tests/unit/cron-outbox-route.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** The route uses `createAdminSupabase().rpc("sweep_subscriptions")` inside a try/catch. The response gains `swept: number | null`.
- [ ] **Step 4:** Run the same tests. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(notifications): subscription reminders, expiry and payment decisions`.

### Task 3: Admin — subscription receipts queue

**Files:**
- Modify: `src/lib/admin/finance.server.ts` (add `.eq("purpose", "booking")` to the transfer query, and add `subscriptionTransfers()`), `src/app/admin/finance/actions.ts`, `src/app/admin/finance/page.tsx`
- Create: `src/components/admin/finance/subscription-receipts-queue.tsx`
- Test: `tests/unit/admin-subscription-queue.test.tsx`, `tests/unit/admin-finance-loader.test.ts`

**Interfaces:**
- Consumes: `admin_confirm_subscription` and `admin_reject_subscription` (Task 1), `receiptSignedUrl(path)`, `ActForm` and `Act`.
- Produces:
  - `type AdminSubscriptionTransfer = { paymentId: string; reference: string; ownerName: string | null; ownerEmail: string | null; planName: string; amount: number; receiptUrl: string | null; uploadedAt: string }`;
  - `subscriptionTransfers(): Promise<AdminSubscriptionTransfer[]>`, covering status `receipt_review` and purpose `subscription`, oldest first, limit 100;
  - the server actions `confirmSubscription(prev, form)` and `rejectSubscription(prev, form)`, using the same `Act` shape as the booking queue.

- [ ] **Step 1: Failing tests.**
  - The queue renders reference, owner, plan, amount (`formatSAR`), «عرض الإيصال» and the two buttons. The empty list shows «لا اشتراكات بانتظار المراجعة».
  - The loader test asserts that the booking transfer query filters `purpose = booking`.
- [ ] **Step 2:** Run the two test files. Expected: FAIL.
- [ ] **Step 3: Implement.** The page shows a «إيصالات الاشتراكات» card directly after the booking receipts card. Map the errors `NOT_IN_REVIEW` → «تمت مراجعة هذا الإيصال مسبقاً» and `REASON_REQUIRED` → «اكتب سبب الرفض».
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(admin): confirm or reject owner subscription transfers`.

### Task 4: Owner — «اشتراكي» page, nav, dashboard banner, services upsell link

**Files:**
- Create: `src/lib/owner/subscription.server.ts`, `src/app/owner/subscription/page.tsx`, `src/app/owner/subscription/actions.ts`, `src/components/owner/subscription-panel.tsx`, `src/components/owner/subscription-banner.tsx`
- Modify: `src/components/app/owner-nav.tsx` (item «اشتراكي», icon `Crown`, href `/owner/subscription`, placed after «الأرباح»), `src/app/owner/page.tsx` (render the banner), `src/components/owner/services-picker.tsx` (the upsell gets a link «فعّل اشتراك Jolt المميز» → `/owner/subscription`), `src/lib/payments/bank-transfer.server.ts` (export `uploadReceiptFile(path, file)` reusing its storage and validation)
- Test: `tests/unit/subscription-panel.test.tsx`, `tests/unit/subscription-banner.test.tsx`, `tests/unit/subscription-actions.test.ts`

**Interfaces:**
- Consumes: `my_subscription`, `open_subscription_transfer` and `submit_subscription_receipt` (Task 1); `env().JOLT_BANK_*`.
- Produces:
  - `type MySubscription = { planKey: string; planName: string; status: "trialing" | "active" | "expired" | string; periodEnd: string; daysLeft: number; premium: boolean; pending: { paymentId: string; planKey: string; amount: number; reference: string; status: "initiated" | "receipt_review" } | null; lastRejection: string | null } | null`;
  - `loadMySubscription(): Promise<MySubscription>`;
  - `ownerPlans(): Promise<{ key: string; name: string; price: number; premium: boolean }[]>`;
  - actions: `startTransfer(prev, form{plan})` returns `{ ok: true } | { error: string }` and revalidates the page; `uploadSubscriptionReceipt(prev, form{payment, file})` stores at `sub/<uid>/<uuid>.<ext>` and then calls the RPC.

**UI** (match the existing owner cards):
1. **Status card.**
   - `trialing`: «أنت في الفترة التجريبية — باقي N يوم».
   - `active`: «اشتراكك فعّال حتى {date}».
   - `expired`: «انتهى اشتراكك — الخدمات الإضافية متوقفة».
   - `null` (no approved chalet yet): «تبدأ فترتك التجريبية المجانية (14 يوماً) فور اعتماد أول شاليه لك».
2. **Two plan cards.** Premium is highlighted with the badge «الأكثر ربحاً» and the line «تفتح لك سوق الخدمات وتزيد أرباحك». The basic card notes «لا تشمل الخدمات الإضافية». Each has a «اختر» button that calls `startTransfer`.
3. **When `pending` is set: a transfer card** showing IBAN (with copy), beneficiary, bank, the exact amount and reference, and the hint «اكتب الرقم المرجعي في ملاحظة التحويل». Then:
   - `initiated`: a receipt upload form;
   - `receipt_review`: «إيصالك قيد المراجعة، سنبلغك فور التأكيد».
4. **When `lastRejection` is set:** a red note «رُفض الإيصال السابق: {reason}».

**Banner on `/owner`:**
- shown when `trialing` with `daysLeft <= 14` («باقي N يوم على نهاية تجربتك المجانية — فعّل اشتراكك») or when `expired`;
- links to `/owner/subscription`;
- hidden when `active` with more than 3 days left.

- [ ] **Step 1: Failing tests.**
  - Panel: each of the 4 status texts; premium card badge text; the pending `initiated` state shows the IBAN, amount and upload form; `receipt_review` shows the review text; the rejection note.
  - Banner: shown and hidden per the rules above.
  - Actions:
    - a bad file type returns «الملف يجب أن يكون صورة أو PDF.»;
    - the path matches `^sub/<uid>/`;
    - the RPC error `IN_REVIEW` maps to «لديك إيصال قيد المراجعة».
- [ ] **Step 2:** Run the three test files. Expected: FAIL.
- [ ] **Step 3: Implement** to the Interfaces and UI above. The page has a `loading` state via the existing `src/app/owner/loading.tsx`.
- [ ] **Step 4:** Run the tests, then the full unit suite, `npx tsc --noEmit` and `npx eslint .`. Expected: all pass.
- [ ] **Step 5: Commit:** `feat(owner): my subscription page with trial status, plans and bank-transfer payment`.

### Task 5: e2e, live migration, walkthrough, deploy

- [ ] **Step 1: Run e2e.** `pkill -f next-server; NODE_USE_ENV_PROXY=1 npm run build && npm run test:e2e`. Expected: all pass. Fix any test that relied on `selected_plan_id` granting premium.
- [ ] **Step 2: Apply 0033 live** with `apply_migration`.
  - Verify the demo owner got a `trialing` row and `services_open_at(demo-chalet)` is still true.
  - Run `get_advisors` (security): no new issues beyond the intended authenticated RPC grants.
- [ ] **Step 3: Live walkthrough** on a local build pointed at live, then clean up:
  - owner opens `/owner/subscription`, picks premium, uploads a small PDF receipt;
  - admin sees it in finance and confirms;
  - the owner page shows active plus the notification.

  Delete the test payment, receipt, invoice and storage object. Restore the demo owner's row to `trialing`. Verify 0 leftover rows.
- [ ] **Step 4: Final review.** A whole-branch review by a fresh reviewer. Fix Critical and Important findings RED→GREEN.
- [ ] **Step 5: Merge and push.** Fast-forward merge to `main`, then push `origin` and `live`. Confirm the Vercel deployment is READY.
