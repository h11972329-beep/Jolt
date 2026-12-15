# Partner Pricing Phase 4 — Negotiation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** «تفاوض على السعر»: an owner and a supplier exchange offers and counter-offers on a product, an
acceptance creates a binding quote priced by the database with a validity date, and «تأكيد الشراء» turns the quote
into a phase-3 order — with the negotiations tab for both sides.

**Architecture:** Migration `0046_supplier_negotiations.sql` adds negotiations, offers, quotes, their RPCs, the
timeout job, the quote checkout and the quote lock on orders. `src/lib/negotiations/` wraps the RPCs; owner pages
under `/owner/partners/[id]/negotiate` and `/owner/partners/negotiations`, supplier pages under
`/supplier/negotiations`, components under `src/components/negotiations/`.

**Tech Stack:** Next.js 16 (Server Components, Server Actions), React 19, Supabase Postgres (SECURITY DEFINER RPCs,
RLS), Zod 4, Vitest (unit + `vitest.db.config.ts`), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-14-partner-pricing-design.md` — section «Phase 4 — negotiation» (with the
phase 2 and 3 sections it builds on).

## Global Constraints

- Do not touch stays, bookings, the guest services marketplace (`src/lib/orders/`, `src/components/orders/`) or their payments.
- A negotiation never takes payment; money moves only on the phase-3 order created from a quote.
- Every amount is computed in Postgres; the browser's total and deposit are only compared (`PRICE_CHANGED`).
- A quote's price is binding: no RPC changes a quote's amounts, and an order from a quote cannot get price or fee changes.
- Offers are append-only: no update or delete of `negotiation_offers`.
- A supplier never sees another supplier's negotiations; an owner never sees another owner's.
- Writes only through RPCs; error codes mapped to Arabic in `src/lib/purchases/errors.ts`.
- Money in halalas; display with `formatSAR`; the forms take riyals and convert as `changeSchema` does.
- Arabic RTL, mobile first, existing components in `src/components/ui`.
- Migration `0046_supplier_negotiations.sql`; live apply only after the final review.
- Commit messages end with the two attribution lines given in the session.

## Review Focus

1. Acting out of turn or twice: a double-clicked «قبول», both sides accepting at once, a counter after acceptance — refused; exactly one quote per negotiation (Task 1).
2. Buying a quote after `valid_until`, a second time, or as another owner — refused (Task 2).
3. The supplier changes payment methods or the deposit percent between agreement and «تأكيد الشراء» — the checkout uses today's methods and refuses a stale deposit (Task 2).
4. The product is hidden or the supplier suspended mid-negotiation — counter and accept refused with `INQUIRY_LOCKED`; withdraw still works (Task 1).
5. A supplier trying to change the price of an order created from a quote through «تأكيد الطلب مع تعديل» — refused with `QUOTE_LOCKED`; dates may still change with the owner's approval (Task 2).

---

### Task 1: Migration 0046 — negotiations, offers, quotes

**Files:**
- Create: `supabase/migrations/0046_supplier_negotiations.sql`
- Create: `tests/db/supplier-negotiations.test.ts`
- Modify: `tests/db/fixtures.ts` (add `startNegotiation(c, owner, product, city, o)` returning the id)

**Interfaces:**
- Consumes: `require_order_buyer`, `product_visible`, `product_cities`, `product_terms_live`, `supplier_payment_options`, `notify_supplier`, `notify_user`, `is_supplier_member`, `my_supplier_id`, `require_supplier`, `payableSupplier`, `publishedProduct`, `activeTrial`.
- Produces:
  - enum `supplier_negotiation_status` ('open', 'agreed', 'declined', 'withdrawn', 'expired', 'ordered', 'quote_expired').
  - `supplier_negotiations(id, reference 'JN'+7 digits from seq, product_id, variant_id, supplier_id, owner_id, city_id, inquiry_id, quantity, with_delivery, with_installation, status, turn text 'owner'|'supplier', last_offer_at, end_reason text ≤300, created_at, updated_at)`; partial unique `(product_id, owner_id) where status = 'open'`.
  - `negotiation_offers(id bigint identity, negotiation_id, actor 'owner'|'supplier', actor_id, quantity, unit_price, delivery_fee null, installation_fee null, lead_days_min null, lead_days_max null, valid_days null, note ≤500, created_at clock_timestamp())`.
  - `supplier_quotes(id, negotiation_id unique, product_id, variant_id, supplier_id, owner_id, city_id, quantity, with_delivery, with_installation, product_name, variant_name, unit_price, items_total, discount_total, delivery_fee, installation_fee, vat_rate, vat_amount, total, lead_days_min, lead_days_max, warranty, sale_terms, return_policy, valid_until, status 'active'|'ordered'|'expired', order_id null, created_at)`.
  - RLS select on the three tables for the owner, the supplier's members and admins; no write grants.
  - `start_negotiation(p jsonb) → uuid` `{product, variant, city, quantity, delivery, installation, unit_price, note}`: `require_order_buyer`; supplier offers ≥1 method else `METHOD_UNAVAILABLE`; variant/quantity/city/delivery/installation checks with phase-3 codes; `unit_price` 1..1 000 000 000 else `PRICE_INVALID`; an open one exists → `NEGOTIATION_OPEN`; 10 per owner per hour → `RATE_LIMITED`; turn `supplier`; first offer; conversation upsert + message «تفاوض JN…: عرض <ر.س> للوحدة × <qty>»; `negotiation_new` to the supplier.
  - `negotiation_counter(p_id uuid, p jsonb) → void`: caller's side must equal `turn` (`NOT_YOUR_TURN`), status open (`BAD_STATE`), product visible (`INQUIRY_LOCKED`), < 20 offers (`TOO_MANY_OFFERS`). Owner keys: `unit_price, quantity, note`. Supplier adds `delivery_fee` (0..10 000 000, only with delivery), `installation_fee` (same, only with installation) → `AMOUNT_INVALID`; `lead_days_min/max` 0..120, min ≤ max → `LEAD_DAYS_INVALID`; `valid_days` 1..30 (default 3) → `VALIDITY_INVALID`. Flips turn, message, `negotiation_update` to the other side.
  - `negotiation_accept(p_id) → uuid` (the quote id): side = turn, product visible; amounts from the last offer; fees and lead days from the latest supplier offer that set them, else the city's current values; VAT by the phase-3 rule at this moment; `discount_total = greatest(list_unit × qty − items, 0)` with `list_unit = coalesce(variant base, product base)` (0 when null); `valid_until = now() + valid_days` of the accepted offer (3 days when it was the owner's); status `agreed`.
  - `negotiation_decline(p_id, p_reason) → void`: side = turn, reason 3..300 → `REASON_REQUIRED`; status `declined`.
  - `negotiation_withdraw(p_id, p_reason) → void`: either side while open; status `withdrawn`.
  - `negotiation_view(p_id) → jsonb`: the row + `role`, `offers[]`, `quote` (or null), `product_name`, `cover_path`, `supplier_name`, `owner_name`, `city`, `min_qty`, `base_delivery_fee`, `base_installation_fee`, `base_lead_min`, `base_lead_max`, `order_id`. Not a party → `NOT_FOUND`.
  - `my_negotiations(p_filter text 'my_turn'|'their_turn'|'ended'|'all', p_q text) → setof jsonb` (side from `my_supplier_id()`, like `my_orders`), `supplier_negotiation_counts() → jsonb {my_turn, open}`.
  - `run_negotiation_timeouts() → jsonb {expired, quotes_expired}` (service role only): open with `last_offer_at` older than 72 h → `expired`; active quotes past `valid_until` → quote `expired`, negotiation `quote_expired`; both sides notified.
  - `product_purchase_options` gains `negotiable` (methods non-empty, not admin or supplier, city served — any price type) and `negotiation_id` (the caller's open or agreed negotiation on the product, else null).
  - Notification types `negotiation_new`, `negotiation_update` with payload `{negotiation_id, reference, name, status, to}`.

- [ ] **Step 1: Write the failing tests** in `tests/db/supplier-negotiations.test.ts`:
  - `start: offer recorded, supplier's turn, conversation message, notification` — the view has `status: 'open', turn: 'supplier'`, one offer `{actor:'owner', unit_price}`, the conversation's last message contains «تفاوض JN»; a `negotiation_new` notification for the supplier.
  - `start refuses: negotiable products allowed, but no methods, a second open one, bad price, rate limit` — negotiable product starts fine; supplier with methods all off → `METHOD_UNAVAILABLE`; second start → `NEGOTIATION_OPEN`; `unit_price: 0` → `PRICE_INVALID`; admin and supplier → `NO_ACCESS`.
  - `turns: counter flips the turn; acting out of turn, after acceptance, or past 20 offers is refused` — owner counter on supplier's turn → `NOT_YOUR_TURN`; supplier counter with fees and days; owner accepts → quote; a second accept → `BAD_STATE`; a supplier counter after → `BAD_STATE`; a negotiation with 20 offers refuses the 21st → `TOO_MANY_OFFERS`.
  - `accept prices the quote in the database` — supplier counters `unit_price 380000, delivery_fee 10000, lead 3–6, valid_days 5` on a VAT supplier with `prices_include_vat false`, quantity 2 → quote `{items_total 760000, delivery_fee 10000, vat_amount 115500, total 885500, lead_days_min 3, lead_days_max 6}` and `valid_until` ≈ now + 5 days; owner's offer accepted by the supplier → `valid_until` ≈ now + 3 days and the city's delivery fee.
  - `supplier counter rules` — `delivery_fee` on an order without delivery → `AMOUNT_INVALID`; `lead_days_min 5, max 2` → `LEAD_DAYS_INVALID`; `valid_days 31` → `VALIDITY_INVALID`; an owner sending `delivery_fee` has it ignored (offer row has null fee).
  - `decline and withdraw end it; hidden product locks counter and accept but not withdraw` — decline needs a reason; product hidden → counter `INQUIRY_LOCKED`, accept `INQUIRY_LOCKED`, withdraw ok.
  - `isolation, lists and counts` — another owner and another supplier get `NOT_FOUND` from the view and see nothing in `my_negotiations`; filters `my_turn`/`their_turn`/`ended`; `supplier_negotiation_counts` = `{my_turn: 1, open: 1}`; anon and authenticated cannot select-write the tables.
  - `timeouts expire unanswered offers and unused quotes` — backdate `last_offer_at` 73 h → `expired`; backdate a quote's `valid_until` → quote `expired`, negotiation `quote_expired`.
  - `product_purchase_options shows negotiate and the open negotiation` — `negotiable: true` for a negotiable product, `negotiation_id` set after start.

