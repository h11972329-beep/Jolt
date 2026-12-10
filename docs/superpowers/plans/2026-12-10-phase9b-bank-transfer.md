# Phase 9B — Bank-Transfer Payments for Stay Bookings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A guest pays for a stay by bank transfer to Jolt's IBAN. They upload the receipt within 10 minutes. The owner then has 25 minutes to accept or cancel with a reason, after a reminder at 15 minutes, before the booking is confirmed automatically. An admin confirms or rejects the money by hand, and no owner earning moves before that.

**Architecture:**
- **Payments:** bank transfer is a second gateway on the 9A `payments` row (`gateway = 'bank_transfer'`). Its status moves `initiated → receipt_review → paid | failed`.
- **Bookings:** reuse the existing statuses, `pending_payment` (10-minute hold) → `pending_approval` (the owner window, driven by a new `owner_respond_by`) → `confirmed`.
- **Money:** enters the ledger only through a new admin RPC. That RPC also settles any refund or earning the booking already owes by then. Refunds are the 9A manual path, with the guest's IBAN collected on the tracking page.
- **Timers:** a per-minute cron job drives the reminder and the auto-confirm. Pages also apply them lazily when they load.

**Tech Stack:** Next.js 16 (Server Actions, cacheComponents), Supabase Postgres (SECURITY DEFINER RPCs, RLS, pg_cron, private Storage), Zod 4, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-phase9b-bank-transfer-design.md`. It builds on `docs/superpowers/plans/2026-12-09-phase9a-payments.md` (0023–0026).

## Global Constraints

- **Timers, verbatim from the spec:**
  - receipt hold: **10 minutes**
  - owner reminder: **15 minutes** after the upload
  - auto-confirm: **25 minutes** after the upload
  - owner cancel allowed until **2 hours before check-in**
  - late receipt accepted for **24 hours** after the hold expired
- **Guest stages:** after the upload the guest sees «تم استلام طلب الحجز» and the stage «بانتظار تأكيد المالك». They see «تم الحجز» only when the booking is `confirmed`.
- **Money:** no ledger line, earning or payout from a bank-transfer payment until `admin_confirm_transfer`. «رفض» means no money arrived: there is no ledger line and no refund.
- **Scope:**
  - Bank transfer applies to **stay bookings only**. Service orders stay cash while bank transfer is the mode: `paymentsAvailable()` keeps meaning Moyasar.
  - The «until 2 h before check-in» rule and the required reason apply to **bank-transfer bookings only**. Cash and Moyasar bookings behave exactly as today.
- **Mode by configuration:** Moyasar if configured (9A `paymentsConfigured`). Otherwise bank transfer, if `JOLT_BANK_IBAN`, `JOLT_BANK_BENEFICIARY` and `JOLT_BANK_NAME` are all set. Otherwise no online payment. Always behind the `online_payments` flag.
- **Receipts:**
  - Types: `application/pdf`, `image/jpeg`, `image/png`, `image/webp`. Size: at most 5 MB.
  - Stored in the private bucket `transfer-receipts`, written by the server only (service role).
  - Read through 10-minute signed URLs, issued after checking the reader is the property's owner or an admin.
- **Statuses for owner cancellation:** inside the window it is `rejected`; after confirmation it is `cancelled`. Both store the reason in `owner_note`, and both owe a full refund once the money is confirmed.
- **Money format:** halalas in the DB; IBAN as `SA` + 22 digits, normalised with `toLatinDigits` and stripped of spaces (`ibanValid` from `src/lib/onboarding/schemas.ts`).
- **UI:** Arabic-first RTL, mobile-first, no horizontal scroll at 360px.
- **Data hygiene:** no sample data live. Walkthrough data is deleted afterwards; ledger lines stay `is_test`. Flags are restored. Never deploy `supabase/shim/auth_shim.sql`.
- **Commits:** standard trailers; no model ids.

## Review Focus

1. **Double submit of the receipt form, or two uploads seconds apart.** Expect one `receipt_review` payment and one transition to `pending_approval`. The second upload replaces the receipt and sends no second owner notification. Pinned in Task 1: `second upload replaces the receipt without a second notification`.
2. **The owner presses «قبول» in the same minute the auto-confirm runs.** Expect exactly one transition, and one `booking_confirmed` message to the guest. Pinned in Task 2: `owner decision after auto-confirm is BAD_TRANSITION, one guest message`.
3. **Upload a few seconds after the 10-minute hold has passed** (expiry not yet run). Expect a late receipt: the booking is expired, not revived. Pinned in Task 1: `upload after the hold passed is a late receipt and does not revive the booking`.
4. **The guest types their refund IBAN with spaces or Arabic-Indic digits.** Expect it to be accepted, stored normalised, and rejected only if the checksum fails. Pinned in Task 4: `refund IBAN accepts spaces and Arabic digits`.
5. **The admin double-clicks «تأكيد الدفع».** Expect the second call to fail `NOT_IN_REVIEW`, with one set of ledger lines. Pinned in Task 2: `confirming twice posts the ledger once`.

---

### Task 1: Migration 0027 — bank-transfer hold, receipt upload, owner window timers

**Files:**
- Create: `supabase/migrations/0027_bank_transfer.sql`
- Modify: `tests/db/fixtures.ts` (add `bankTransferBooking`)
- Test: `tests/db/bank-transfer.test.ts`

**Interfaces:**
- Consumes (9A): `create_booking_request(..., p_online true)`, `expire_stale_bookings()`, `payments`, `transfer_receipts`, `booking_guests`, `notifications`, `asService`/`as` from `tests/db/helpers.ts`.
- Produces:
  - **Columns:**
    - `bookings.owner_respond_by timestamptz`: set on upload; non-null marks a bank-transfer booking.
    - `bookings.owner_reminded_at timestamptz`.
    - `bookings.cancel_refund_pct int`: used by Task 2.
    - `refunds.customer_name text`.
    - `transfer_receipts.superseded boolean not null default false`.
  - **Bucket:** `transfer-receipts`, private, created in the migration with no storage policies for anon or authenticated.
  - **RPCs**, executable by `service_role` only:
    - `open_bank_transfer(p_token text) returns table (payment_id uuid, amount bigint, reference text, expires_at timestamptz)`. The booking must be `pending_payment` with its hold still running. It creates or reuses its one `initiated` bank-transfer payment and sets `hold_expires_at = least(hold_expires_at, created_at + interval '10 minutes')`. Otherwise it raises `NOT_PAYABLE`.
    - `submit_transfer_receipt(p_token text, p_path text) returns jsonb` (`{ result: 'received' | 'replaced' | 'late' }`). It calls `expire_stale_bookings()` first, then takes one of three cases:

      | Case | When | What happens |
      |---|---|---|
      | Received | `pending_payment` within the hold | Payment → `receipt_review`; receipt row; booking → `pending_approval`, `payment_status = 'receipt_review'`, `owner_respond_by = now()+25 min`, `hold_expires_at = null`. Notifies the guest (`booking_received`, sms) and the owner (`booking_transfer_received`, in_app, with guest name, phone, check-in/out, total and reference). |
      | Replaced | `pending_approval` with a `receipt_review` payment | Older receipts marked `superseded`; new receipt row; no notification. |
      | Late | booking `expired` less than 24 h after its hold, payment `initiated` | Payment → `receipt_review` with `late = true`; receipt row; nothing else changes. |

      Anything else raises `NOT_ACCEPTING_RECEIPTS`.
    - `process_transfer_windows() returns int`. It calls `expire_stale_bookings()`, then, for `pending_approval` bookings with `owner_respond_by` set:
      - the reminder: when `now() >= owner_respond_by - 10 min` and `owner_reminded_at` is null, notify the owner (`booking_owner_reminder`, in_app) and set `owner_reminded_at`;
      - the auto-confirm: when `owner_respond_by <= now()`, the booking → `confirmed`; notify the guest (`booking_confirmed`, sms) and the owner (`booking_auto_confirmed`, in_app).

      Rows are locked with `for update skip locked`. It returns the number of changes.
  - **Cron:** `jolt-transfer-windows` runs `* * * * *` → `select public.process_transfer_windows()`.
  - **Fixture:** `bankTransferBooking(c, { mode?: 'instant' | 'request' }) → ReadyBooking & { payment: string }`. It creates the booking (as `paidReadyBooking`), then runs `open_bank_transfer` as the service role.

- [ ] **Step 1: Write the failing tests** in `tests/db/bank-transfer.test.ts`:
  - `open_bank_transfer holds the dates for 10 minutes and reuses its payment`: `expires_at - created_at = 10 min`. A second call returns the same `payment_id`. `payments.gateway = 'bank_transfer'` and `status = 'initiated'`.
  - `open_bank_transfer is service-role only`: calling as anon or as an authenticated user fails with `permission denied`.
  - `receipt moves the booking to the owner window and notifies both`:
    - the result is `'received'`;
    - the booking is `pending_approval`, `payment_status = 'receipt_review'`, `hold_expires_at` null, and `owner_respond_by` within 25 min ± 5 s;
    - the payment is `receipt_review`;
    - there is one `booking_transfer_received` for the owner, with a payload holding `guest_name`, `guest_phone`, `check_in` and `total`;
    - there is one `booking_received` to the guest phone.
  - `second upload replaces the receipt without a second notification`: the result is `'replaced'`. There are 2 receipt rows, the first `superseded`, and still one `booking_transfer_received`.
  - `upload after the hold passed is a late receipt and does not revive the booking`:
    - setup: set `hold_expires_at = now() - 5 s`;
    - the result is `'late'`, the booking is `expired`, and the payment is `receipt_review` with `late = true`;
    - after setting `hold_expires_at = now() - 25 h` on a fresh booking, the upload raises `NOT_ACCEPTING_RECEIPTS`.
  - `owner is reminded at 15 minutes and the booking confirms itself at 25`:
    - set `owner_respond_by = now() + 9 min` → `process_transfer_windows()` → one `booking_owner_reminder`; a second run adds none;
    - set `owner_respond_by = now() - 1 s` → status `confirmed`, one `booking_confirmed` to the guest, one `booking_auto_confirmed` to the owner.
  - `cash and Moyasar bookings are untouched by the window job`: a 9A `paidReadyBooking({ mode: 'request' })` paid via `payTarget` stays `pending_approval` after `process_transfer_windows()`.
  - `jolt-transfer-windows cron job exists`: checked only when `cron.job` exists (skip otherwise, as in the 0024 tests).
- [ ] **Step 2: Run to see it fail.** Run `./scripts/db-reset.sh && npx vitest run --config vitest.db.config.ts tests/db/bank-transfer.test.ts`. Expected: FAIL (`function public.open_bank_transfer does not exist`). Use the db test command from `package.json` `test:db` with the file filter.
- [ ] **Step 3: Write `0027_bank_transfer.sql`** with the columns, bucket, three RPCs and cron above. Use `revoke execute ... from public, anon, authenticated; grant execute ... to service_role` for each RPC. Add `bankTransferBooking` to `tests/db/fixtures.ts`.
- [ ] **Step 4: Run to see it pass.** Same command. Expected: all pass. Then run the whole `npm run test:db`: expect 214 + new tests passing.
- [ ] **Step 5: Commit** `feat(db): bank-transfer hold, receipt upload and the owner's 25-minute window`.

