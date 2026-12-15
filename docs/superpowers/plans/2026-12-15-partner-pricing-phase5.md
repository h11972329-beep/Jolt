# Partner Pricing Phase 5 — Admin Oversight Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Jolt's admins oversee the partner marketplace (inquiries, negotiations, orders, complaints, misleading-offer
reports, supplier performance, the supplier agreement, recorded-only commission, cities), and owners and suppliers get
complaints, reviews and reports on their own records.

**Architecture:** Migration `0047_partner_oversight.sql` (complaints, reviews, reports) and
`0048_partner_governance.sql` (agreement and its gating, commission settings, cities, admin monitoring and
performance RPCs). TS wrappers in `src/lib/oversight/`; admin pages under `/admin/partners` and `/admin/cities`;
owner/supplier pieces on the existing order and product pages; components in `src/components/oversight/`.

**Tech Stack:** Next.js 16, React 19, Supabase Postgres (SECURITY DEFINER RPCs, RLS), Zod 4, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-14-partner-pricing-design.md` — section «Phase 5 — admin oversight».

## Global Constraints

- Admin RPCs start with `perform public.require_admin()` (or `is_admin()` check raising `ADMIN_ONLY`); admin pages under `/admin` only.
- Jolt holds no money: complaints record a decision note only; commission is recorded only — nothing charged, collected, deducted or shown to the supplier as owed.
- The reporter of a misleading offer is never exposed to the supplier.
- A supplier never sees another supplier's records; an owner never sees another owner's.
- Agreement gating applies only once a version is published: unaccepted current version blocks `publish_product` and `supplier_confirm_order` with `AGREEMENT_REQUIRED`.
- Inactive cities disappear from new choices (catalogue city picker, supplier coverage, onboarding, checkout/negotiation start refuse them with `CITY_NOT_SERVED`); existing records keep them. Cities are never deleted.
- Do not touch bookings, stays or `src/lib/orders/`/`src/components/orders/`.
- Error codes mapped to Arabic in `src/lib/purchases/errors.ts`; notifications in `templates.ts`.
- Money in halalas, `formatSAR`; Arabic RTL; existing UI components.
- Live apply only after the final review. Commit trailers as given in the session.

## Review Focus

1. A party opening a second open complaint on the same order, or a stranger opening one — refused (`COMPLAINT_OPEN` / `NOT_FOUND`) (Task 1).
2. Reviewing an order that is not completed, twice, or someone else's — refused; a hidden review stops counting in the average (Task 1).
3. The supplier reading a report on their product never learns who reported it (Task 1, `admin_reports` only for admins; no supplier RPC returns reporter ids).
4. Agreement published while a supplier has orders waiting: confirm is refused with `AGREEMENT_REQUIRED` until acceptance, but cancel still works (Task 2).
5. A city made inactive mid-flow: new negotiations/orders for it refused, existing order pages still show its name (Task 2).

---

### Task 1: Migration 0047 — complaints, reviews, reports

**Files:** Create `supabase/migrations/0047_partner_oversight.sql`; Test `tests/db/partner-oversight.test.ts`

**Interfaces — Produces (RPCs):**
- Table `order_complaints` (id, reference 'JC'+7 digits, order_id, opened_by uuid, side owner|supplier, kind enum `complaint_kind` not_delivered|damaged|not_as_described|payment|other, description, status enum open|in_review|resolved|rejected, decision_note, decided_by, timestamps); partial unique (order_id, side) where status in (open,in_review). `complaint_messages` (complaint_id, author_id, side owner|supplier|admin, body ≤ 2000, created_at). RLS select-only for parties and admins.
- `open_complaint(p_order uuid, p_kind text, p_description text) → uuid` (party only, order not `new`… allowed on any placed order; `REASON_REQUIRED` for 10–2000; `COMPLAINT_OPEN`); notifies admins (`complaint_new`) and the other party.
- `complaint_message(p_id uuid, p_body text)` (party or admin, not when closed → `BAD_STATE`); `admin_complaint_status(p_id uuid, p_status text, p_note text)` (in_review, resolved, rejected; note 3–1000 required for the last two; notifies both `complaint_update`).
- `complaint_view(p_id) → jsonb` (role, messages, order reference/product); `my_complaints()`; `order_complaints_for(p_order) → setof jsonb`.
- Table `supplier_reviews` (order_id unique, supplier_id, owner_id, stars 1..5, comment ≤ 500, reply ≤ 500, replied_at, hidden boolean, hidden_note). `review_order(p_order, p_stars, p_comment)` (owner of a `completed` order, once → `ALREADY_REVIEWED`, `BAD_STATE`); `reply_review(p_review, p_body)` (supplier once); `admin_hide_review(p_review, p_hidden, p_note)`.
- `supplier_rating(p_supplier) → jsonb {avg, count}` counting visible reviews, null avg when count < 3; included in `partner_product` as `rating`.
- Table `offer_reports` (product_id, reporter_id, reason 10–500, status open|actioned|dismissed, admin_note; unique (product_id, reporter_id)). `report_offer(p_product, p_reason)` (owner with access; `ALREADY_REPORTED`); `admin_resolve_report(p_id, p_decision actioned|dismissed, p_note)`.
- Admin lists: `admin_complaints(p_status)`, `admin_reports(p_status)`.

- [ ] **Step 1: Failing DB tests**: open complaint by owner and by supplier; second open from the same side → `COMPLAINT_OPEN`; stranger → `NOT_FOUND`; admin moves to in_review then resolved with note and both get `complaint_update`; messages after resolved → `BAD_STATE`; review only on completed, once; avg null under 3, counts visible only after hide; report once per product; supplier cannot select `offer_reports`; anon has no execute on any new function.
- [ ] **Step 2: Run** `npx vitest run -c vitest.db.config.ts tests/db/partner-oversight.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the migration (follow 0044/0046 patterns: grants block revoking from public/anon, internal helpers revoked from authenticated).
- [ ] **Step 4: Run** — Expected: PASS; full `npm run test:db` green.
- [ ] **Step 5: Commit** `feat(oversight): complaints, reviews and misleading-offer reports`.