- [ ] **Step 2: Run** `npx vitest run -c vitest.db.config.ts tests/db/supplier-negotiations.test.ts` — Expected: FAIL (functions missing).

- [ ] **Step 3: Implement** the migration per the Interfaces block. Grants: the RPCs above to `authenticated` (revoked from `public, anon`); internal helpers revoked from `authenticated`; `run_negotiation_timeouts` to `service_role` only. Audit trigger on `supplier_negotiations` and `supplier_quotes` like `supplier_orders`.

- [ ] **Step 4: Run** `./scripts/db-reset.sh && npx vitest run -c vitest.db.config.ts tests/db/supplier-negotiations.test.ts` — Expected: PASS; then `npm run test:db` all green.

- [ ] **Step 5: Commit** `feat(negotiations): offers, counter-offers and binding quotes priced by the database`.

### Task 2: Migration 0046 — buying a quote

**Files:**
- Modify: `supabase/migrations/0046_supplier_negotiations.sql`
- Test: `tests/db/supplier-negotiations.test.ts`

**Interfaces:**
- Consumes: Task 1; phase-3 `order_event`, `order_set_status`, `confirm_order`, `notify_supplier`, `supplier_payout_details`.
- Produces:
  - `supplier_orders.quote_id uuid null references supplier_quotes`.
  - `quote_checkout(p_quote uuid, p_method text) → jsonb {total, deposit_pct, deposit_amount, due_on_delivery, methods, eta_from, eta_to, valid_until}` (owner of the quote only; method null allowed).
  - `place_quote_order(p jsonb) → uuid` `{quote, method, address, note, expected_total, expected_deposit}`: owner of the quote (`NOT_FOUND`), `require_order_buyer`, quote `active` and `valid_until > now()` (`QUOTE_EXPIRED`), method offered now (`METHOD_UNAVAILABLE`), address/note rules and the shared owner lock and hourly limit of `place_order`, total and deposit compared (`PRICE_CHANGED`). Inserts the order at the quote's amounts, `eta = today + lead days`, the payout snapshot, `quote_id`; waits for the supplier (`awaiting_supplier`, note `stock`) only when known stock is short or the stock status is `on_order`/`out`/unset, otherwise `confirm_order`. Quote `ordered` with `order_id`; negotiation `ordered`; conversation message «طلب شراء JP… من عرض السعر JN…»; `order_new` to the supplier.
  - `supplier_confirm_order` refuses `unit_price`, `delivery_fee` or `installation_fee` on an order with `quote_id` → `QUOTE_LOCKED` (dates still allowed).