### Task 2: Migration 0028 — owner decisions, guest cancel, admin confirm/reject, manual refunds

**Files:**
- Create: `supabase/migrations/0028_bank_transfer_settlement.sql`
- Test: `tests/db/bank-transfer-settlement.test.ts`

**Interfaces:**
- Consumes: Task 1 columns and fixture, plus these 9A functions: `request_refund`, `refund_remaining`, `earn_payment`, `post_ledger`, `paid_payment_of`, `require_admin`, `riyadh_today`, `mark_refund`.
- Produces:
  - **`owner_decide_booking(p_booking, p_decision, p_note)`**, recreated with the same signature. Behaviour is unchanged when `owner_respond_by` is null. When it is set:
    - a blank `p_note` for `reject` or `cancel` raises `REASON_REQUIRED`;
    - `cancel` when `now() > lower(stay) - interval '2 hours'` raises `TOO_LATE_TO_CANCEL`;
    - the guest notification payload adds `reason`;
    - the refund is `refund_remaining(paid_payment_of(...))` as today, a no-op while the payment is still in review.
  - **`guest_cancel_booking(p_token, p_confirm)`**, recreated with the same signature. A confirmed bank-transfer booking whose payment is still `receipt_review` is cancellable: the preview is computed on `bookings.total`. On confirm it sets `status = 'cancelled'` and `cancel_refund_pct = pct`, with no refund and no earning yet. Everything else is unchanged.
  - **`admin_confirm_transfer(p_payment uuid, p_received bigint, p_reference text default null) returns text`**, for admins only. It requires a `bank_transfer` payment in `receipt_review`, otherwise raises `NOT_IN_REVIEW`; `p_received` must be > 0, otherwise `AMOUNT_INVALID`. It then:
    1. sets `payments.amount = p_received`, `status = 'paid'`, `verified_at`, `verified_by`, and `gateway_payment_id = nullif(btrim(p_reference), '')`;
    2. posts `gateway −p_received / guest_funds +p_received`;
    3. marks the current receipt `matched` and reviewed;
    4. sets `bookings.payment_status = 'paid'`;
    5. settles the booking, using the first rule that applies:

    | Rule | When | Settlement | Returns |
    |---|---|---|---|
    | a | `p_received < total` | `refund_remaining(…, 'underpaid')`. If the booking is `pending_approval`/`confirmed` and before check-in → `cancelled`, guest `booking_cancelled` with `reason = 'underpaid'`, owner `booking_cancelled_underpaid`. | `'underpaid'` |
    | b | `late`, or booking `expired`/`rejected`, or `cancelled` with `cancel_refund_pct` null | `refund_remaining(…, 'owner_cancelled' or 'late_payment')` | `'refunded'` |
    | c | `cancelled` with `cancel_refund_pct` set | `request_refund(pid, least(left, total * pct / 100), 'guest_cancelled')` when > 0, plus any excess; then `earn_payment(pid)` | `'guest_cancelled'` |
    | d | otherwise | Excess `p_received - total` refunded (`'overpaid'`); `earn_payment(pid)` when the booking is already `completed` | `'paid'` |
  - **`admin_reject_transfer(p_payment uuid, p_reason text) returns void`**, for admins only, on a `receipt_review` payment. It sets the payment `failed` with `gateway_note = reason` and the receipt `rejected`. A booking that is `pending_approval`/`confirmed` and before check-in → `cancelled`, with notifications: guest `booking_payment_rejected` and owner `booking_payment_rejected`, both with the reason. There are no ledger lines and no refund.
  - **`admin_mark_manual_refund`**, recreated: it accepts payments with `gateway in ('manual', 'bank_transfer')`.
  - **`guest_set_refund_iban(p_token text, p_iban text, p_name text) returns int`**, for anon and authenticated, token-validated. It requires `p_iban ~ '^SA[0-9]{22}$'` (the server normalises first) and a 2–120 character name. It sets `customer_iban` and `customer_name` on every not-sent refund of the booking's bank-transfer payments and returns the count. Zero rows raises `NO_REFUND_DUE`.
  - **`booking_by_token`**, recreated, adds:
    - `owner_respond_by`;
    - `payment_gateway`, from the booking's live payment;
    - `transfer_late`;
    - `refund_iban_needed`: a not-sent refund on a bank-transfer payment with a null `customer_iban`;
    - `owner_note` when the status is `rejected`/`cancelled`.
  - **`complete_finished_stays`** needs no change: `paid_payment_of` ignores `receipt_review`, so an unconfirmed stay earns nothing until rule d.

