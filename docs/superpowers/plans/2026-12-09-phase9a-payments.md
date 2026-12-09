# Phase 9A — Payment Layer (Moyasar Sandbox), Refunds, Ledger and Settlements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When `online_payments` is on and a gateway is configured, guests pay online for stay bookings and service orders. Payment happens on Moyasar's hosted invoice page (sandbox in development). The server alone decides that a payment is paid.

What happens after payment:
- Bookings confirm (instant) or wait for the owner (request).
- Orders reach the provider.
- Rejections, expiries, cancellations and late payments refund automatically.
- Every movement is posted to the append-only ledger.
- Owners and providers see their balances on «الأرباح» and add a bank account.

The admin can:
- verify bank accounts
- approve and mark weekly payouts as sent
- record manual payments and receivable settlements
- open and resolve disputes, which freeze the payment's funds
- retry refunds

With the flag off, every flow behaves exactly as today.

**Architecture:**
- **Database:** every money rule lives in `SECURITY DEFINER` RPCs, in migrations 0023 (payments), 0024 (refunds and earning) and 0025 (settlements).
  - Server-only RPCs are granted to `service_role`. They are called through `createAdminSupabase()`, which needs `SUPABASE_SERVICE_ROLE_KEY`.
- **Gateway calls:** the database never calls HTTP. Next.js talks to the gateway through a `PaymentGateway` adapter: `MoyasarGateway` (fetch with HTTP basic auth) and `ManualGateway`. It then reports results back to the RPCs.
- **Refunds:** the RPCs write refunds as `pending` rows. The server executes them right after the action that caused them, and again on later guest page loads, the admin finance page, and the admin retry button. See Ruling R4.

**Tech Stack:** Next.js 16 App Router (Server Actions, Route Handlers), Supabase Postgres (RLS, pg_cron, private Storage), Zod 4, Vitest + Playwright. Moyasar REST API v1 (Invoices, Payments, Refund).

**Spec:** `docs/superpowers/specs/2026-12-08-jolt-platform-design.md`. Relevant sections:
- §6 Money (`payments`, `payment_allocations`, `ledger_entries`, `refunds`, `disputes`, `bank_accounts`, `payouts`)
- §7.2, §7.3 (pay paths)
- §8.1–§8.6 (principles, adapter, split, stays, settlement, refunds)
- §8.7 (note only)
- §10 (`online_payments`)
- §16 step 9

**Moyasar facts used** (read from docs.moyasar.com on 2026-12-09: `/api/authentication`, `/api/invoices/01-create-invoice`, `/api/invoices/04-show-invoice`, `/api/payments/05-refund-payment`, `/guides/card-payments/test-cards`):
- **Base URL and auth:** `https://api.moyasar.com/v1`. HTTP Basic: username = secret key, password empty. Test keys are `sk_test_` and `pk_test_`.
- **`POST /invoices`:**
  - Request: `{amount (halalas, ≥100), currency "SAR", description, callback_url, success_url, back_url, expired_at, metadata}`.
  - Response: `{id, status: initiated|paid|failed|refunded|canceled|on_hold|expired|voided, url, …}`.
  - `callback_url` gets a POST with the invoice object when it is paid. It is a notification only and is not trusted.
  - `success_url` is where the payer is redirected after paying.
- **`GET /invoices/:id`:** returns `payments[]`. Each payment has `{id, status: initiated|paid|authorized|failed|refunded|captured|voided|verified|expired, amount, fee (estimated, incl. VAT), refunded, currency}`.
- **`POST /payments/:id/refund {amount?}`:** a full or partial refund. The response is the payment, with `refunded` updated.
- **Sandbox cards:** mada `4201320111111010` is paid; `4201320000013020` fails.

## Global Constraints

- **Layout and language:** Arabic-first, RTL, mobile-first. No horizontal scroll at 360px on any new page.
- **Money:** integer halalas everywhere. Shares and fee splits are floored for the owner (and the platform), and the provider takes the remainder (as Phase 8 R3).
- **No card data on our side:** the payer pays on Moyasar's hosted page (§8.1.1).
- **No paid status without server verification:**
  - `paid` is set only from the gateway's own answer to a server request by id (`GET /invoices/:id`) (§8.1.2).
  - The redirect and the callback POST only trigger that request.
- **Append-only ledger:**
  - Every transaction balances to 0 through `post_ledger`.
  - Corrections are reversing transactions with a memo (§8.1.3).
- **Test separation:**
  - `sk_test_` keys mark payments and their booking or order `is_test`.
  - `env.ts` already refuses test keys in production and live keys in development (§8.1.4).
  - Owner and admin totals exclude `is_test`.
- **Commission snapshot:** unchanged from Phase 8 (§8.1.5).
- **Stays:** no commission. The owner gets the amount minus the gateway fee (§8.4).
- **Delivery fee:** goes to the provider (§8.3).
- **Payable timing:**
  - Earnings become payable 3 days after they are earned: order completion, or stay check-out (§8.5).
  - No payout to a bank account that is not `verified` (§8.5).
