# Partner Pricing Phase 2 — Owner Catalogue and Inquiries Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Subscribed chalet owners browse suppliers' published products city-first and ask about a product in a
conversation with attachments; suppliers answer from «مركز العملاء والطلبات»; the admin switches the section per plan.

**Architecture:** Two migrations add the access rule, owner-safe catalogue RPCs, product views, and inquiry tables
with RPC-only writes and a private attachments bucket. Server modules in `src/lib/partners/` wrap the RPCs; owner pages
live under `/owner/partners`, supplier pages under `/supplier/inbox`, and the plan switch under `/admin/plans`.

**Tech Stack:** Next.js 16 (Server Components, Server Actions, cacheComponents), React 19, Supabase Postgres
(SECURITY DEFINER RPCs, RLS, Storage), Zod 4, Vitest (unit + `vitest.db.config.ts`), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-14-partner-pricing-design.md` — section «Phase 2 — owner catalogue and inquiries»
(plus the phase-1 sections it builds on).

## Global Constraints

- Do not touch stays, bookings, the guest services marketplace or their payments.
- No demo screens or dead buttons: no «اشترِ» or «تفاوض» button in this phase; a counter appears only when filled.
- A price is never presented as final: the product page and cards carry a notice that delivery, installation and VAT are separate.
- The badge and struck base price only when `product_partner_benefit` reports a real saving.
- An inquiry never takes payment. No fees or commission anywhere.
- Owners see only products that are `published`, of an `approved` supplier, in an `active` category.
- A supplier never sees another supplier's data; an owner never sees another owner's conversations.
- The supplier sees the owner's full name and chosen city only — no phone or email.
- Writes only through RPCs; errors are message codes mapped to Arabic in `src/lib/partners/errors.ts`.
- Money in halalas; display with `formatSAR`.
- Arabic RTL, mobile first, Jolt look (existing components in `src/components/ui`).
- Migrations are `0041_partner_catalogue.sql` and `0042_supplier_inquiries.sql`; live apply happens only after the final review.
- Commit messages end with the two attribution lines (Co-Authored-By / Claude-Session) given in the session.

## Review Focus

1. A suspended supplier, hidden or suspended product, or hidden category reached by a direct product URL — the owner gets «not found», and an open conversation becomes read-only (test in Task 1 and Task 2).
2. An owner whose trial expired — the catalogue and send are refused, existing conversations stay readable (Task 1, Task 2).
3. Attachment names that try to escape the inquiry folder (`../`, another inquiry's id, wrong extension) — refused before any upload and by the RPC (Task 2, Task 4).
4. A supplier member of supplier A reading or replying to supplier B's inquiry by id — refused (Task 2).
5. A product with variants only (no product-level price) in the catalogue's lowest-price sort and card — uses the lowest variant subscriber price, not null-first (Task 1).

---

### Task 1: Migration 0041 — access, catalogue RPCs, views, plan switch

**Files:**
- Create: `supabase/migrations/0041_partner_catalogue.sql`
- Test: `tests/db/partner-catalogue.test.ts`
- Modify: `tests/db/fixtures.ts` (add `publishedProduct`)

**Interfaces:**
- Consumes (phase 1): `product_partner_benefit(uuid) → jsonb`, `product_cities(uuid)`, `notify_*`, `is_admin()`, `activeTrial`, `expireSubscription`, `approvedSupplier`, `completeProduct`.
- Produces:
  - `has_partner_pricing() → boolean` (authenticated). True for admins, or the caller's subscription `trialing|active`, `current_period_end > now()`, plan `features->>'partner_pricing' = 'true'`.
  - `product_visible(p_product uuid) → boolean` (internal, revoked from authenticated): published + supplier approved + category active (a null category counts as not visible).
  - `partner_catalogue(p_city int, p_category int, p_q text, p_sort text, p_limit int, p_offset int) → setof jsonb`. Each row: `{id, name, brand, category_id, supplier_id, supplier_name, cover_path, price_type, show_negotiable, sub_price, base_price, stock_status, delivery_fee, free_delivery, benefit, published_at}` where `sub_price`/`base_price` are the unit with the lowest subscriber price (variants considered), `delivery_fee` is from `product_cities` for `p_city` (null when delivery unavailable there). Lists only visible products serving `p_city` (delivery or installation available). `p_sort` `'newest'` (published_at desc) or `'price'` (sub_price asc nulls last, then newest). `p_q` matches name or brand with `ilike`, trimmed, max 60 chars. `p_limit` clamped 1–48. Raises `NO_ACCESS` (42501) without access.
  - `partner_product(p_product uuid, p_city int) → jsonb`: `{product:{…owner-safe fields incl. specs, video_url, description, warranty, sale_terms, return_policy, min_order_qty, prices_include_vat, offer_valid_until, installation_available}, images:[path…], variants:[{id,name,base_price,partner_price,stock_status,quantity}], stock:{status,quantity}|null, offers:[live offers {kind,value,value_kind,min_qty,ends_at}], cities:[{city_id, name_ar, delivery_available, delivery_fee, installation_available, installation_fee, lead_days_min, lead_days_max}], supplier:{id, trade_name, logo_path, main_city, about, vat_registered}, benefit}`. `NO_ACCESS` or `NOT_FOUND` (P0002) when not visible.
  - `record_product_view(p_product uuid) → void`: only for an owner (not admin, not supplier member) with access and a visible product; inserts into `product_views(product_id, owner_id, viewed_on date default Riyadh today)` on conflict do nothing; on insert increments `supplier_products.view_count`. Silently returns otherwise.
  - `product_views` table: PK `(product_id, owner_id, viewed_on)`, RLS read for supplier members of the product's supplier and admins, no writes.
  - `supplier_view_counts(p_days int) → table(product_id uuid, views bigint)` for the caller's supplier (`require_supplier()`), last `p_days` days (1–365).
  - `admin_set_plan_partner_pricing(p_plan_key text, p_enabled boolean) → void`: `ADMIN_ONLY`, `NOT_FOUND`; sets only `features.partner_pricing`.
  - Migration sets `features = features || '{"partner_pricing": true}'` on `basic` and `premium`.
  - Fixture `publishedProduct(c, s, extra?) → Promise<string>`: `completeProduct` + publish with prereview off (restore flag after).

- [ ] **Step 1: Write the failing tests** in `tests/db/partner-catalogue.test.ts`:
  - `"an owner on a trial with partner_pricing sees published products of approved suppliers in their city"` — owner with `activeTrial`, published product in supplier city → `partner_catalogue(city, null, null, 'newest', 24, 0)` contains the id with `supplier_name`, `sub_price`, `benefit.badge` key present.
  - `"no access without a live subscription or when the plan lacks partner_pricing"` — no subscription → `expectError(..., "NO_ACCESS")`; `expireSubscription` → `NO_ACCESS`; trial + `admin_set_plan_partner_pricing('premium', false)` → `NO_ACCESS`; restore true in `finally`.
  - `"draft, hidden, suspended-supplier and hidden-category products are invisible, also by direct id"` — each case → absent from catalogue and `partner_product` raises `NOT_FOUND`.
  - `"only products serving the chosen city are listed"` — another city id → absent.
  - `"price sort uses the lowest variant subscriber price"` — product A base 50000, product B variants (30000 / 90000, no product price) → `'price'` sort gives B before A and B.sub_price = 30000.
  - `"search matches name or brand"` — `p_q` = brand → present; nonsense → absent.
  - `"partner_product returns owner-safe data without review notes or supplier contact"` — result has no keys `review_note`, `badge_note`, `contact_phone`, `email`, `cr_number`; `cities[0].delivery_fee` equals area fee.
  - `"a view counts once per owner per day and not for admins or the supplier"` — owner calls twice → view_count 1; admin and supplier calls → still 1; `supplier_view_counts(30)` as supplier → views 1.
  - `"only an admin can switch a plan's partner_pricing"` — owner → `ADMIN_ONLY`; admin false/true flips `features->>'partner_pricing'` and leaves `services_marketplace` unchanged.
  - `"anon cannot call the catalogue RPCs"` — `as(c, null, …)` → `expectDenied`.

- [ ] **Step 2: Run to verify failure**
  Run: `npx vitest run -c vitest.db.config.ts tests/db/partner-catalogue.test.ts`
  Expected: FAIL — function `partner_catalogue` does not exist.

- [ ] **Step 3: Write `0041_partner_catalogue.sql`** with the objects above; grants: execute on `has_partner_pricing`, `partner_catalogue`, `partner_product`, `record_product_view`, `supplier_view_counts`, `admin_set_plan_partner_pricing` to authenticated, revoked from public/anon; internal helpers revoked from authenticated. Add `audit_row` trigger on `plans` if not present. Run `./scripts/db-reset.sh`.

- [ ] **Step 4: Run to verify pass**
  Run: `npx vitest run -c vitest.db.config.ts tests/db/partner-catalogue.test.ts`
  Expected: PASS (10 tests).

- [ ] **Step 5: Commit** — `feat(partners): owner access, catalogue and product RPCs, product views, plan switch`

---

### Task 2: Migration 0042 — inquiries, messages, attachments bucket, notifications

**Files:**
- Create: `supabase/migrations/0042_supplier_inquiries.sql`
- Test: `tests/db/supplier-inquiries.test.ts`

**Interfaces:**
- Consumes: Task 1 `has_partner_pricing()`, `product_visible(uuid)`; phase 1 `notify_user`, `notify_supplier`, `is_supplier_member`.
- Produces:
  - Tables `supplier_inquiries` and `inquiry_messages` exactly as the spec lists (`status` check `open|closed`, `last_sender` check `owner|supplier`, `sender_kind` same, `body` 0–2000, `attachments text[]` ≤ 5). RLS select: owner = `owner_id = auth.uid()`; supplier members via `is_supplier_member(supplier_id)`; admins. Messages via the parent inquiry. No write grants.
  - `start_inquiry(p_product uuid, p_city int, p_body text, p_files text[], p_id uuid) → uuid` — owner with access, product visible and serving `p_city` (else `NOT_FOUND` / `CITY_NOT_SERVED`); upserts the `(product, owner)` conversation (reopens if closed, updates city), adds the message, notifies `inquiry_new` to the supplier with payload `{inquiry_id, name: product name, owner_name}`.
  - `send_inquiry_message(p_inquiry uuid, p_body text, p_files text[]) → uuid` — caller is the owner (needs access) or a supplier member; else `NOT_FOUND`. Refuses `INQUIRY_LOCKED` when the product is no longer visible. Reopens if closed; sets `last_sender`, `last_message_at`, the sender's `*_read_at`; notifies the other side `inquiry_message` `{inquiry_id, name, from: 'owner'|'supplier'}`.
  - `close_inquiry(p_inquiry uuid) → void`, `mark_inquiry_read(p_inquiry uuid) → void` — either participant.
  - Message checks (shared internal `check_inquiry_message(p_inquiry, p_body, p_files)`): trimmed body 1–2000 or empty with ≥1 file (`MESSAGE_EMPTY`, `MESSAGE_TOO_LONG`); ≤ 5 files (`TOO_MANY_FILES`); each path matches `^<inquiry id>/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$` (`FILE_INVALID`); 30 messages per sender per rolling hour (`RATE_LIMITED`).
  - `inquiry_participant(p_inquiry uuid) → text` — `'owner'|'supplier'|'admin'` or null; used by the server before uploading.
  - Attachments are uploaded before the message exists, so the server needs the conversation id first: `start_inquiry` takes a fifth argument `p_id uuid`, used only when the `(product, owner)` conversation does not yet exist; `inquiry_for_product(p_product uuid) → uuid` returns the caller's existing id or null, and the server reserves a UUID when null. The RPC accepts only paths under the id it ends up using.
  - `inquiry_state(p_inquiry uuid) → jsonb {locked: boolean, status}` for participants (`NOT_FOUND` otherwise): `locked` when the product is no longer visible.
  - Private bucket `inquiry-files` (public false, 10 MB, `image/jpeg, image/png, image/webp, application/pdf`); storage select policy for authenticated `can_read_inquiry_object(name)` (participant of the first-segment inquiry or admin). No insert/update/delete policy for authenticated (the service role uploads).
  - `supplier_inquiry_counts() → jsonb {open, waiting}` for the caller's supplier (`waiting` = open with `last_sender = 'owner'`).
  - `audit_row` triggers are **not** added on messages (volume); add on `supplier_inquiries`.

- [ ] **Step 1: Write the failing tests** in `tests/db/supplier-inquiries.test.ts`:
  - `"an owner starts a conversation, the supplier is notified and replies, the owner is notified"` — notifications of types `inquiry_new` and `inquiry_message` exist for the right users (in_app + email).
  - `"asking again continues the same conversation and reopens it"` — close, then `start_inquiry` again → same id, status open, 2 messages.
  - `"another owner and another supplier cannot read or write the conversation"` — select returns 0 rows; `send_inquiry_message` → `NOT_FOUND`.
  - `"sending is refused when the product is hidden or the supplier suspended, reading still works"` — `INQUIRY_LOCKED`; owner select still returns the messages.
  - `"an owner without access cannot start or send but can still read"` — `expireSubscription` → `NO_ACCESS` on both; select works.
  - `"message rules: empty, too long, too many files, foreign or traversal paths"` — `MESSAGE_EMPTY`, `MESSAGE_TOO_LONG` (2001 chars), `TOO_MANY_FILES` (6), `FILE_INVALID` for `other-id/x.pdf`, `<id>/../x.pdf`, `<id>/<uuid>.exe`; an attachment-only message passes.
  - `"thirty-one messages in an hour are rate limited"` — loop 30 OK, 31st `RATE_LIMITED`.
  - `"counts and read marks"` — `supplier_inquiry_counts()` `{open:1, waiting:1}`; after supplier reply waiting 0; `mark_inquiry_read` sets `supplier_read_at`.
  - `"the supplier sees the owner's name but no contact"` — the RPCs and RLS-readable columns contain no phone/email (inquiry row keys).
  - `"inquiry_state reports locked after the product is hidden"` — false, then hide → true.
  - `"inquiry_participant and can_read_inquiry_object"` — owner `'owner'`, member `'supplier'`, stranger null; object path of the inquiry true for owner, false for stranger.

- [ ] **Step 2: Run to verify failure**
  Run: `npx vitest run -c vitest.db.config.ts tests/db/supplier-inquiries.test.ts`
  Expected: FAIL — relation/function does not exist.

- [ ] **Step 3: Write `0042_supplier_inquiries.sql`**; `./scripts/db-reset.sh`.

- [ ] **Step 4: Run to verify pass**, then the whole DB suite: `npm run test:db`
  Expected: all green.

- [ ] **Step 5: Commit** — `feat(partners): product inquiries with attachments and notifications`

---

### Task 3: Owner catalogue — library, nav, catalogue and product pages

**Files:**
- Create: `src/lib/partners/catalogue.server.ts`, `src/lib/partners/catalogue.ts` (pure mapping/types), `src/lib/partners/errors.ts`
- Create: `src/app/owner/partners/page.tsx`, `src/app/owner/partners/[id]/page.tsx`
- Create: `src/components/partners/locked.tsx`, `catalogue-filters.tsx`, `product-card.tsx`, `product-detail.tsx`, `price-block.tsx`
- Modify: `src/components/app/owner-nav.tsx` (add «أسعار شركاء Jolt», icon `BadgePercent`, href `/owner/partners`, active by prefix `/owner/partners`)
- Modify: `src/lib/notifications/templates.ts` (templates `inquiry_new` → `/supplier/inbox/<id>`, `inquiry_message` → owner `/owner/partners/inquiries/<id>` when `from = 'supplier'`, supplier `/supplier/inbox/<id>` when `from = 'owner'`)
- Test: `tests/unit/partners-catalogue.test.ts`, `tests/unit/partners-pages.test.tsx`, `tests/unit/notification-templates.test.ts` (extend existing)

**Interfaces:**
- Consumes: Task 1 RPCs; `offerText` (`src/lib/supplier/offer-text.ts`), `BadgeState`-like rendering, `formatSAR`, `requireOwnerProperty`/`listOwnerProperties` for the default city.
- Produces:
  - `type CatalogueCard = { id; name; brand: string|null; supplierName; coverUrl: string|null; priceType: 'fixed'|'from'|'negotiable'; negotiable: boolean; subPrice: number|null; basePrice: number|null; strike: boolean; stock: StockStatus; deliveryFee: number|null; freeDelivery: boolean; badge: boolean; savingText: string|null }`
  - `toCard(row: unknown): CatalogueCard` in `catalogue.ts` — `strike` only when `benefit.saving_amount > 0` and `basePrice` set; `savingText` «وفّر X» or «حتى X» when `up_to`.
  - `hasPartnerAccess(): Promise<boolean>`, `loadCatalogue(f: {city:number; category?:number; q?:string; sort:'newest'|'price'; page:number}): Promise<{cards: CatalogueCard[]; more: boolean}>`, `loadPartnerProduct(id: string, city: number): Promise<PartnerProduct|null>`, `recordView(id: string): Promise<void>`, `catalogueCities(): Promise<{id:number; name:string}[]>` (cities that have at least one approved supplier area), `defaultCity(ownerId: string): Promise<number|null>`.
  - `partnerErrorMessage(raw: string): string` with: `NO_ACCESS` «هذا القسم متاح للمشتركين في باقة تشمل أسعار شركاء Jolt», `NOT_FOUND` «المنتج غير متاح», `CITY_NOT_SERVED` «المورد لا يخدم هذه المدينة», `INQUIRY_LOCKED` «لم يعد هذا المنتج متاحاً، لا يمكن إرسال رسائل جديدة», `MESSAGE_EMPTY` «اكتب رسالتك أو أرفق ملفاً», `MESSAGE_TOO_LONG` «الرسالة أطول من 2000 حرف», `TOO_MANY_FILES` «يمكن إرفاق 5 ملفات كحد أقصى», `FILE_INVALID` «الملف يجب أن يكون صورة أو PDF حتى 10 ميجابايت», `RATE_LIMITED` «أرسلت رسائل كثيرة، حاول بعد قليل»; fallback «تعذّر تنفيذ الطلب، حاول مرة أخرى».
  - Image URLs come from the public `supplier-media` bucket (`publicUrl` helper already used by phase 1).

- [ ] **Step 1: Failing unit tests**
  - `partners-catalogue.test.ts`: `toCard` strikes the base price only with a positive saving; no strike and no badge text when `benefit.badge` false; `savingText` «حتى» with `up_to`; `partnerErrorMessage("x NO_ACCESS y")` → the Arabic copy above; unknown → fallback.
  - `partners-pages.test.tsx` (mock `@/lib/partners/catalogue.server`): without access the page shows «أسعار شركاء Jolt» explanation and a link to `/owner/subscription`, and no product names; with cards it renders card names, «يبدأ من» for `from`, «قابل للتفاوض» when negotiable, «توصيل مجاني» when `freeDelivery`; product detail shows «استفسر عن المنتج», the price notice text containing «التوصيل», and no button named «اشترِ» or «تفاوض».
  - templates test: `inquiry_new` href `/supplier/inbox/<id>`; `inquiry_message` with `from: 'supplier'` → `/owner/partners/inquiries/<id>`.

- [ ] **Step 2: Run** `npx vitest run tests/unit/partners-catalogue.test.ts tests/unit/partners-pages.test.tsx tests/unit/notification-templates.test.ts` — Expected: FAIL (modules missing).

- [ ] **Step 3: Implement** the library, components and pages. Catalogue page reads `searchParams` (`city`, `cat`, `q`, `sort`, `page`), defaults the city with `defaultCity`, renders filters as a GET form (no client JS required except the city select auto-submit). Product page calls `recordView` (fire-and-forget, errors ignored) and `notFound()` when null. The product page's «استفسر عن المنتج» is a link to `/owner/partners/[id]/ask?city=<city>`, which Task 4 creates.

- [ ] **Step 4: Run** the three unit files, then `npx vitest run --reporter=dot`, `npx tsc --noEmit`, `npx eslint . --quiet` — Expected: all pass.

- [ ] **Step 5: Commit** — `feat(partners): owner catalogue and product page`

---

### Task 4: Inquiries UI — owner and supplier

**Files:**
- Create: `src/lib/partners/inquiries.server.ts`, `src/lib/partners/inquiry-files.server.ts`
- Create: `src/app/owner/partners/actions.ts`, `src/app/owner/partners/[id]/ask/page.tsx`, `src/app/owner/partners/inquiries/page.tsx`, `src/app/owner/partners/inquiries/[id]/page.tsx`
- Create: `src/app/supplier/inbox/page.tsx`, `src/app/supplier/inbox/[id]/page.tsx`, `src/app/supplier/inbox/actions.ts`
- Create: `src/components/partners/thread.tsx` (messages + attachment links), `message-form.tsx` (client, textarea + file input multiple, `useActionState`), `inquiry-list.tsx`
- Modify: `src/components/app/supplier-nav.tsx` (add «مركز العملاء والطلبات», icon `Inbox`, `/supplier/inbox`, prefix)
- Test: `tests/unit/inquiry-files.test.ts`, `tests/unit/partners-inquiries.test.tsx`

**Interfaces:**
- Consumes: Task 2 RPCs and bucket; Task 3 `partnerErrorMessage`.
- Produces:
  - `INQUIRY_FILE_TYPES = ["image/jpeg","image/png","image/webp","application/pdf"]`, `INQUIRY_FILE_MAX = 10 * 1024 * 1024`, `checkFiles(files: File[]): string|null` (Arabic error or null; empty-size files ignored), `inquiryPath(inquiryId: string, type: string): string` (`<id>/<randomUUID>.<ext>`, ext jpg/png/webp/pdf), `uploadInquiryFiles(id, files) → Promise<string[]>`, `removeInquiryFiles(paths)`, `signedInquiryUrls(paths) → Promise<Record<string,string>>` (600 s, service role) — all in `inquiry-files.server.ts`.
  - `listMyInquiries(role: 'owner'|'supplier', filter?: 'all'|'waiting'|'closed'): Promise<InquiryRow[]>`, `loadInquiry(id): Promise<InquiryThread|null>` (RLS read; joins product name/cover, owner `full_name` for suppliers, supplier `trade_name` for owners, city name; messages ordered by time; signed URLs for attachments).
  - Server actions (all return `{ ok: boolean; message?: string }`): owner `askAboutProduct(prev, fd)` (fields `product`, `city`, `body`, `files[]`): checks files → `inquiry_for_product` or reserve UUID → `inquiry_participant` is not needed for a new id → upload → `start_inquiry(..., p_id)`; on RPC error remove files; redirect to the conversation. Shared `sendMessage(prev, fd)` (`inquiry`, `body`, `files[]`): `inquiry_participant` non-null else refuse before upload → upload → `send_inquiry_message` → remove files on error. `closeInquiry(prev, fd)`. Pages call `mark_inquiry_read` on open.
  - Supplier inbox filters via `?f=waiting|closed`; list row shows product, owner name, city, last message time, «بانتظار ردك» when `last_sender = 'owner'` and open, unread dot when `last_message_at > supplier_read_at`.

- [ ] **Step 1: Failing unit tests**
  - `inquiry-files.test.ts`: `checkFiles` refuses 6 files, an `.exe`/`text/plain` type, an 11 MB file, accepts 5 valid; `inquiryPath(id, "application/pdf")` matches `^<id>/[0-9a-f-]{36}\.pdf$`.
  - `partners-inquiries.test.tsx` (mock server modules and actions): the thread renders both sides' messages with sender labels («أنت», supplier trade name / owner name) and attachment links; a locked thread shows «لم يعد هذا المنتج متاحاً» and no form; the supplier list shows «بانتظار ردك» for a waiting row; the message form shows the action error text.

- [ ] **Step 2: Run** `npx vitest run tests/unit/inquiry-files.test.ts tests/unit/partners-inquiries.test.tsx` — Expected: FAIL.

- [ ] **Step 3: Implement** library, actions, components and pages. `InquiryThread.locked` comes from `inquiry_state`.

- [ ] **Step 4: Run** the unit files and DB test, then full unit suite, `tsc`, `eslint` — Expected: all pass.

- [ ] **Step 5: Commit** — `feat(partners): inquiries for owners and the supplier inbox`

---

### Task 5: Supplier counters and views, admin plans page

**Files:**
- Modify: `src/app/supplier/page.tsx` (three StatCards: «المشاهدات (30 يوماً)», «استفسارات مفتوحة», «بانتظار ردك»), `src/lib/supplier/data.server.ts` (`myEngagement(): Promise<{views30: number; open: number; waiting: number}>`), `src/lib/supplier/products.server.ts` + `src/components/supplier/product-row.tsx` (show «المشاهدات: N» from `supplier_view_counts(30)`)
- Create: `src/app/admin/plans/page.tsx`, `src/app/admin/plans/actions.ts` (`setPlanPartnerPricing(prev, fd)`), `src/components/admin/plan-switches.tsx`
- Modify: `src/lib/admin/links.ts` (add «الباقات» `/admin/plans`, icon `Crown`, after «الموردون»), `tests/unit/admin-nav.test.tsx`
- Test: `tests/unit/admin-plans.test.tsx`, extend `tests/unit/supplier-home.test.tsx` if it exists, else create it

**Interfaces:**
- Consumes: Task 1 `supplier_view_counts`, `admin_set_plan_partner_pricing`; Task 2 `supplier_inquiry_counts`.
- Produces: `listPlansForAdmin(): Promise<{key; name; price: number; audience; partnerPricing: boolean}[]>` in `src/lib/admin/plans.server.ts`.

- [ ] **Step 1: Failing tests** — admin plans page lists each plan with a switch labelled «أسعار شركاء Jolt» reflecting `partnerPricing`, and an `ActionDialog` confirm «إيقاف القسم لهذه الباقة» when turning off; supplier home shows the three counters with values; admin-nav expectation includes «الباقات».
- [ ] **Step 2: Run** them — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** full unit suite, `tsc`, `eslint` — Expected: pass.
- [ ] **Step 5: Commit** — `feat(partners): supplier engagement counters, product views, admin plan switch`

---

### Task 6: e2e routes, review, live, deploy

**Files:**
- Modify: `tests/e2e/supplier.e2e.ts` (signed-out redirects for `/owner/partners`, `/owner/partners/inquiries`, `/supplier/inbox`, `/admin/plans`)

- [ ] **Step 1:** Add the redirects to the e2e file; `pkill -f next-server; NODE_USE_ENV_PROXY=1 npm run build && npm run test:e2e` — Expected: all pass.
- [ ] **Step 2:** Commit — `test(e2e): partner catalogue, inbox and plans routes`.
- [ ] **Step 3:** Final whole-branch review (fresh reviewer), fix pass with RED→GREEN, full suites green.
- [ ] **Step 4:** Apply 0041 then 0042 live; verify: `partner_pricing` true on both plans, bucket `inquiry-files` private with 1 policy, anon cannot execute new RPCs, bookings and properties unchanged. Rolled-back walkthrough (DO block ending in `raise exception`): supplier publishes → trial owner lists catalogue, views product, starts inquiry → supplier replies → notifications 2 types; confirm 0 leftover rows. Run security advisors.
- [ ] **Step 5:** Fast-forward `main`, push `origin` and `live`, confirm the Vercel deployment is READY and `/owner/partners` redirects signed-out users to login.
