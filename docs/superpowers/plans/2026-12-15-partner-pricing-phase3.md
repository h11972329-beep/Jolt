# Partner Pricing Phase 3 — Purchase Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Subscribed owners buy a supplier's product: a checkout priced by the database, the payment method the
supplier offers (bank transfer, the supplier's own payment link, cash on delivery, or a deposit), supplier
confirmation when needed, the 11 order states with history, tracking for the owner, the supplier's orders tab, and a
conversation about the order — with Jolt never holding money.

**Architecture:** Migration 0043 adds the supplier's payment methods and admin-reviewed payout details; migration
0044 adds orders, their events, receipts, pricing and state RPCs, the timeout job and the order exemption for
conversations. `src/lib/orders/` wraps the RPCs; owner pages live under `/owner/partners/orders` and
`/owner/partners/[id]/buy`, supplier pages under `/supplier/orders`, payment settings in `/supplier/settings`, and
the payout review queue under `/admin/suppliers/payouts`.

**Tech Stack:** Next.js 16 (Server Components, Server Actions), React 19, Supabase Postgres (SECURITY DEFINER RPCs,
RLS, Storage), Zod 4, Vitest (unit + `vitest.db.config.ts`), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-14-partner-pricing-design.md` — section «Phase 3 — purchase» (with the
phase 1 and 2 sections it builds on).

## Global Constraints

- Do not touch stays, bookings, the guest services marketplace or their payments (`payments`, Moyasar, `transfer_receipts`).
- Jolt never collects, holds or splits money; no fees or commission. Payment instructions point to the supplier only.
- Every amount is computed in Postgres (`quote_order`); the browser total is only compared (`PRICE_CHANGED`).
- No price change after the owner's acceptance; a supplier change needs the owner's new acceptance before payment.
- An order is never shown as paid because it was placed: `payment_state` is separate from `status`.
- Bank details and the payment link are visible to owners only after admin approval; orders keep a snapshot.
- A supplier never sees another supplier's orders; an owner never sees another owner's orders.
- Writes only through RPCs; error codes mapped to Arabic in `src/lib/orders/errors.ts`.
- Money in halalas; display with `formatSAR`. VAT 15% as `vat_rate` 15.
- Arabic RTL, mobile first, existing components in `src/components/ui`.
- Migrations are `0043_supplier_payments.sql` and `0044_supplier_orders.sql`; live apply only after the final review.
- Commit messages end with the two attribution lines given in the session.

## Review Focus

1. A stale checkout: the supplier changes the price, an offer ends, or stock drops between quote and place — `place_order` refuses with `PRICE_CHANGED` or sends the order to supplier confirmation, never charges the old total (Task 2).
2. A supplier changes bank details or the link after an order was placed — the order keeps its snapshot, and a pending change is never shown to owners (Tasks 1, 2).
3. Cash on delivery and deposit orders cannot be completed while money is still due; the owner's «تم الاستلام» on an unpaid order is refused (Task 2).
4. Receipt paths outside the order's folder, another order's id, or a file that was never uploaded — refused (Tasks 2, 5).
5. Cancelling after stock was reserved restores it exactly once; a cancel after shipping does not (Task 2).

---

### Task 1: Migration 0043 — payment methods and payout details

**Files:**
- Create: `supabase/migrations/0043_supplier_payments.sql`
- Test: `tests/db/supplier-payments.test.ts`
- Modify: `tests/db/fixtures.ts` (add `payableSupplier(c, methods)`: an approved supplier with approved bank details and link and the given methods on)

**Interfaces:**
- Consumes: `require_supplier()`, `is_admin()`, `notify_admins`, `notify_supplier`, `approvedSupplier`.
- Produces:
  - `supplier_payment_settings(supplier_id pk, bank_transfer, payment_link, cash_on_delivery, deposit boolean default false, deposit_pct int null check 10–90, updated_at)`.
  - `supplier_payout_details(supplier_id pk, iban, beneficiary, bank_name, payment_link` (approved values, nullable), `pending_iban, pending_beneficiary, pending_bank_name, pending_link, review_status text 'none'|'pending'|'returned', review_note, submitted_at, approved_at)`.
  - Both tables: RLS select for supplier members and admins; no write grants.
  - `save_payment_methods(p jsonb) → void` `{bank_transfer, payment_link, cash_on_delivery, deposit, deposit_pct}`; errors `METHOD_REQUIRED` (none on), `DEPOSIT_PCT` (deposit on, pct not 10–90), `DEPOSIT_NEEDS_PREPAY` (deposit on, neither transfer nor link on).
  - `submit_payout_details(p jsonb) → void` `{iban, beneficiary, bank_name, payment_link}`: IBAN normalised (spaces removed, upper case) must match `^SA[0-9]{22}$` (`IBAN_INVALID`); beneficiary 2–120 (`BENEFICIARY_INVALID`); bank 2–80 (`BANK_INVALID`); the three bank fields all or none; link `^https://[^\s]{4,490}$` (`LINK_INVALID`); at least one of bank or link (`PAYOUT_REQUIRED`). Sets pending values, `review_status = 'pending'`, notifies admins `payout_review`.
  - `admin_review_payout(p_supplier uuid, p_decision text, p_note text) → void`: `ADMIN_ONLY`; `approve` copies pending to approved (a null pending bank or link clears it), `review_status 'none'`; `return` needs a note (3–500, `NOTE_REQUIRED`), keeps approved values, `review_status 'returned'`; notifies the supplier `payout_reviewed {decision, note}`. `NOT_FOUND` when nothing is pending.
  - `my_payment_settings() → jsonb` `{methods:{bank_transfer,payment_link,cash_on_delivery,deposit}, deposit_pct, approved:{iban,beneficiary,bank_name,payment_link}, pending:{…}|null, review_status, review_note}`.
  - `supplier_payment_options(p_supplier uuid) → jsonb` (internal): `{methods: text[] usable, deposit_pct}` — `bank_transfer` if on and an approved IBAN; `payment_link` if on and an approved link; `cash_on_delivery` if on; `deposit` if on with a pct and a usable transfer or link.
  - `admin_payout_queue() → setof jsonb` `{supplier_id, trade_name, pending:{…}, approved:{…}, submitted_at}`.

- [ ] **Step 1: Write failing DB tests** in `tests/db/supplier-payments.test.ts`:
  - "methods: at least one, deposit needs a pct and a prepay method" — `METHOD_REQUIRED`, `DEPOSIT_PCT`, `DEPOSIT_NEEDS_PREPAY`, then a valid save round-trips through `my_payment_settings`.
  - "payout details are validated and wait for admin approval" — bad IBAN/link codes; a valid submit gives `review_status 'pending'`, approved still null, admins notified `payout_review`.
  - "approve publishes, return keeps the last approved values" — approve → approved values set; submit again then return with note → approved unchanged, `returned`, supplier notified.
  - "usable options follow approval" — transfer on without approval is not usable; after approval it is; deposit usable only with a usable prepay method.
  - "another supplier and owners cannot read or change payment data" — select returns 0 rows; RPCs as another supplier affect only their own; owner gets `NOT_SUPPLIER` (from `require_supplier`); non-admin `admin_review_payout` → `ADMIN_ONLY`.
- [ ] **Step 2: Run** `npx vitest run -c vitest.db.config.ts tests/db/supplier-payments.test.ts` — Expected: FAIL (functions missing).
- [ ] **Step 3: Implement** `0043_supplier_payments.sql` per the interfaces; grants: public RPCs to authenticated, revoked from public/anon; `supplier_payment_options` revoked from authenticated.
- [ ] **Step 4: Run** `./scripts/db-reset.sh && npx vitest run -c vitest.db.config.ts tests/db/supplier-payments.test.ts` — Expected: PASS; then `npm run test:db` all pass.
- [ ] **Step 5: Commit** `feat(orders): supplier payment methods and admin-reviewed payout details`.

### Task 2: Migration 0044 — orders, pricing, states, receipts, timeouts

**Files:**
- Create: `supabase/migrations/0044_supplier_orders.sql`
- Test: `tests/db/supplier-orders.test.ts`
- Modify: `tests/db/fixtures.ts` (add `placeOrder(c, owner, product, city, overrides)` that quotes then places with the quoted total)

**Interfaces:**
- Consumes: Task 1 (`supplier_payment_options`), phase 2 (`require_partner_pricing`, `product_visible`, `product_terms_live`, `product_cities`, `inquiry_participant`, `check_send_inquiry`, `supplier_inquiries`), `notify_user`, `notify_supplier`.
- Produces:
  - enums `order_status` (`new, awaiting_supplier, confirmed, awaiting_payment, paid, preparing, shipped, out_for_delivery, delivered, completed, cancelled, returned`), `order_payment_state` (`unpaid, proof_sent, deposit_paid, paid`), `order_payment_method` (`bank_transfer, payment_link, cash_on_delivery, deposit`).
  - `supplier_orders`: `id, reference text unique ('JP' + 7 digits from a sequence), product_id (restrict), variant_id, supplier_id, owner_id, city_id, inquiry_id, quantity, with_delivery, with_installation, address, note, payment_method, deposit_pct, payout jsonb (snapshot), product_name, variant_name, unit_price, items_total, discount_total, delivery_fee, installation_fee, vat_rate, vat_amount, total, deposit_amount, due_on_delivery, eta_from, eta_to, warranty, sale_terms, return_policy, status, payment_state, needs_owner_approval, stock_reserved, cancel_reason, status_changed_at, delivered_at, created_at, updated_at`; audit trigger.
  - `supplier_order_events(id, order_id, at, actor_kind owner|supplier|system, actor_id, status, payment_state, note)`; `order_receipts(id, order_id, path, uploaded_by, created_at)`.
  - RLS select for the owner, supplier members and admins on all three; no write grants.
  - `quote_order(p_product uuid, p_variant uuid, p_city int, p_qty int, p_delivery boolean, p_installation boolean, p_method text) → jsonb` `{unit_price, items_total, discount_total, delivery_fee, installation_fee, vat_rate, vat_amount, total, deposit_pct, deposit_amount, due_on_delivery, eta_from, eta_to, needs_confirmation, reasons:[…], methods:[…], min_qty}`. Errors: `NO_ACCESS`, `NOT_FOUND`, `CITY_NOT_SERVED`, `VARIANT_REQUIRED`, `VARIANT_INVALID`, `NEGOTIABLE_ONLY`, `QTY_INVALID` (< min_order_qty or > 10000), `DELIVERY_UNAVAILABLE`, `INSTALLATION_UNAVAILABLE`, `METHOD_UNAVAILABLE` (method given and not usable), `PRICE_MISSING`.
    - Unit price: `coalesce(variant/product partner price if terms live, base)`, then the live price offer (percent/amount/special_price as in `product_partner_benefit`, never above the unit). Quantity offer: when qty ≥ min_qty, percent of the unit or an amount per unit. `discount_total` = (pre-offer unit × qty) − items_total. Fees from `product_cities` for the city; zero under live free-delivery/free-installation offers (and terms live). VAT 15 when the supplier has a VAT number and `prices_include_vat` is false. Deposit = round(total × pct / 100). ETA = Riyadh today + lead days.
    - `needs_confirmation` with reasons: `price_from`, `stock` (on_order, out, or known quantity < qty), `terms_expired`, `cash_on_delivery`.
  - `place_order(p jsonb) → uuid` `{product, variant, city, quantity, delivery, installation, method, address, note, expected_total}`: re-quotes; `PRICE_CHANGED` when `expected_total` differs; `ADDRESS_INVALID` (5–300), note ≤ 500; method required and usable; `RATE_LIMITED` (10 per owner per hour). Creates the order (`new`), snapshots payout, links or creates the owner's inquiry for the product with an owner message «طلب شراء JPxxxxxxx», notifies the supplier `order_new`, then either `awaiting_supplier` or confirms at once.
  - internal `confirm_order(uuid)`: reserves known stock (`OUT_OF_STOCK` if insufficient), records `confirmed`, moves to `awaiting_payment` (transfer, link, deposit) or `preparing` (cash on delivery).
  - `supplier_confirm_order(p_order uuid, p jsonb) → void` `{unit_price, delivery_fee, installation_fee, eta_from, eta_to, note}` (all optional): only `awaiting_supplier` and not already waiting for the owner (`BAD_STATE`); any change recomputes totals and sets `needs_owner_approval` (notify owner), none confirms.
  - `owner_accept_changes(p_order uuid) → void`: needs `needs_owner_approval`; confirms.
  - `owner_report_payment(p_order uuid, p_path text) → void`: `awaiting_payment`, payment `unpaid|proof_sent`; transfer and deposit-by-transfer need a path; path `^<order id>/<uuid>\.(jpg|png|webp|pdf)$` (`FILE_INVALID`) existing in bucket `order-receipts` (`FILE_MISSING`); sets `proof_sent`, notifies supplier.
  - `supplier_confirm_payment(p_order uuid) → void`: in `awaiting_payment`: deposit → `deposit_paid` + `preparing`, else `paid` (status `paid`); in `preparing…delivered` with `unpaid|deposit_paid` (cash or deposit) → `paid`; else `BAD_STATE`.
  - `supplier_advance_order(p_order uuid, p_to order_status) → void`: `paid→preparing`, `preparing→shipped|out_for_delivery|delivered`, `shipped→out_for_delivery|delivered`, `out_for_delivery→delivered`; else `BAD_STATE`.
  - `owner_confirm_receipt(p_order uuid) → void`: `delivered` and paid → `completed`; unpaid → `PAYMENT_PENDING`.
  - `cancel_order(p_order uuid, p_kind text, p_reason text) → void`: reason 3–300 (`REASON_REQUIRED`); owner: `cancelled` while `awaiting_supplier|awaiting_payment` and payment `unpaid|proof_sent`; supplier: `cancelled` before `shipped` while payment `unpaid|proof_sent`, or `cancelled|returned` any time before `completed` once money was confirmed; restores reserved stock once when before `shipped`.
  - `run_order_timeouts() → jsonb` (service_role only): cancels `awaiting_payment` + `unpaid` and `awaiting_supplier` older than 72 h; completes `delivered` + `paid` older than 7 days; returns counts.
  - `order_view(p_order uuid) → jsonb` (all fields, `role`, `events`, `receipts`, `cover_path`, `supplier_name`, `owner_name`, `city`, `inquiry_id`); `my_orders(p_filter text 'all'|'active'|'done', p_q text) → setof jsonb`; `supplier_order_counts() → {new, in_progress, completed, total_value}`.
  - `can_read_order_receipt(name text) → boolean`; private bucket `order-receipts` (5 MB; jpeg, png, webp, pdf) with a select policy.
  - `check_send_inquiry` redefined: the owner-access and locked checks pass when the owner has an order with that product not in a final state, or finished less than 30 days ago.
  - Notifications: `order_new`, `order_update {order_id, reference, name, status, to}`.

- [ ] **Step 1: Write failing DB tests** in `tests/db/supplier-orders.test.ts`:
  - "quote: partner price, live offer, quantity offer, fees, VAT and deposit" — exact halala values for a supplier with a VAT number and `prices_include_vat false`.
  - "a fixed, in-stock order is confirmed at once; reserved stock drops" and "price_from, low stock, expired terms and cash on delivery wait for the supplier".
  - "PRICE_CHANGED when the price moved after the quote".
  - "supplier changes need the owner's acceptance; no payment before it".
  - "transfer: receipt (foreign path, missing file refused) → supplier confirms → paid → preparing … delivered → owner confirms → completed; events in order".
  - "cash on delivery cannot complete until the supplier records the money"; "deposit: deposit_paid then paid".
  - "cancel rules and stock restored exactly once"; "timeouts cancel and complete".
  - "isolation: another owner and another supplier cannot read or act"; "a snapshot keeps the old bank details after a change".
  - "conversation stays writable for an order after the product is hidden".
- [ ] **Step 2: Run** the file — Expected: FAIL (functions missing).
- [ ] **Step 3: Implement** `0044_supplier_orders.sql`.
- [ ] **Step 4: Run** `./scripts/db-reset.sh`, the file, then `npm run test:db` — Expected: all PASS.
- [ ] **Step 5: Commit** `feat(orders): orders with database pricing, states, receipts and timeouts`.

### Task 3: Supplier payment settings and the admin payout queue

**Files:**
- Create: `src/lib/orders/errors.ts`, `src/lib/orders/payments.ts` (pure: `PAYMENT_METHODS` labels, `paymentSettingsSchema`, `payoutSchema`, `formatIban`), `src/lib/orders/payments.server.ts` (`loadMyPaymentSettings`, `loadPayoutQueue`), `src/components/supplier/payment-settings-form.tsx`, `src/components/supplier/payout-form.tsx`, `src/app/admin/suppliers/payouts/page.tsx`, `src/components/admin/payout-review.tsx`
- Modify: `src/app/supplier/settings/page.tsx` (section «طرق الدفع»), `src/app/supplier/settings/actions.ts` (`savePaymentMethods`, `submitPayout`), `src/app/admin/suppliers/actions.ts` (`reviewPayout`), `src/lib/notifications/templates.ts` (`payout_review`, `payout_reviewed`), admin suppliers page link «بيانات الدفع للمراجعة»
- Test: `tests/unit/orders-payments.test.tsx`

**Interfaces:**
- Consumes: Task 1 RPCs.
- Produces: `PAYMENT_METHOD_LABEL: Record<"bank_transfer"|"payment_link"|"cash_on_delivery"|"deposit", string>` = «تحويل بنكي», «دفع إلكتروني», «الدفع عند الاستلام», «دفع عربون»; `orderErrorMessage(raw: string): string`.

- [ ] **Step 1: Failing unit tests** — schemas (IBAN with spaces normalised, bad link), the form shows the review state («بانتظار مراجعة Jolt», returned note), the admin queue renders pending vs approved and both buttons, templates for the two notifications.
- [ ] **Step 2: Run** `npx vitest run tests/unit/orders-payments.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement** the files.
- [ ] **Step 4: Run** the file, the full unit suite, `npx tsc --noEmit`, `npx eslint . --quiet` — Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(orders): supplier payment settings and admin payout review`.

### Task 4: Checkout — «اشترِ المنتج»

**Files:**
- Create: `src/lib/orders/checkout.ts` (pure: `toQuote(raw)`, `Quote` type, `REASON_LABEL`), `src/lib/orders/checkout.server.ts` (`quoteOrder(args)`), `src/lib/orders/actions.ts` ("use server": `getQuote(args) → {ok, quote}|{ok:false,message}`, `placeOrder(prev, fd)` → redirect `/owner/partners/orders/[id]`), `src/app/owner/partners/[id]/buy/page.tsx`, `src/components/orders/checkout-form.tsx` (client; refetches the quote on change)
- Modify: `src/components/partners/product-detail.tsx` (the «اشترِ المنتج» link when buyable), `src/lib/partners/catalogue.server.ts` (`loadPartnerProduct` also returns `buyable` and `methods` from a `product_purchase_options(p_product, p_city)` RPC added to 0044 — `{methods:[…], buyable:boolean}`)
- Test: `tests/unit/orders-checkout.test.tsx`

- [ ] **Step 1: Failing unit tests** — the form shows each summary line (items, discount, delivery, installation, VAT, total, deposit and due on delivery when deposit), the date range, warranty and terms, only offered methods, «يحتاج تأكيد المورد» with reasons, and submits `expected_total`; the product page shows the button only when buyable.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** the file, full unit suite, tsc, eslint — Expected: PASS.
- [ ] **Step 5: Commit** `feat(orders): checkout with database pricing`.

### Task 5: Owner orders — list and order page

**Files:**
- Create: `src/lib/orders/orders.ts` (pure: `OrderRow`, `OrderView`, `toOrderRow`, `toOrderView`, `STATUS_LABEL` (the 11 Arabic labels), `PAYMENT_STATE_LABEL`, `ownerActions(view)`, `supplierActions(view)`), `src/lib/orders/orders.server.ts` (`listMyOrders`, `loadOrder` with signed receipt URLs), `src/lib/orders/receipts.ts` / `receipts.server.ts` (signed upload after `order_view` role check, like phase 2), actions in `src/lib/orders/actions.ts` (`prepareReceiptUpload`, `reportPayment`, `acceptChanges`, `confirmReceipt`, `cancelOrder`), `src/components/orders/order-timeline.tsx`, `order-summary.tsx`, `payment-panel.tsx`, `order-list.tsx`, pages `src/app/owner/partners/orders/page.tsx`, `src/app/owner/partners/orders/[id]/page.tsx`
- Modify: `src/components/app/owner-nav.tsx` (link «طلباتي» inside partners), `src/lib/notifications/templates.ts` (`order_new`, `order_update`)
- Test: `tests/unit/orders-owner.test.tsx`

- [ ] **Step 1: Failing unit tests** — Arabic status labels; owner actions per state (pay instructions with snapshot IBAN or link, upload receipt, accept changes, cancel, confirm receipt only when delivered and paid); the timeline; the conversation is embedded; templates.
- [ ] **Step 2–5**: run (FAIL) → implement → run file, suite, tsc, eslint (PASS) → commit `feat(orders): owner orders and tracking`.

### Task 6: Supplier orders tab, home counters, timeouts job

**Files:**
- Create: `src/app/supplier/orders/page.tsx` (search by owner or product, filter), `src/app/supplier/orders/[id]/page.tsx`, `src/components/orders/supplier-order-actions.tsx` (confirm or change, payment received, next state, cancel or return)
- Modify: `src/components/app/supplier-nav.tsx` or the inbox tabs («الاستفسارات» | «طلبات الشراء»), `src/app/supplier/page.tsx` + `src/components/supplier/engagement-stats.tsx` (new, in progress, completed, total value), `src/app/api/cron/outbox/route.ts` (also calls `run_order_timeouts` with the service role)
- Test: `tests/unit/orders-supplier.test.tsx`

- [ ] **Step 1: Failing unit tests** — supplier actions per state, the change form, counters, tab links.
- [ ] **Step 2–5**: FAIL → implement → PASS (file, suite, tsc, eslint) → commit `feat(orders): supplier orders tab, counters and daily timeouts`.

### Task 7: e2e, review, live, deploy

- [ ] Add the new routes to the signed-out redirect list in `tests/e2e/supplier.e2e.ts` (`/owner/partners/orders`, `/supplier/orders`, `/admin/suppliers/payouts`).
- [ ] `pkill -f next-server; NODE_USE_ENV_PROXY=1 npm run build && npm run test:e2e` — Expected: all pass.
- [ ] Final whole-branch review, fix pass, then apply 0043 and 0044 live, rolled-back walkthrough, advisors, fast-forward main, push both remotes, Vercel READY.