- **Flag off:**
  - `online_payments` off means the cash and request flows behave exactly as today, and the online method stays «قريباً».
  - Flag on with no configured gateway behaves as off. Use `paymentsAvailable()`; never trust the flag alone.
- **Out of scope:**
  - bank-transfer payments and receipts (plan 9B)
  - subscription billing (deferred by the user)
  - Moyasar split payouts (no contract)
  - admin commission editor, map, audit log UI and complaints (Phase 10)
  - SMS and WhatsApp delivery (Phase 11; notifications go to the outbox)
- **Data hygiene:** no sample data live. Walkthrough data is deleted afterwards, except append-only ledger lines, which stay `is_test`. Flags are restored.
- **Shim:** never deploy `supabase/shim/auth_shim.sql` to live.
- **Commits:** standard trailers; no model ids.

## Rulings (decided while planning)

- **R1 — Hosted invoice page, not Moyasar.js:**
  - `createPayment` creates a Moyasar invoice and returns its `url`; `payments.gateway_payment_id` = invoice id.
  - The card payment id that is actually paid is read from `invoice.payments[]` and stored in `payments.raw`. Refunds use it.
  - Why: no card UI to build or audit, and 3DS is handled by Moyasar.
- **R2 — Verification is by fetch:**
  - The callback POST body and the `success_url` redirect are untrusted triggers.
  - The server fetches `GET /invoices/:id` with the secret key and passes the result to `confirm_payment`.
  - No webhook secret is needed; §8.1.2 allows «بطلب مباشر لواجهة ميسّر بالمعرّف».
- **R3 — Ledger accounts and transactions:** sign convention as Phase 8 (positive = owed to the account holder or income; negative = asset or expense). New accounts: `gateway`, `fees`, `guest_funds`. With amount A and fee F:
  - **paid:** `gateway −(A−F)`, `fees −F`, `guest_funds +A`
  - **earned:** `guest_funds −A`, `fees +F`, then each beneficiary `+net` (nets sum to A−F)
  - **refund R** (before earned): `guest_funds −R`, `gateway +R`. The fee is not returned; it stays as the platform's expense in `fees`.
  - **payout X:** each account in the payout's `breakdown` `−amount`, `gateway +X`
  - **chargeback lost:** reverse «earned» if it was posted, then `guest_funds −A`, `gateway +A`

  All transactions use `ref_type = 'payment'`, `ref_id = payment id`. Payouts use `ref_type = 'payout'`.
- **R4 — Refund execution:**
  - RPCs only insert `refunds(status 'pending')`. `run_pending_refunds()` in Next.js executes them.
  - Before calling the gateway it re-fetches the payment and compares `refunded`, so a retry never refunds twice.
  - It runs after the causing action, on `/t` and `/o` loads, on `/admin/finance` load and on «إعادة المحاولة».
  - No `pg_net`.
- **R5 — Bookings online:**
  - `create_booking_request` gets `p_online boolean`. The server passes `paymentsAvailable()`; the DB also checks the flag.
  - Online: `pending_payment` with `hold_expires_at = now() + 15 min` (§6). Paid → `confirmed` (instant) or `pending_approval` with a 24 h hold (request).
  - Owner reject, approval expiry and owner cancellation of a paid booking → full refund.
- **R6 — Guest cancellation:**
  - `/t/[token]` gets «إلغاء الحجز» for a paid `confirmed` booking before check-in.
  - The refund comes from `cancellation_policy_snapshot`: the first rule, in descending `days_before`, where days before check-in (Riyadh dates) ≥ `days_before`.
  - Its percentage applies to the amount paid. The rest is earned by the owner at once. A preview is shown before confirming.
- **R7 — Fee bearer:**
  - Orders: `commission_snapshot.fee_bearer` is `{mode:'proportional'}` (default: owner fee = floor(F·o/(o+p)), provider the rest) or `{mode:'fixed', owner_pct}` (basis points; provider the rest). The platform bears no fee.
  - Stays: the owner bears the whole fee.
- **R8 — Earning:** at order completion (provider «اكتمل» or Phase 8 auto-complete) and at stay check-out, via cron `complete_finished_stays()`, which also sets the booking to `completed`. Paid orders replace Phase 8's cash-receivable lines with the «earned» transaction.
- **R9 — Payouts:**
  - Cron `generate_payouts()` runs every Sunday 06:00 Asia/Riyadh.
  - One `pending` payout per beneficiary with available > 0 and a `verified` default bank account; `breakdown` = the aged balance per account.
  - Admin «اعتماد», then «تم التحويل» + bank reference, posts the payout transaction and notifies.
  - Approval re-checks that the bank account is still `verified` and unchanged since generation.
  - Method `bank_transfer` only.
- **R10 — Cash receivable netting:**
  - A provider's available amount = aged `provider:<id>` + aged `cash_receivable:<id>`. Negative means no payout.
  - The admin can record a provider's settlement transfer: `cash_receivable +X`, `gateway −X`.