- [ ] **Step 1: Write the failing tests**:
  - `a quote becomes an order at its amounts, once` — order `{total = quote.total, unit_price = quote.unit_price, quote_id}`, status `awaiting_payment` for bank transfer with stock; quote `ordered`, negotiation `ordered`; a second `place_quote_order` → `QUOTE_EXPIRED`.
  - `quote checkout refuses an expired quote, another owner and a stale deposit` — backdated `valid_until` → `QUOTE_EXPIRED`; another owner → `NOT_FOUND`; deposit percent changed 30→50 after `quote_checkout` → `PRICE_CHANGED`; a method the supplier turned off → `METHOD_UNAVAILABLE`.
  - `short stock waits for the supplier, and the supplier cannot reprice a quote order` — quantity 10 on stock 2 → `awaiting_supplier`; `supplier_confirm_order` with `unit_price` → `QUOTE_LOCKED`; with new dates → `needs_owner_approval`.

- [ ] **Step 2: Run** the file — Expected: FAIL.
- [ ] **Step 3: Implement** per Interfaces (redefine `supplier_confirm_order` with the quote check only).
- [ ] **Step 4: Run** `./scripts/db-reset.sh && npm run test:db` — Expected: all green.
- [ ] **Step 5: Commit** `feat(negotiations): «تأكيد الشراء» turns a binding quote into an order`.