### Task 2: Migration 0048 — agreement, commission, cities, monitoring

**Files:** Create `supabase/migrations/0048_partner_governance.sql`; Test `tests/db/partner-governance.test.ts`

**Interfaces — Produces:**
- `supplier_agreements` (version serial, body text 50–20000, published_at, published_by); `supplier_agreement_acceptances` (supplier_id, version, user_id, accepted_at; pk supplier_id+version). `admin_publish_agreement(p_body) → int`; `current_agreement() → jsonb {version, body, accepted}` for a supplier member; `accept_agreement(p_version)`; `agreement_ok(p_supplier) → boolean` (true when no version published). `publish_product` and `supplier_confirm_order` raise `AGREEMENT_REQUIRED` when not ok (redefine by wrapping: add the check at the top of each, keeping bodies).
- `commission_settings` (singleton: enabled bool default false, pct numeric 0..30) and `commission_overrides` (category_id pk, pct). `admin_save_commission(p_enabled, p_pct, p_overrides jsonb)`. `supplier_orders` gains `commission_pct numeric`, `commission_amount bigint`; a BEFORE INSERT trigger fills them only when enabled (override by product category else global; amount = round(items_total − discount_total) × pct / 100). No supplier RPC returns these columns (order_view excludes them).
- Cities: `admin_save_city(p_id int, p_name_ar, p_name_en, p_region, p_active) → int` (unique name → `CITY_EXISTS`); `negotiation_terms`/`quote_order` city checks refuse inactive cities with `CITY_NOT_SERVED`; supplier coverage save refuses inactive cities.
- Monitoring: `admin_partner_counts() → {open_orders, stale_orders (awaiting_supplier/awaiting_payment > 48h), open_negotiations, open_complaints, open_reports}`; `admin_partner_list(p_kind inquiries|negotiations|orders, p_status text, p_supplier uuid, p_city int, p_q text) → setof jsonb` (newest first, limit 200). Read-only detail reuses `order_view`, `negotiation_view`, `inquiry_state`-based view (all already allow admin; verify and extend if not).
- Performance: `supplier_performance(p_supplier uuid) → jsonb {orders, completed_pct, supplier_cancel_pct, median_first_reply_minutes, rating, complaints_open, complaints_total, reports}`; callable by admins for any supplier and by a member for their own (`NOT_FOUND` otherwise).