- **R11 — Disputes are admin-entered** (no Moyasar dispute API was found in the docs read).
  - Open → the payment's lines are excluded from available («مجمّد»).
  - Won → released. Lost → reversal per R3, payment `disputed` → `refunded`.
- **R12 — Manual payment:** the admin records a paid manual payment (fee 0, bank or cash reference) for a booking in `pending_payment` or `pending_approval`. It advances like a gateway payment. Refunds of manual payments are executed by the admin entering a bank reference.
- **R13 — Bank account proof:** an optional document in a new private bucket `bank-docs`. Holders upload; the admin opens it with a signed URL. Editing the IBAN or name sends a verified account back to `pending` (existing guard).
- **R14 — Late payment:** a payment confirmed after its hold expired (or for an order no longer `pending_payment`) is recorded `paid` and refunded in full at once. The booking or order stays as it is.
- **R15 — Service orders online:**
  - `order_context` allows `online` when the flag is on and the provider accepts online. The server passes `p_online_ok = paymentsAvailable()`.
  - The order is created `pending_payment` with a new `pay_by = now() + 15 min`.
  - Paid → `awaiting_provider` with `respond_by = now() + 15 min` and the provider alert.
  - Reject or expiry → full refund.

## Review Focus

1. **The return redirect, the callback POST and a page load all confirm the same invoice at once.** Exactly one `paid` transition, one ledger transaction and one status advance. → Task 1 test «confirm_payment is idempotent and serialised».
2. **The gateway answer does not match.** A different amount or currency, an invoice whose metadata names another payment, or a `paid` payment inside a `failed` invoice: nothing advances and the payment stays `initiated` with the raw answer kept. → Task 1 test «confirm_payment refuses mismatches»; Task 4 test «syncPayment picks the paid payment and checks metadata».
3. **The guest pays after the 15-minute hold expired, possibly after someone else booked the dates.** The payment is recorded, refunded in full automatically, and the guest sees «انتهت مهلة الدفع وسيُعاد المبلغ». → Task 1 test «a payment after the hold is refunded in full».
4. **The refund call fails or times out after Moyasar actually refunded.** The retry re-reads `refunded` and does not refund twice; a failed refund stays visible and retryable. → Task 4 test «runPendingRefunds never refunds twice».
5. **A payout for a beneficiary whose IBAN was edited after generation, or whose funds are under an open dispute.** Approval is refused, or the frozen amount is left out. → Task 3 tests «approval re-checks the bank account» and «open disputes freeze».

---

### Task 1: Migration 0023 — payments core

**Files:**
- Create: `supabase/migrations/0023_payments.sql`
- Test: `tests/db/payments.test.ts`
- Modify: `tests/db/fixtures.ts` (add `paidReadyBooking(c, {mode})` and `onlineOrder(c)` helpers)

**Interfaces:**
- Produces (service_role only unless noted):
  - `service_orders.pay_by timestamptz`, granted to authenticated like the other columns (0021 column grants).
  - `create_booking_request(p_property, p_check_in, p_check_out, p_period, p_name, p_phone, p_code, p_guests, p_notes, p_online boolean) → (reference, tracking_token, error, payment_required boolean)`. Replaces the 9-argument version, which is dropped; anon and authenticated execute.
  - `create_service_order_qr(…, p_online_ok boolean)` and `create_service_order_booking(…, p_online_ok boolean)`. Same returns plus `payment_required boolean`; old signatures dropped.
  - `open_payment(p_purpose text, p_token text) → table(payment_id uuid, amount bigint, description text, reference text)`:
    - `p_purpose` is `booking` or `service_order`; `p_token` is the target's tracking token.
    - Reuses the target's latest `initiated` payment, else inserts one (`gateway 'moyasar'`).
    - Raises `NOT_PAYABLE` unless the target is `pending_payment` within its hold.
  - `attach_gateway_payment(p_payment uuid, p_gateway_id text, p_is_test boolean) → void`
  - `confirm_payment(p_payment uuid, p_gateway_id text, p_status text, p_amount bigint, p_currency text, p_fee bigint, p_raw jsonb) → text`:
    - Returns `'paid' | 'failed' | 'late_refund' | 'noop'`.
    - Raises `AMOUNT_MISMATCH`, `GATEWAY_MISMATCH`.
  - `payment_for_target(p_token text) → jsonb` (anon): `{status, reference, amount, refund_status, refunded}` for `/t` and `/o`.
- Consumes: `post_ledger(jsonb)` (0005), `expire_stale_bookings()` (0015), `expire_stale_orders()` and `order_context` (0020), the 0022 `finish_order`.