- [ ] **Step 1: Write the failing tests** in `tests/db/bank-transfer-settlement.test.ts`:
  - `owner must give a reason to reject or cancel a bank-transfer booking`: `reject` with an empty note raises `REASON_REQUIRED`; with a note it gives `rejected`, `owner_note` = the reason, and a guest notification payload with that `reason`.
  - `owner cannot cancel within 2 hours of check-in`: a confirmed bank-transfer booking with `stay` moved to start `now() + 1 h` raises `TOO_LATE_TO_CANCEL`; one starting in 3 h is cancelled.
  - `cash bookings keep today's owner rules`: a 9A request booking is rejected with an empty note and no error.
  - `owner decision after auto-confirm is BAD_TRANSITION, one guest message`.
  - `admin confirm, equal amount: paid, ledger in, owner earns at completion`:
    - the result is `'paid'`;
    - the ledger lines for the payment sum to 0, with `guest_funds` +total;
    - after moving `stay` into the past, `complete_finished_stays()` posts an `owner:` line.
  - `before admin confirm, a completed stay earns nothing; confirm after completion earns at once`.
  - `confirming twice posts the ledger once`: the second call raises `NOT_IN_REVIEW`, and the line count is unchanged.
  - `overpaid: excess refunded manually`: `p_received = total + 5000` → one refund of 5000, reason `overpaid`, status `pending`.
  - `underpaid: booking cancelled and everything received refunded`: `total - 10000` → result `'underpaid'`, booking `cancelled`, one refund of `total - 10000`.
  - `owner-rejected booking: confirm refunds in full`.
  - `late receipt: confirm refunds in full and the booking stays expired`.
  - `guest cancelled during review: refund % and owner share wait for the admin`:
    - cancel with the flexible 50% tier → no refunds yet;
    - confirm → a refund of 50% of total and an `owner:` earning line.
  - `reject: payment failed, booking cancelled before check-in, no ledger, no refund`.
  - `reject after check-in leaves the booking as it is`.
  - `manual refund of a bank-transfer payment is marked sent with a reference`.
  - `guest_set_refund_iban stores the IBAN on the booking's due refunds; wrong token or nothing due raises`.
  - `booking_by_token reports owner_respond_by, refund_iban_needed and the owner's reason`.
  - `admin RPCs refuse non-admins` (`NOT_ALLOWED`).