### Task 3: Library, errors, notifications, timeouts job

**Files:**
- Create: `src/lib/negotiations/negotiations.ts`, `src/lib/negotiations/negotiations.server.ts`, `src/lib/negotiations/actions.ts`
- Modify: `src/lib/purchases/errors.ts`, `src/lib/notifications/templates.ts`, `src/app/api/cron/outbox/route.ts`, `src/lib/partners/catalogue.ts`, `src/lib/partners/catalogue.server.ts`
- Test: `tests/unit/negotiations-lib.test.ts`, `tests/unit/cron-outbox-route.test.ts`

**Interfaces:**
- Produces:
  - `NEGOTIATION_STATUS_LABEL: Record<NegotiationStatus, string>` (open «قيد التفاوض», agreed «تم الاتفاق», declined «مرفوض», withdrawn «انسحب أحد الطرفين», expired «انتهت المهلة», ordered «تم الشراء», quote_expired «انتهت صلاحية العرض»).
  - `type Offer = {actor:'owner'|'supplier'; quantity; unitPrice; deliveryFee|null; installationFee|null; leadMin|null; leadMax|null; validDays|null; note|null; at}`; `type Quote` (camelCase of the quote columns); `type NegotiationView` (camelCase of `negotiation_view`); `toNegotiationView(raw, coverUrl)`; `type NegotiationRow`, `toNegotiationRow`.
  - `negotiationActions(v) → {counter, accept, decline, withdraw, buy}`: counter/accept/decline when open and `v.turn === v.role`; withdraw when open; buy when owner and quote active and not expired.
  - `ownerOfferSchema` `{unit_price (riyals → halalas, > 0), quantity int ≥ 1, note ≤ 500}`, `supplierOfferSchema` adds `delivery_fee, installation_fee` (riyals, optional), `lead_days_min, lead_days_max` 0..120, `valid_days` 1..30 default 3.
  - Server: `listMyNegotiations(filter, q)`, `loadNegotiation(id)`, `supplierNegotiationCounts()`, `quoteCheckout(quoteId, method)`.
  - Actions: `startNegotiation(prev, fd) → {ok, message}` (redirects to `/owner/partners/negotiations/[id]`; `NEGOTIATION_OPEN` redirects to the open one), `counterOffer(id, fd)`, `acceptOffer(id)`, `declineNegotiation(id, reason)`, `withdrawNegotiation(id, reason)`, `getQuoteCheckout(quoteId, method)`, `buyQuote(prev, fd)` (redirects to the order).
  - Errors: `NEGOTIATION_OPEN` «لديك تفاوض مفتوح على هذا المنتج», `NOT_YOUR_TURN` «بانتظار رد الطرف الآخر», `TOO_MANY_OFFERS` «وصل التفاوض إلى الحد الأقصى من العروض (20)», `PRICE_INVALID` «اكتب سعراً صحيحاً للوحدة», `LEAD_DAYS_INVALID` «مدة التسليم غير صالحة (0–120 يوماً)», `VALIDITY_INVALID` «صلاحية العرض من يوم إلى 30 يوماً», `QUOTE_EXPIRED` «انتهت صلاحية عرض السعر أو تم استخدامه», `QUOTE_LOCKED` «سعر هذا الطلب ثابت بعرض سعر ملزم».
  - Templates: `negotiation_new` «تفاوض جديد على <name>», `negotiation_update` «تحديث على التفاوض <reference>» with links to the right side.
  - Catalogue `ProductDetail` gains `negotiable: boolean`, `negotiationId: string | null`.
  - Cron JSON gains `negotiations` (`null` on failure, like `orders`).