- [ ] **Step 1: Write the failing tests** in `tests/db/payments.test.ts`:
  - «online booking request starts pending_payment for 15 minutes; offline stays as before»:
    - With the `online_payments` flag on and `p_online = true`: status `pending_payment`, `hold_expires_at` within 15 min ± 5 s, `payment_required = true`.
    - With `p_online = false` (flag on or off): `pending_approval`, a 24 h hold, `payment_required = false`.
    - `p_online = true` with the flag off raises `PAYMENTS_CLOSED`.
  - «confirm_payment advances an instant booking to confirmed and a request booking to pending_approval» (via `open_payment` → `attach_gateway_payment` → `confirm_payment('paid', A, 'SAR', F)`):
    - Payment `paid`, `verified_at` set.
    - The «paid» ledger transaction: `[gateway −(A−F), fees −F, guest_funds +A]`, ref_type `payment`.
    - Booking `payment_status = 'paid'`.
    - Owner in-app `booking_paid`; guest sms `booking_confirmed` or `booking_received`.
  - «confirm_payment is idempotent and serialised»:
    - Two connections confirm the same payment concurrently. One returns `paid`, the other `noop`.
    - One ledger transaction; the booking advanced once.
  - «confirm_payment refuses mismatches»:
    - Amount A−1 raises `AMOUNT_MISMATCH`; currency `USD` raises `AMOUNT_MISMATCH`; a gateway id different from the attached one raises `GATEWAY_MISMATCH`.
    - In every case the payment stays `initiated` with no ledger lines.
  - «a failed payment leaves the hold; the guest can pay again»:
    - `confirm_payment('failed')` gives payment `failed` and the booking still `pending_payment`.
    - A second `open_payment` returns a new payment id.
  - «a payment after the hold is refunded in full»:
    - Expire the hold (`hold_expires_at` in the past, then `expire_stale_bookings()`), then confirm `paid`.
    - Returns `late_refund`; payment `paid`; a `refunds` row (`pending`, amount A, reason `late_payment`); the booking stays `expired`.
  - «online order: pending_payment until paid, then the provider's 15 minutes start»:
    - `create_service_order_qr(… 'online' …, p_online_ok = true)` gives `pending_payment`, `pay_by` set, `respond_by` null.
    - After confirm: `awaiting_provider`, `respond_by` ≈ now()+15 min, provider in-app `service_order_new`.
    - With `p_online_ok = false`, method `online` raises `ONLINE_UNAVAILABLE`.
  - «unpaid online orders expire at pay_by without notifying the provider».
  - «test payments mark their target is_test»: `attach_gateway_payment(…, true)` then paid gives booking `is_test = true`, payment `is_test = true`.
  - «only the server can open or confirm payments»: anon and authenticated get permission denied on `open_payment`, `attach_gateway_payment`, `confirm_payment`.
  - «payment_for_target shows a guest only their own payment summary»: an unknown token returns null.
- [ ] **Step 2: Run them to see them fail**
  - Run: `./scripts/db-reset.sh && npx vitest run --config vitest.db.config.ts tests/db/payments.test.ts`
  - Expected: FAIL (functions missing).