- [ ] **Step 1: Failing DB tests**: no agreement → publish works; after publish, unaccepted supplier → `AGREEMENT_REQUIRED` on publish and confirm, cancel still works; after accept → works; commission off → null columns; on with override → recorded; inactive city → `CITY_NOT_SERVED` on start_negotiation and quote_order, existing order_view still shows city; counts and list for admin, `ADMIN_ONLY` for others; performance own vs other supplier.
- [ ] **Step 2: Run** `npx vitest run -c vitest.db.config.ts tests/db/partner-governance.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS; full `npm run test:db` green.
- [ ] **Step 5: Commit** `feat(oversight): supplier agreement, recorded commission, cities and monitoring`.

### Task 3: Library, errors, notifications

**Files:** Create `src/lib/oversight/oversight.ts` (labels, mappers, zod schemas), `oversight.server.ts`, `actions.ts`; Modify `errors.ts`, `templates.ts`, `src/lib/admin/links.ts` (entries «أسعار الشركاء» `/admin/partners`, «المدن» `/admin/cities`); Test `tests/unit/oversight-lib.test.ts`

**Interfaces — Produces:** `COMPLAINT_KIND_LABEL` (not_delivered «لم يصل الطلب», damaged «وصل تالفاً», not_as_described «مختلف عن الوصف», payment «مشكلة في الدفع», other «أخرى»), `COMPLAINT_STATUS_LABEL` (open «مفتوحة», in_review «قيد المراجعة», resolved «تم الحل», rejected «مرفوضة»); `complaintSchema`, `reviewSchema`, `reportSchema`, `agreementSchema`, `commissionSchema`, `citySchema`; server loaders for every RPC above; actions `openComplaint, sendComplaintMessage, setComplaintStatus, reviewOrder, replyReview, hideReview, reportOffer, resolveReport, publishAgreement, acceptAgreement, saveCommission, saveCity`. Errors: `COMPLAINT_OPEN` «لديك شكوى مفتوحة على هذا الطلب», `ALREADY_REVIEWED` «قيّمت هذا الطلب من قبل», `ALREADY_REPORTED` «أبلغت عن هذا المنتج من قبل», `AGREEMENT_REQUIRED` «وافق على اتفاقية الموردين الحالية أولاً», `CITY_EXISTS` «توجد مدينة بهذا الاسم». Templates `complaint_new`, `complaint_update`, `review_new`, `agreement_published` with the right links.

- [ ] Steps: failing unit tests (labels, schemas, errors, templates, links) → FAIL → implement → PASS + tsc → commit `feat(oversight): library, actions and notifications`.

### Task 4: Owner and supplier screens

**Files:** Modify owner and supplier order pages (complaint button «تقديم شكوى», complaint state, review form on completed orders, supplier reply), `product-detail.tsx` (rating line when present; «إبلاغ عن عرض مضلل» dialog), supplier home (agreement banner + performance cards), new `/supplier/agreement` page and `/owner/partners/complaints/[id]`, `/supplier/complaints/[id]` pages; components in `src/components/oversight/`. Test `tests/unit/oversight-screens.test.tsx`.

- [ ] Steps: failing tests (complaint dialog validation, review stars only when completed and not reviewed, report dialog, rating hidden below 3, agreement banner) → FAIL → implement → PASS, tsc, eslint → commit `feat(oversight): complaints, reviews and reports for owners and suppliers`.

### Task 5: Admin screens

**Files:** `/admin/partners` (counters, tabs inquiries/negotiations/orders with filters and search), `/admin/partners/orders/[id]`, `/admin/partners/negotiations/[id]`, `/admin/partners/inquiries/[id]` (read-only), `/admin/partners/complaints` + `[id]`, `/admin/partners/reports`, `/admin/partners/suppliers/[id]` (performance), `/admin/partners/agreement`, `/admin/partners/commission`, `/admin/cities`. Test `tests/unit/oversight-admin.test.tsx`.

- [ ] Steps: failing tests (counters render, filter tabs, complaint decision form requires note, commission page states nothing is charged, cities form) → FAIL → implement → PASS, tsc, eslint → commit `feat(oversight): admin oversight pages`.

### Task 6: Routes, final review, live

- [ ] **Step 1:** e2e signed-out redirects for `/admin/partners`, `/admin/cities`, `/supplier/agreement`; build + `npm run test:e2e` — Expected: all pass.
- [ ] **Step 2:** Full suites (`./scripts/db-reset.sh` first), unit, tsc, eslint — green.
- [ ] **Step 3:** Final whole-branch review; fix pass.
- [ ] **Step 4:** Apply 0047 and 0048 live; verify grants, counts unchanged; advisors.
- [ ] **Step 5:** Fast-forward main, push origin and live, Vercel READY, spot-check routes.