- [ ] **Step 2: Run to see it fail:** `npx vitest run --config vitest.db.config.ts tests/db/bank-transfer-settlement.test.ts`. Expected: FAIL (missing functions, `REASON_REQUIRED` not raised).
- [ ] **Step 3: Write `0028_bank_transfer_settlement.sql`** per the Interfaces above. Recreate each changed function in full, keeping every 9A branch: copy it from 0024/0025/0026 and add the bank-transfer branches.
- [ ] **Step 4: Run to see it pass**, then run the whole of `./scripts/db-reset.sh && npm run test:db`. Expected: all green, and the 9A tests unchanged.
- [ ] **Step 5: Commit** `feat(db): bank-transfer owner decisions, admin confirm/reject, manual refunds to the guest's IBAN`.

### Task 3: Configuration and server module

**Files:**
- Modify: `src/lib/env.ts` (optional `JOLT_BANK_IBAN`, which must pass `ibanValid` after normalising; `JOLT_BANK_BENEFICIARY` and `JOLT_BANK_NAME`, each at least 2 characters)
- Modify: `src/lib/payments/available.ts`
- Create: `src/lib/payments/bank-transfer.server.ts`
- Modify: `src/app/c/[slug]/actions.ts` (`submitRequestAction`)
- Modify: `.env.example` (the three names, empty)
- Test: `tests/unit/bank-transfer-config.test.ts`, `tests/unit/bank-transfer-service.test.ts`