- [ ] **Step 3: Implement `0023_payments.sql`:**
  - **Locking:** `confirm_payment` locks the payment row `for update`. Non-`initiated` → `noop`. It compares amount, currency `SAR` and gateway id, then locks the target row.
  - **Status mapping:** the gateway status `paid` or `captured` → `paid`; `failed`, `voided` or `expired` → `failed`; anything else → `noop`.
  - **Advancing the target:**
    - booking `pending_payment` → `confirmed` (`booking_mode = 'instant'`) or `pending_approval` (24 h hold)
    - order `pending_payment` → `awaiting_provider` (`respond_by = now() + 15 min`)
  - **Expiry:** `expire_stale_orders` also sets `expired` on `pending_payment` orders past `pay_by`, with no provider notification. `expire_stale_bookings` already expires `pending_payment` holds.
  - **Late payments (R14):** insert into `refunds` directly here (Task 2's `request_refund` reuses the same insert).
  - **Guards:** set the `jolt.order_rpc` flag before order updates.
- [ ] **Step 4: Run the tests to see them pass.** Then run the full DB suite (`npm run test:db`). Expected: all green; Phase 6 and 8 tests are updated only for the new argument (`p_online`/`p_online_ok = false`).
- [ ] **Step 5: Commit** `feat(db): payments core — online booking and order holds, verified confirmation, late-payment refund`.

### Task 2: Migration 0024 — refunds, earning, allocations

**Files:**
- Create: `supabase/migrations/0024_refunds_earning.sql`
- Test: `tests/db/refunds-earning.test.ts`

**Interfaces:**
- Produces:
  - `request_refund(p_payment uuid, p_amount bigint, p_reason text) → uuid` (internal)
  - `pending_refunds(p_payment uuid default null) → table(refund_id, payment_id, gateway, gateway_payment_id, card_payment_id, amount, payment_amount, already_refunded)` (service_role)
  - `mark_refund(p_refund uuid, p_ok boolean, p_gateway_refund_id text, p_refunded_total bigint, p_raw jsonb) → void` (service_role). On ok:
    - refund `sent`
    - ledger «refund»
    - payment `refunded` when its sent refunds total the amount, else `partially_refunded`
    - booking `payment_status` the same
    - guest sms `refund_sent`
  - `earn_payment(p_payment uuid) → void` (internal): idempotent; writes `payment_allocations` and the «earned» transaction per R3 and R7.
  - `complete_finished_stays() → int` (cron `jolt-complete-stays`, every 15 min)
  - `guest_cancel_booking(p_token text, p_confirm boolean) → jsonb {refund, pct, paid}` (anon): preview when `p_confirm` is false; with true it cancels and requests the refund.
  - Modified:
    - `owner_decide_booking`: reject or cancel of a paid booking → full refund.
    - `expire_stale_bookings`: a `pending_approval` booking with a paid payment → full refund.
    - `provider_order_action`: reject → full refund.
    - `expire_stale_orders`: a paid `awaiting_provider` order → full refund.
    - `finish_order` (0022): a paid online order → `earn_payment` instead of cash lines. The commission row is unchanged.
- Consumes: Task 1's payments rows and ledger accounts.

- [ ] **Step 1: Write the failing tests** in `tests/db/refunds-earning.test.ts`:
  - «owner rejecting a paid request booking refunds it in full»:
    - A `pending` refund of A.
    - `mark_refund(ok, total A)` gives payment `refunded`, ledger `[guest_funds −A, gateway +A]`, booking `payment_status 'refunded'`.
  - «provider rejecting or not answering a paid order refunds it in full».
  - «completing a paid order earns it with the fee split»:
    - Price 30000, delivery 5000, F = 875, rule 7333/2667/0.
    - o = floor(30000·0.2667) = 8001; p = 35000 − 8001 = 26999; owner fee = floor(875·8001/35000) = 200; provider fee 675.
    - Allocations: owner `{gross 8001, fee 200, net 7801}`, provider `{gross 26999, fee 675, net 26324}`, platform `{gross 0, fee 0, net 0}` (omitted when zero).
    - Ledger «earned»: `[guest_funds −35000, fees +875, owner +7801, provider +26324]`.
    - No `cash_receivable` line.
  - «fixed fee bearer»: `fee_bearer {mode:'fixed', owner_pct: 5000}` gives owner fee 437 and provider 438.
  - «a paid stay is earned at check-out and the booking completes»:
    - `complete_finished_stays()` after check-out gives booking `completed`, ledger `[guest_funds −A, fees +F, owner +(A−F)]`.
    - Running it twice adds nothing.
  - «guest cancellation follows the snapshot policy»:
    - Policy `[{7,100},{3,50},{0,0}]`, check-in in 5 days: the preview gives `{pct 50, refund A/2}`.
    - Confirming cancels, requests refund A/2, and earns the rest for the owner (`owner +(A − A/2 − F)`).
    - Check-in in 10 days: 100%. Within 1 day: 0% (no refund row).
    - Not cancellable when unpaid or already started: `NOT_CANCELLABLE`.
  - «earn_payment is idempotent».
  - «refunds can never exceed the amount paid»: requesting more than remains raises `REFUND_TOO_LARGE`.
  - «only the server marks refunds»: permission denied for anon and authenticated.
- [ ] **Step 2: Run them to see them fail.** Run: `npx vitest run --config vitest.db.config.ts tests/db/refunds-earning.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `0024_refunds_earning.sql`.**
  - `earn_payment` guard: a «earned» transaction already exists for the payment, or the payment is not `paid`/`partially_refunded` → return.
  - Guest cancel earning: owner net = remaining − F, so the fee is borne by the owner, as for stays.
  - Days before check-in: `(lower(stay) at time zone 'Asia/Riyadh')::date - riyadh_today()`.
- [ ] **Step 4: Run them to see them pass,** then the full DB suite. Expected: green.
- [ ] **Step 5: Commit** `feat(db): refunds on reject/expiry/cancel, earning with fee split, stay completion`.

### Task 3: Migration 0025 — settlements: bank accounts, balances, payouts, disputes, manual money

**Files:**
- Create: `supabase/migrations/0025_settlements.sql`
- Test: `tests/db/settlements.test.ts`

**Interfaces:**
- Produces:
  - Column `payouts.breakdown jsonb not null default '[]'`.
  - Columns `payouts.bank_account_snapshot jsonb` (iban and name at generation).
  - Private bucket `bank-docs` with object policies. A holder writes `bank-docs/<holder_type>/<holder_id>/*`; the admin reads.
  - `my_balance() → jsonb {pending, available, frozen, in_payouts}` (authenticated; owner or provider of the caller):
    - `pending`: earned < 3 days ago
    - `available`: aged, not frozen, minus open payouts
    - `frozen`: lines of payments with an open dispute
  - `generate_payouts() → int` (cron `jolt-weekly-payouts`, `0 3 * * 0` UTC = Sunday 06:00 Riyadh)
  - `admin_payout_action(p_payout uuid, p_action text, p_reference text) → void`:
    - `approve`: pending → approved. Re-checks the account is `verified` and still matches the snapshot, else raises `BANK_ACCOUNT_CHANGED`.
    - `sent`: approved → sent. Needs a reference; ledger «payout»; beneficiary in-app `payout_sent`.
    - `failed`: no ledger.
  - `admin_verify_bank_account(p_account uuid, p_decision text) → void` (`verified` or `rejected`)
  - `admin_open_dispute(p_payment uuid, p_notes text) → uuid` and `admin_resolve_dispute(p_dispute uuid, p_outcome text) → void` (`won` or `lost`)
  - `admin_record_manual_payment(p_booking uuid, p_reference text) → uuid`: a `manual` payment, then `confirm_payment` semantics with fee 0.
  - `admin_mark_manual_refund(p_refund uuid, p_bank_reference text) → void`: calls `mark_refund` for manual payments.
  - `admin_record_receivable_payment(p_provider uuid, p_amount bigint, p_reference text) → void` (R10)
  - Admin RPCs raise `NOT_ALLOWED` for non-admins.
- Consumes: Tasks 1 and 2.

- [ ] **Step 1: Write the failing tests** in `tests/db/settlements.test.ts`:
  - «balances age for 3 days»: an earning dated now is `pending`; backdating its ledger lines 4 days (as postgres) makes it `available`.
  - «a provider's cash receivable nets against earnings»: earnings 26324 aged plus receivable −8001 gives available 18323.
  - «payouts are generated only for verified accounts with a positive available»:
    - An unverified account gives no payout; after verification one `pending` payout with amount = available.
    - `breakdown` lists per-account amounts summing to it.
    - A second run creates no duplicate while one is open.
  - «approval re-checks the bank account»: editing the IBAN after generation makes `approve` raise `BANK_ACCOUNT_CHANGED`.
  - «sending a payout posts the ledger and empties the balance»:
    - `sent` with reference: ledger `[provider −26324, cash_receivable +8001, gateway +18323]`, available 0.
    - `sent` without a reference raises `REFERENCE_REQUIRED`.
  - «open disputes freeze»: an open dispute on the payment moves its net to `frozen` and out of the payout; `won` releases it.
  - «a lost dispute reverses the earning»: lost gives ledger reversal plus chargeback per R3, payment `refunded`, owner balance back to 0.
  - «manual payment confirms a booking with no fee».
  - «admins only» for every `admin_*` (an owner gets `NOT_ALLOWED`, anon permission denied). «holders see only their own balance and payouts» (RLS on `payouts` as today).
  - «bank-docs objects are private to the holder and admins».
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement `0025_settlements.sql`.** The breakdown amounts are the aged available per account at generation. `sent` posts exactly `−breakdown[i]` per account plus `gateway +amount`.
- [ ] **Step 4: Run them to see them pass,** then the full DB suite.
- [ ] **Step 5: Commit** `feat(db): settlements — balances, weekly payouts, bank verification, disputes, manual money`.

### Task 4: Payments library — adapter, Moyasar client, orchestration, routes

**Files:**
- Create:
  - `src/lib/payments/gateway.ts` (types)
  - `src/lib/payments/moyasar.ts`
  - `src/lib/payments/manual.ts`
  - `src/lib/payments/available.ts`
  - `src/lib/payments/service.server.ts`
  - `src/app/api/payments/moyasar/route.ts` (callback POST)
  - `src/app/pay/return/route.ts` (GET, the `success_url`/`back_url`)
- Test: `tests/unit/moyasar.test.ts`, `tests/unit/payments-service.test.ts`
- Modify: `src/lib/env.ts` (require the `pk_` and `sk_` prefixes to match each other's mode)

**Interfaces:**
- Produces:
  - `interface PaymentGateway`:
    - `createPayment({amount, currency:'SAR', description, metadata:{payment_id}, callbackUrl, successUrl, backUrl, expiresAt}): Promise<{id; redirectUrl}>`
    - `getPayment(id): Promise<{id; status: 'paid'|'failed'|'pending'; amount; currency; fee; cardPaymentId: string|null; refunded; metadata; raw}>` (the invoice view: the paid entry of `payments[]`; fee and refunded from it)
    - `refund(cardPaymentId, amount): Promise<{refundId; refundedTotal; raw}>`
  - `class MoyasarGateway implements PaymentGateway` (`constructor(secretKey, fetchImpl = fetch)`; 15 s timeout via `AbortSignal.timeout`)
  - `manualGateway`, whose `createPayment` throws (manual payments start in the admin RPC)
  - `paymentsAvailable(): Promise<boolean>`: the flag `online_payments` is on, `MOYASAR_SECRET_KEY` is set, and `SUPABASE_SERVICE_ROLE_KEY` is set
  - `startPayment(purpose: 'booking'|'service_order', token: string): Promise<{redirectUrl} | {error: string}>`
  - `syncPayment(paymentId: string): Promise<'paid'|'failed'|'late_refund'|'noop'|'pending'>`
  - `runPendingRefunds(paymentId?: string): Promise<{sent; failed}>`
- Consumes: Task 1 to Task 3 RPCs through `createAdminSupabase()`.

- [ ] **Step 1: Write the failing tests:**
  - `moyasar.test.ts` (fetch mocked):
    - «createPayment posts an invoice with basic auth and halalas»: Authorization `Basic base64("sk_test_x:")`; body `{amount: 35000, currency: 'SAR', metadata: {payment_id}, success_url, back_url, callback_url, expired_at}`; returns `{id, redirectUrl: url}`.
    - «getPayment picks the paid payment and checks metadata»: an invoice with `[failed, paid]` payments gives `status 'paid'`, `cardPaymentId` of the paid one, `fee` from it. All failed gives `'failed'`. `initiated` gives `'pending'`.
    - «refund posts the amount to the card payment».
    - «non-2xx answers throw GatewayError with Moyasar's message».
  - `payments-service.test.ts` (a fake gateway and a fake admin client):
    - «startPayment opens, creates and attaches; NOT_PAYABLE becomes a friendly error».
    - «syncPayment refuses an invoice whose metadata names another payment».
    - «syncPayment confirms and then runs that payment's refunds».
    - «runPendingRefunds never refunds twice»: the gateway already shows `refunded ≥ already_refunded + amount`, so `mark_refund(ok)` is called without calling `refund()`.
    - «a refund failure is recorded and retried later».
  - env test: «a pk_live with an sk_test is refused».
- [ ] **Step 2: Run them to see them fail.** Run: `npx vitest run tests/unit/moyasar.test.ts tests/unit/payments-service.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement them.**
  - The callback route reads `id` from the JSON body, finds our payment by `gateway_payment_id`, calls `syncPayment`, and always answers 200.
  - `/pay/return?p=<payment id>` syncs, then redirects to `/t/<token>` or `/o/<token>` with `?paid=1`.
  - Neither route trusts query or body status.
- [ ] **Step 4: Run them to see them pass,** then `npm test`.
- [ ] **Step 5: Commit** `feat(payments): gateway adapter, Moyasar client, verified sync, idempotent refunds`.

### Task 5: Guest payment UI — booking, tracking, orders

**Files:**
- Modify:
  - `src/app/c/[slug]/actions.ts` (`submitRequestAction` passes `p_online`, then `startPayment` → redirect)
  - `src/components/booking/booking-panel.tsx` (button «متابعة للدفع» when online)
  - `src/app/t/[token]/page.tsx` and its actions (payment card, «ادفع الآن», `?paid=1` banner, «إلغاء الحجز» with preview)
  - `src/app/c/[slug]/services/actions.ts`, `src/app/t/[token]/actions.ts` (orders online)
  - `src/components/orders/order-form.tsx` (online is selectable when `onlineAvailable`)
  - `src/app/o/[token]/page.tsx` (pending payment, pay, refund status)
- Create: `src/components/payments/payment-card.tsx`, `src/components/payments/cancel-booking.tsx`, `src/lib/payments/copy.ts` (status copy)
- Test: `tests/unit/payment-card.test.tsx`, `tests/unit/cancel-booking.test.tsx`; extend `tests/unit/order-form.test.tsx` and `tests/unit/booking-panel.test.tsx`

**Interfaces:**
- Consumes: `paymentsAvailable`, `startPayment`, `syncPayment`, `runPendingRefunds` (Task 4); `payment_for_target`, `guest_cancel_booking` (Tasks 1 and 2).
- Produces: `PaymentCard({payment, holdUntil, pay})` and `CancelBooking({preview, cancel})`.

- [ ] **Step 1: Write the failing tests:**
  - «PaymentCard shows the amount, the hold countdown and «ادفع الآن» while pending; «تم الدفع» when paid; «سيُعاد المبلغ» / «أُعيد المبلغ» for refunds»
  - «CancelBooking shows the policy refund before confirming» (preview `{pct 50, refund 50000}` shows «سيُعاد لك 500 ر.س (50٪)», with a confirm dialog)
  - «the order form lets online be chosen only when online payments are available» (without it, «قريباً» as today)
  - «the booking panel says «متابعة للدفع» when payment is required»
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement the components and wire the pages.**
  - `/t` and `/o` loads call `syncPayment` for a pending attempt older than 10 s, and `runPendingRefunds(paymentId)`. Both are cheap no-ops when nothing is pending.
- [ ] **Step 4: Run them to see them pass;** `npm test`. Then `npm run build && npm run test:e2e`: the flag-off flows stay green.
- [ ] **Step 5: Commit** `feat(guest): online payment for bookings and orders, payment status, guest cancellation`.

### Task 6: «الأرباح» for owners and providers — balances, payouts, bank account

**Files:**
- Create:
  - `src/app/owner/(manage)/earnings/page.tsx`, `src/app/provider/earnings/page.tsx`
  - `src/components/finance/balance-cards.tsx`, `src/components/finance/payouts-list.tsx`, `src/components/finance/earnings-list.tsx`, `src/components/finance/bank-account-form.tsx`
  - `src/lib/finance/data.server.ts`, `src/lib/finance/schemas.ts`, `src/app/finance/actions.ts` (`saveBankAccount`, `uploadBankDoc`)
- Modify: `src/components/app/owner-nav.tsx`, `src/components/app/provider-nav.tsx` (link «الأرباح»)
- Test: `tests/unit/balance-cards.test.tsx`, `tests/unit/bank-account-form.test.tsx`, `tests/unit/finance-schemas.test.ts`; extend the nav tests

**Interfaces:**
- Consumes: `my_balance()`, `my_ledger`, `payouts`, `bank_accounts`, `payment_allocations` (RLS); bucket `bank-docs` (Task 3).
- Produces: `parseBankAccount(fd)` (IBAN `SA` + 22 digits after `toLatinDigits` and removing spaces, uppercase; bank name; beneficiary name; optional last 4 ID digits).

- [ ] **Step 1: Write the failing tests:**
  - «parseBankAccount accepts a spaced IBAN and Arabic digits; rejects a non-SA IBAN»
  - «balance cards show pending, available and frozen with the 3-day note»
  - «the bank form shows «قيد المراجعة» after an edit and «موثّق» when verified»
  - ««الأرباح» links to /owner/earnings and /provider/earnings»
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement them.**
  - Earnings list: completed orders' allocations for the provider, and stays and orders for the owner, with net and fee.
  - Payouts list with status and bank reference.
- [ ] **Step 4: Run them to see them pass;** `npm test`.
- [ ] **Step 5: Commit** `feat(finance): earnings pages with balances, payouts and bank account`.

### Task 7: Admin finance

**Files:**
- Create:
  - `src/app/admin/finance/page.tsx`, `src/app/admin/finance/actions.ts`
  - `src/components/admin/finance/payments-table.tsx`, `refunds-queue.tsx`, `payouts-queue.tsx`, `bank-accounts-queue.tsx`, `disputes-panel.tsx`, `manual-money-forms.tsx`
  - `src/lib/admin/finance.server.ts`
- Modify: `src/app/admin/layout.tsx` or the admin home (link «المالية»)
- Test: `tests/unit/admin-finance.test.tsx`

**Interfaces:**
- Consumes: Task 3 admin RPCs; `runPendingRefunds` and `syncPayment` (Task 4).

- [ ] **Step 1: Write the failing tests:**
  - «the payouts queue offers «اعتماد» then «تم التحويل» with a required reference»
  - «failed refunds show «إعادة المحاولة»; manual refunds ask for a bank reference»
  - «bank accounts in review show IBAN, name and a document link with «توثيق»/«رفض»»
  - «disputes can be opened on a paid payment and resolved won/lost»
  - «test payments carry an «تجريبي» badge and are excluded from the totals»
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement them.**
  - Page load runs `runPendingRefunds()` first.
  - Each action is a server action that calls the RPC with the admin's session (RLS `is_admin()`), except refund execution, which uses the service role through Task 4.
- [ ] **Step 4: Run them to see them pass;** `npm test`.
- [ ] **Step 5: Commit** `feat(admin): finance — payments, refunds, payouts, bank accounts, disputes, manual money`.

### Task 8: Live migrations and sandbox walkthrough

- [ ] **Step 1: Run the full suite:** `npm test`, `./scripts/db-reset.sh && npm run test:db`, `npm run build && npm run test:e2e`, `npx tsc --noEmit`, `npx eslint .`. Expected: all green.
- [ ] **Step 2: Apply 0023, 0024 and 0025 live.**
  - Check that the cron jobs `jolt-complete-stays` and `jolt-weekly-payouts` are active.
  - Check that the security advisors list only the intended new RPCs.
- [ ] **Step 3: Check the keys.**
  - Needed in the session environment: `MOYASAR_SECRET_KEY` (sk_test_), `MOYASAR_PUBLISHABLE_KEY` (pk_test_) and `SUPABASE_SERVICE_ROLE_KEY`.
  - If any is missing, stop the walkthrough here and report it; do not simulate.
  - The hosted page's host must be allowed by the environment; request it if the proxy refuses it.
- [ ] **Step 4: Walkthrough at 390px and 360px, with temporary data as in Phase 8.** Flags `online_payments`, `stay_bookings` and `services_marketplace` are turned on for it:
  1. **Instant booking:** pay with mada `4201320111111010` → `/t` «مؤكد», «تم الدفع».
  2. **Request booking:** pay; the owner rejects → refund sent (sandbox) → «أُعيد المبلغ».
  3. **Failed card:** `4201320000013020` → «فشل الدفع», «ادفع الآن» again.
  4. **Online order:** pay → the provider alert → complete → allocations and ledger.
  5. **Guest cancellation:** with a 50% preview.
  6. **Settlements:** age the lines by SQL → `generate_payouts()` → the admin verifies the account, approves, marks sent → `/owner/earnings` and `/provider/earnings`.
  7. **Overflow:** check at 360px on every new page.
- [ ] **Step 5: Clean up.**
  - Delete the walkthrough rows. Ledger lines stay `is_test`.
  - Restore the flags; verify 0 temporary rows remain.
  - Ledger the walkthrough; `task-done 8`.