- [ ] **Step 1: Write failing unit tests**: labels for all 7 states; `negotiationActions` truth table (owner on own turn, supplier waiting, ended, quote expired); `supplierOfferSchema` converts `"3800.50"` → `380050`, refuses `valid_days 0` and `lead_days_min > max`; the error codes map; templates render both types; cron route includes `negotiations`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/negotiations-lib.test.ts tests/unit/cron-outbox-route.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same — Expected: PASS; `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit** `feat(negotiations): library, actions, notifications and the daily timeout`.

### Task 4: Owner screens

**Files:**
- Create: `src/components/negotiations/offer-timeline.tsx`, `offer-form.tsx`, `negotiation-panel.tsx`, `quote-card.tsx`, `quote-checkout-form.tsx`, `negotiation-list.tsx`, `negotiation-tabs.tsx`
- Create: `src/app/owner/partners/[id]/negotiate/page.tsx`, `src/app/owner/partners/negotiations/page.tsx`, `src/app/owner/partners/negotiations/[id]/page.tsx`
- Modify: `src/components/partners/product-detail.tsx` (button «تفاوض على السعر» when `negotiable` and no `negotiationId`, else «متابعة التفاوض»), `src/app/owner/partners/page.tsx` («مفاوضاتي» beside «طلباتي»)
- Test: `tests/unit/negotiations-owner.test.tsx`

**Interfaces:** Consumes Task 3. `OfferForm({role, view, action})` shows supplier-only fields when `role === 'supplier'`; `NegotiationPanel({view, actions})` shows the timeline, the turn line («دورك للرد» / «بانتظار رد المورد»), the buttons from `negotiationActions`, and when agreed the `QuoteCard` with «عرض سعر نهائي ملزم — صالح حتى <date>» and «تأكيد الشراء» linking to the checkout section; `QuoteCheckoutForm` like `CheckoutForm`: method, address, note, live `getQuoteCheckout`, hidden `expected_total`/`expected_deposit`. The conversation is embedded with `Thread embedded`.

- [ ] **Step 1: Failing tests**: product page shows «تفاوض على السعر» for a negotiable product and «متابعة التفاوض» with an id; the panel shows the turn line and only allowed buttons; the quote card shows the validity sentence and the total; the checkout submits the fetched total and deposit; the list shows whose turn it is.
- [ ] **Step 2: Run** `npx vitest run tests/unit/negotiations-owner.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS; `npx tsc --noEmit`, `npx eslint . --quiet` clean.
- [ ] **Step 5: Commit** `feat(negotiations): owner negotiation pages and quote checkout`.

### Task 5: Supplier screens

**Files:**
- Create: `src/app/supplier/negotiations/page.tsx`, `src/app/supplier/negotiations/[id]/page.tsx`
- Modify: `src/components/purchases/supplier-tabs.tsx` (tab «التفاوض»), `src/components/app/supplier-nav.tsx` (`also` prefix `/supplier/negotiations`), `src/app/supplier/page.tsx` and `src/components/supplier/engagement-stats.tsx` (counter «مفاوضات بانتظار ردّك»)
- Test: `tests/unit/negotiations-supplier.test.tsx`

**Interfaces:** Consumes Tasks 3–4 (`NegotiationPanel` with `role 'supplier'`, `OfferForm` supplier fields prefilled with the city's base fees and lead days and validity 3).

- [ ] **Step 1: Failing tests**: tabs include «التفاوض» with the my-turn count; the supplier form shows fees, days and validity, prefilled; the home counter renders.
- [ ] **Step 2: Run** `npx vitest run tests/unit/negotiations-supplier.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(negotiations): supplier negotiations tab`.

### Task 6: Routes, final review, live

**Files:** Modify `tests/e2e/supplier.e2e.ts` (signed-out redirects for `/owner/partners/negotiations`, `/supplier/negotiations`).

- [ ] **Step 1:** Add the e2e routes; run `pkill -f next-server; NODE_USE_ENV_PROXY=1 npm run build && npm run test:e2e` — Expected: all pass.
- [ ] **Step 2:** Full suites: `npm run test:db`, `npx vitest run --reporter=dot`, `npx tsc --noEmit`, `npx eslint . --quiet` — Expected: green.
- [ ] **Step 3:** Final whole-branch review; fix pass for Critical/Important with RED→GREEN tests.
- [ ] **Step 4:** Apply `0046_supplier_negotiations` live; verify anon has no execute on the new functions, internal ones closed to authenticated, bookings/properties counts unchanged; advisors (security).
- [ ] **Step 5:** Fast-forward main, push origin and live, Vercel READY, the new route redirects to /login.