**Interfaces:**
- Consumes: Task 1 RPCs; `createAdminSupabase`; `getFlags`; `paymentsConfigured`.
- Produces:
  - `type BookingPayMode = "moyasar" | "bank_transfer" | null`.
  - `bookingPayModeFor(flagOn: boolean, e: Pick<Env, "MOYASAR_SECRET_KEY" | "SUPABASE_SERVICE_ROLE_KEY" | "JOLT_BANK_IBAN" | "JOLT_BANK_BENEFICIARY" | "JOLT_BANK_NAME">): BookingPayMode`: pure.
  - `bookingPayMode(): Promise<BookingPayMode>`. `paymentsAvailable()` is unchanged (still Moyasar-only, used by orders).
  - `type JoltBank = { iban: string; beneficiary: string; bankName: string }`, and `joltBank(): JoltBank | null`.
  - `openBankTransfer(token: string, db?: TransferDb): Promise<{ paymentId: string; amount: number; reference: string; expiresAt: string } | { error: string }>`.
  - `submitReceipt(token: string, file: File, deps?: { db: TransferDb; storage: ReceiptStorage }): Promise<{ ok: true; result: "received" | "replaced" | "late" } | { ok: false; error: string }>`. It validates the type and size, uploads to `transfer-receipts/<paymentId>/<Date.now()>.<ext>` (the payment id comes from `openBankTransfer`'s reused payment, so the token never appears in a path), then calls `submit_transfer_receipt`. If the RPC refuses, it removes the uploaded file.
  - `receiptSignedUrl(path: string): Promise<string | null>`: 600 seconds.
  - `interface TransferDb` and `interface ReceiptStorage`: the minimal ports above, with Supabase implementations in the same file (the same pattern as `PaymentsDb` in `service.server.ts`).
  - **Errors (Arabic):**

    | Code | Message |
    |---|---|
    | `NOT_ACCEPTING_RECEIPTS` | «انتهت مهلة رفع الإيصال لهذا الحجز.» |
    | `FILE_TYPE` | «الملف يجب أن يكون صورة أو PDF.» |
    | `FILE_SIZE` | «الحد الأقصى 5 ميجابايت.» |
    | fallback | «تعذّر رفع الإيصال، حاول مرة أخرى.» |

  - `submitRequestAction`: when `bookingPayMode()` is `bank_transfer`, it creates with `p_online: true`, calls `openBankTransfer`, then `redirect('/t/<token>')`. Moyasar is unchanged. `null` behaves as offline.

- [ ] **Step 1: Write the failing tests:**
  - `bookingPayModeFor`:
    - flag off → `null`;
    - Moyasar configured → `"moyasar"` (even with bank set);
    - only bank configured → `"bank_transfer"`;
    - bank with a missing beneficiary → `null`;
    - no service-role key → `null`.
  - `env` rejects an invalid `JOLT_BANK_IBAN` and accepts `"SA03 8000 0000 6080 1016 7519"`, normalised to `SA0380000000608010167519`.
  - `submitReceipt`:
    - rejects `text/plain` and a 6 MB file before any upload;
    - uploads, then calls the RPC with the uploaded path;
    - removes the file when the RPC raises `NOT_ACCEPTING_RECEIPTS` and returns its Arabic message.
- [ ] **Step 2: Run** `npx vitest run tests/unit/bank-transfer-config.test.ts tests/unit/bank-transfer-service.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** the files above.
- [ ] **Step 4: Run** the same tests, then `npm test`, `npx tsc --noEmit` and `npx eslint .`. Expected: all green.
- [ ] **Step 5: Commit** `feat(payments): bank-transfer mode, receipt upload service`.

### Task 4: Guest tracking page — transfer details, receipt upload, stages, refund IBAN

**Files:**
- Create: `src/components/payments/transfer-card.tsx`, `src/components/payments/refund-iban-form.tsx`
- Modify: `src/app/t/[token]/page.tsx`, `src/app/t/[token]/actions.ts`, `src/lib/payments/copy.ts`
- Modify: `src/components/booking/booking-panel.tsx` (the bank-transfer hint and button copy)
- Test: `tests/unit/transfer-card.test.tsx`, `tests/unit/refund-iban-form.test.tsx`

**Interfaces:**
- Consumes: Task 2 `booking_by_token` fields; Task 3 `joltBank`, `submitReceipt`, `bookingPayMode`; `Countdown`; `formatSAR`; `ibanValid`, `toLatinDigits`.
- Produces:
  - `TransferCard({ bank, amount, reference, holdUntil, stage, respondBy, late, upload })`, where:
    - `stage` is `"awaiting_receipt" | "awaiting_owner" | "confirmed" | "expired"`;
    - `upload` is `(prev: UploadState, fd: FormData) => Promise<UploadState>`;
    - `type UploadState = { ok: boolean; message?: string; result?: "received" | "replaced" | "late" }`.
  - `RefundIbanForm({ save })`, with `save: (prev: IbanState, fd: FormData) => Promise<IbanState>`.
  - Actions:
    - `uploadReceipt(token, prev, fd)`;
    - `saveRefundIban(token, prev, fd)`, which normalises the IBAN, checks `ibanValid`, then calls `guest_set_refund_iban`.
  - **Copy, verbatim:**

    | Stage | Text |
    |---|---|
    | awaiting_receipt (title) | «حوّل المبلغ ثم ارفع الإيصال» |
    | awaiting_receipt (note) | «اكتب الرقم المرجعي في ملاحظة التحويل» |
    | awaiting_receipt (button) | «رفع الإيصال» |
    | after upload | «تم استلام طلب الحجز» |
    | awaiting_owner (stage) | «بانتظار تأكيد المالك» |
    | awaiting_owner (detail) | «يرد المالك خلال دقائق، وإن لم يرد يتأكد حجزك تلقائياً» (with a countdown to `respondBy`) |
    | confirmed | «تم الحجز» |
    | late receipt | «وصل إيصالك بعد انتهاء المهلة. سنتحقق من التحويل ونعيد لك المبلغ كاملاً.» |
    | expired (section) | «حوّلت بعد انتهاء المهلة؟ ارفع الإيصال لنعيد لك المبلغ.» (shown for 24 h after the hold) |
    | refund form (title) | «أدخل آيبانك لاسترداد المبلغ» |
    | refund form (fields) | «الآيبان», «الاسم كما في البنك» |
    | refund form (after saving) | «سيُحوَّل المبلغ إلى حسابك خلال أيام العمل.» |

  - The booking panel's hint when the mode is bank transfer: «تحوّل المبلغ إلى حساب Jolt البنكي وترفع الإيصال خلال 10 دقائق، ثم يؤكد المالك حجزك.» The button stays «متابعة للدفع».
  - The owner's reason shows on `rejected`/`cancelled` as «سبب المالك: …» (replacing «ملاحظة المالك» when the booking is bank transfer).

- [ ] **Step 1: Write the failing tests:**
  - `TransferCard` awaiting_receipt shows the IBAN, beneficiary, bank, amount, reference and a file input accepting `application/pdf,image/jpeg,image/png,image/webp`. It does not show «تم الحجز».
  - Awaiting_owner shows «تم استلام طلب الحجز» and «بانتظار تأكيد المالك», and does not show «تم الحجز».
  - Confirmed shows «تم الحجز».
  - Expired within 24 h shows the late-upload section.
  - `refund IBAN accepts spaces and Arabic digits`: the action is called with `"SA03 8000 ٠٠٠٠ 6080 1016 7519"` and saved normalised. A bad checksum shows «رقم الآيبان غير صحيح».
- [ ] **Step 2: Run** `npx vitest run tests/unit/transfer-card.test.tsx tests/unit/refund-iban-form.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** The page chooses `TransferCard` when `payment_gateway = 'bank_transfer'` (or, while the booking is `pending_payment`, when the mode is bank transfer), and `PaymentCard` otherwise.
- [ ] **Step 4: Run** the tests, `npm test`, `tsc` and `eslint`. Expected: green.
- [ ] **Step 5: Commit** `feat(guest): bank-transfer details, receipt upload and booking stages`.

### Task 5: Owner — new-booking details, receipt, reason-required decisions, window countdown

**Files:**
- Modify: `src/lib/owner/bookings.server.ts` (add `ownerRespondBy`, `transfer: boolean`, `receiptPath`, `checkIn`)
- Modify: `src/lib/owner/booking-payment.ts` (`receipt_review` → «الدفع قيد التحقق»)
- Modify: `src/components/owner/booking-decision.tsx`, `src/app/owner/(manage)/bookings/[id]/page.tsx`
- Modify: the `/owner/bookings` list row (the badge «تحويل بنكي» with a countdown while in the window)
- Test: `tests/unit/owner-transfer-booking.test.tsx`

**Interfaces:**
- Consumes: Task 2 `owner_decide_booking` errors (`REASON_REQUIRED`, `TOO_LATE_TO_CANCEL`); Task 3 `receiptSignedUrl`; `Countdown`; `bookingErrorMessage`.
- Produces:
  - `BookingDecision` gains `transfer?: boolean` and `cancelUntil?: string` (ISO, check-in − 2 h). When `transfer`:
    - the reason textarea is labelled «سبب الإلغاء (يصل للضيف)», required, and the button stays disabled while it is blank;
    - the «إلغاء الحجز» choice is hidden after `cancelUntil`, with the line «لا يمكن الإلغاء خلال الساعتين قبل موعد الدخول».
  - Detail page in the window: «ردّ خلال» and a countdown to `ownerRespondBy`, with the line «إن لم ترد يتأكد الحجز تلقائياً». The link «عرض إيصال التحويل» uses a signed URL generated server-side, only for the owner. The «الدفع» row uses the label map.
  - Error copy in `bookingErrorMessage`:
    - `REASON_REQUIRED` → «اكتب سبب الإلغاء ليصل للضيف»;
    - `TOO_LATE_TO_CANCEL` → «لا يمكن الإلغاء خلال الساعتين قبل موعد الدخول».
- [ ] **Step 1: Write the failing tests:**
  - With `transfer`, the reject dialog's confirm button is disabled until a reason is typed.
  - With `transfer` and `cancelUntil` in the past, there is no «إلغاء الحجز» button and the line is shown.
  - Without `transfer`, today's behaviour holds (no required reason).
  - `bookingPaymentLabel("receipt_review")` is «الدفع قيد التحقق».
  - Both error codes map to their messages.
- [ ] **Step 2: Run** `npx vitest run tests/unit/owner-transfer-booking.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests, `npm test`, `tsc` and `eslint`. Expected: green.
- [ ] **Step 5: Commit** `feat(owner): bank-transfer bookings with receipt, reasoned cancellation and the 25-minute window`.

### Task 6: Admin — transfer receipts queue, confirm/reject, manual refunds with the guest's IBAN

**Files:**
- Create: `src/components/admin/finance/transfer-receipts-queue.tsx`
- Modify: `src/lib/admin/finance.server.ts`, `src/app/admin/finance/actions.ts`, `src/app/admin/finance/page.tsx`, `src/components/admin/finance/refunds-queue.tsx`, `src/lib/admin/finance-errors.ts`
- Test: `tests/unit/admin-transfers.test.tsx`

**Interfaces:**
- Consumes: Task 2 `admin_confirm_transfer`, `admin_reject_transfer` and `admin_mark_manual_refund`; Task 3 `receiptSignedUrl`; `ActForm`/`smallInput` from `act-form.tsx`.
- Produces:
  - `type AdminTransfer = { paymentId; reference; bookingReference; propertyName; guestName; guestPhone; checkIn; due; bookingStatus; ownerNote: string | null; late: boolean; receiptUrl: string | null; uploadedAt; isTest }`.
  - `loadAdminFinance()` adds `transfers: AdminTransfer[]`: bank-transfer payments in `receipt_review`, ordered by `checkIn` ascending.
  - `TransferReceiptsQueue({ rows, confirm, reject })`, titled «إيصالات التحويل». Each row shows:
    - the booking reference, chalet, guest name and phone, check-in, and the amount due;
    - the badges «إيصال متأخر» when late, and «ألغاه المالك» / «اعتذر المالك» with the owner's note;
    - «عرض الإيصال»;
    - a form with «المبلغ المستلم (ر.س)» pre-filled with the due amount, «مرجع التحويل (اختياري)» and «تأكيد الدفع»;
    - a form with «سبب الرفض» (required) and «رفض».
  - Actions:
    - `confirmTransfer(prev, fd)` parses the riyal amount with `money()` and calls the RPC. Its toast follows the result: `'paid'` → «تم تأكيد الدفع»; `'underpaid'` → «المبلغ ناقص: أُلغي الحجز وأُنشئ استرداد»; `'refunded'` / `'guest_cancelled'` → «تم التأكيد وأُنشئ الاسترداد».
    - `rejectTransfer(prev, fd)`.
  - `RefundsQueue`, for manual and bank-transfer refunds: shows `customer_name` and the IBAN when present, otherwise «بانتظار آيبان الضيف», with the reference form disabled.
  - Errors: `NOT_IN_REVIEW` → «تمت مراجعة هذا الإيصال مسبقاً»; `AMOUNT_INVALID` → «أدخل المبلغ المستلم».
- [ ] **Step 1: Write the failing tests:**
  - The queue renders the rows in the given order, and the late badge only on late rows.
  - The confirm form's amount is pre-filled with the due amount in riyals.
  - The reject button requires a reason (the `required` attribute).
  - A bank-transfer refund without an IBAN shows «بانتظار آيبان الضيف» and its submit is disabled; with an IBAN it shows the IBAN and name.
- [ ] **Step 2: Run** `npx vitest run tests/unit/admin-transfers.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests, `npm test`, `tsc` and `eslint`. Expected: green.
- [ ] **Step 5: Commit** `feat(admin): transfer receipts queue with one-click confirm or reject; manual refunds to the guest's IBAN`.

### Task 7: Live migration and walkthrough

- [ ] **Step 1: Full suite:** `npm test`, `./scripts/db-reset.sh && npm run test:db`, `NODE_USE_ENV_PROXY=1 npm run build && npm run test:e2e`, `npx tsc --noEmit`, `npx eslint .`. Expected: all green.
- [ ] **Step 2: Apply live.** Apply 0027 and 0028 live with `apply_migration`. Then check:
  - `jolt-transfer-windows` is active;
  - the bucket `transfer-receipts` exists and is private;
  - the security advisors show only the intended new anon RPC (`guest_set_refund_iban`).
- [ ] **Step 3: Walkthrough** at 390px and 360px. Run a local server against live with `APP_ENV=development`.
  - Setup:
    - `MOYASAR_SECRET_KEY` unset for this server only, so the mode is bank transfer;
    - `JOLT_BANK_*` set from the product owner's real details, or, if not yet given, a checksum-valid placeholder set only in the local server's environment and never stored live;
    - temporary accounts by SQL as in 9A, with `online_payments` and `stay_bookings` on.
  - Steps:
    1. Book → transfer details and the 10-minute countdown → upload a generated PDF → «تم استلام طلب الحجز» / «بانتظار تأكيد المالك». The owner notification row has the guest's details.
    2. Owner opens the booking → sees the receipt → accepts → the guest sees «تم الحجز».
    3. Second booking, no answer → set `owner_respond_by` to 9 min ahead → reminder; then to the past → `process_transfer_windows()` → auto-confirmed.
    4. Third booking → owner rejects with a reason → the guest sees the reason → admin confirms the money → the refund appears → guest enters an IBAN → admin marks the refund sent with a reference.
    5. Admin rejects a receipt → booking cancelled; no ledger lines.
    6. Late receipt on an expired booking → appears as «إيصال متأخر».
    7. No overflow at 360px on every changed page.
- [ ] **Step 4: Cleanup:**
  - delete the walkthrough rows and receipt files (via the storage API);
  - restore the flags;
  - verify 0 temporary rows; ledger lines stay `is_test` (bank-transfer walkthrough payments are created with `is_test = true` by SQL before confirming).
  - Record the walkthrough and push.
