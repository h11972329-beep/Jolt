# Jolt Partner Pricing — Phase 1 (suppliers and products) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Suppliers sign up, build a store (profile, cities, delivery and installation rates, terms) and manage their own products (photos, variants, stock, prices, offers). The admin approves suppliers and products and manages categories. Nothing touches bookings or the guest services marketplace.

**Architecture:**
- A new `supplier` role and `/supplier` area. Membership in `supplier_users` decides every access rule in Postgres (RLS + SECURITY DEFINER RPCs), and status columns change only through RPCs.
- Product publishing is a database check, `product_missing(product)`, returning what is missing.
- The badge is one function, `product_partner_benefit(product)`.
- The UI follows the service-provider area (`src/app/provider`, `src/lib/provider/*`) and the admin queues (`src/app/admin/properties`).

**Tech Stack:** Next.js 16 (App Router, Server Actions, cacheComponents), Supabase Postgres + Storage, Vitest (unit + `npm run test:db`), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-14-partner-pricing-design.md` (programme section + "Phase 1" + "Calls made after the builder check").

## Global Constraints

- Arabic RTL, mobile first. Keep the Jolt look: purple primary, blue interactive, green success, #F7F6F1 background, white cards.
- Money is in halalas (`bigint`), entered in riyals with `toHalalas`, and shown with `formatSAR`.
- **Do not modify** booking, stay, guest-services or payment tables or functions. Only these shared pieces may change:
  - `app_role`, `handle_new_user` (signup), `feature_flags` rows, roles/proxy/nav code;
  - the flag label «تسجيل الموردين» → «تسجيل مقدمي الخدمات»;
  - `templates.ts`.
- `ALTER TYPE public.app_role ADD VALUE 'supplier'` goes alone in migration 0036, because Postgres cannot use a new enum value in the same transaction.
- Validation copies the parse-function style of `src/lib/provider/schemas.ts`. The server re-validates everything, and the database re-checks everything.
- No fees, commission or invoices for suppliers. No owner-facing surface in this phase.
- Commits end with the session trailers. Never deploy `supabase/shim/auth_shim.sql` live.

## Review Focus

1. **Cross-supplier writes:** a member of supplier A inserting or updating a row of supplier B (product, image, variant, inventory, rate, offer, service area, storage object `B/...`) must be denied. Tests in Tasks 2 and 3.
2. **Status forgery:** a supplier setting their own `suppliers.status = 'approved'`, product `status = 'published'`, `badge_blocked = false` or `admin_flag = false` by a direct UPDATE must be refused. Tests in Tasks 2 and 3.
3. **A badge with no real benefit:**
   - `partner_price >= base_price`;
   - an expired or overlapping offer;
   - free delivery where every served city's fee is 0;
   - a percent offer with no base price.

   None may yield a badge or a saving. Test in Task 3.
4. **Publishing an incomplete product, or publishing while the supplier is not approved,** must be refused with the missing list. Test in Task 3.
5. **Identity fields after approval:** trade name, legal name, CR and VAT stay unchanged by a supplier update. Test in Task 2.

---

### Task 1: Role, signup and flags (migrations 0036, 0037)

**Files:**
- Create: `supabase/migrations/0036_supplier_role.sql` (only `alter type public.app_role add value if not exists 'supplier';`), `supabase/migrations/0037_supplier_signup.sql`
- Modify: `src/lib/auth/roles.ts`, `src/proxy.ts`, `src/components/auth/signup-page.tsx`, `src/components/auth/signup-form.tsx`, `src/app/(auth)/signup/page.tsx`, `src/components/admin/flags-list.tsx`, `src/lib/flags.server.ts` (flag keys)
- Create: `src/app/(marketing)/suppliers/page.tsx`, `src/app/(marketing)/suppliers/terms/page.tsx`
- Test: `tests/db/supplier-signup.test.ts`, `tests/unit/roles.test.ts` (extend), `tests/unit/supplier-marketing.test.tsx`

**Interfaces:**
- Produces:
  - role `supplier`, label «مورد»;
  - flags `supplier_signup` (true) and `supplier_product_prereview` (true);
  - `homeForRoles` order super_admin > provider > supplier > owner;
  - `Area` includes `"supplier"`;
  - `/supplier` protected;
  - `SignupPage({ role: "owner" | "provider" | "supplier" })`;
  - the terms page shows version `v1` and exports `SUPPLIER_TERMS_VERSION = "v1"` from `src/lib/supplier/terms.ts`.

- [ ] **Step 1: Failing tests.**
  - **DB:** a signup with `raw_user_meta_data.role = 'supplier'` gets the supplier role and no other; with `supplier_signup` off it is refused like the provider path; `platform.test.ts` expectations gain the two new flags at their defaults.
  - **Unit:**
    - `homeForRoles(["supplier"])` is `/supplier`;
    - `decideAccess` lets a supplier into `supplier` and redirects them from `owner`;
    - the flags list shows «تسجيل مقدمي الخدمات» and «تسجيل الموردين (شركاء Jolt)»;
    - `/suppliers` renders the signup link to `/signup?role=supplier`;
    - the terms page renders its five rules (spec call 7).
- [ ] **Step 2:** Run `npm run test:db -- supplier-signup platform` and `npx vitest run tests/unit/roles.test.ts tests/unit/supplier-marketing.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **0037:**
    - `create or replace` `handle_new_user` with `supplier` accepted, gated by `flag('supplier_signup')`. Copy the body from its latest definition and change only the role mapping and flag choice.
    - Insert the two flags.
  - **UI:** COPY for supplier: «سجّل كمورد في شركاء Jolt» / «اعرض منتجاتك لأصحاب الشاليهات المشتركين في Jolt بأسعار خاصة.»
- [ ] **Step 4:** Re-run the tests, then `npm run test:db`. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(suppliers): supplier role, signup and flags`.

### Task 2: Supplier store schema and lifecycle (migration 0038)

**Files:**
- Create: `supabase/migrations/0038_suppliers.sql`
- Test: `tests/db/suppliers.test.ts`, `tests/db/fixtures.ts` (add `draftSupplier`, `approvedSupplier`)

**Interfaces:**
- Consumes: role `supplier` (Task 1).
- Produces:
  - **Tables:**
    - `supplier_status` enum: `draft`, `pending_review`, `approved`, `returned`, `suspended`.
    - `suppliers`: id, trade_name, legal_name, cr_number, vat_number, contact_phone, email, main_city_id, about, logo_path, default_warranty, default_sale_terms, default_return_policy, status `supplier_status` default `draft`, review_note, agreement_accepted_at, agreement_version, commission_pct numeric null, timestamps.
    - `supplier_users`: supplier_id, user_id unique, member_role `'owner'|'staff'`.
    - `supplier_categories`: id serial, name unique, slug unique, sort_order, active. Seed the 10 categories of the spec in order.
    - `supplier_service_areas`: supplier_id, city_id, delivery_available, delivery_fee ≥ 0, installation_available, installation_fee ≥ 0, lead_days_min ≥ 0, lead_days_max ≥ lead_days_min; primary key (supplier_id, city_id).
  - **Helpers:** `my_supplier_id() → uuid`; `is_supplier_member(p_supplier uuid) → boolean`.
  - **RPCs:**
    - `save_supplier_profile(p jsonb) → uuid`: creates on first call with the caller as the `owner` member, else updates. After approval, identity fields in `p` are ignored (spec call 8).
    - `set_supplier_areas(p_rows jsonb) → void`: replaces all rows.
    - `supplier_missing() → text[]`: codes `profile`, `areas`, `terms`.
    - `submit_supplier(p_agreement_version text) → void`:
      - `draft` or `returned` → `pending_review`;
      - errors `INCOMPLETE` (detail = missing list) and `AGREEMENT_REQUIRED`;
      - notifies admins `supplier_submitted`.
    - `admin_review_supplier(p_supplier uuid, p_decision text /* approve|return|suspend|reinstate */, p_note text) → void`:
      - `NOTE_REQUIRED` for return and suspend;
      - `BAD_TRANSITION`;
      - notifies the supplier `supplier_<decision>` in-app + email.
  - **RLS:**
    - Members select/update their supplier and areas; admins all.
    - A guard trigger refuses changes to status, review_note, agreement and commission columns unless `is_trusted_caller()` or inside an RPC (follow the `0017` guard pattern).

- [ ] **Step 1: Failing tests.**
  - Profile save creates the supplier and the member row.
  - A second supplier user cannot read or update the first's supplier or areas.
  - A direct `update suppliers set status='approved'` by the member is refused.
  - `submit_supplier` without areas → `INCOMPLETE` with `areas`; without version → `AGREEMENT_REQUIRED`.
  - Approve, return (note required), suspend and reinstate transitions, each with its notification rows (in_app + email).
  - After approval, saving the profile with a new `cr_number` leaves it unchanged while `about` changes.
  - A non-admin calling `admin_review_supplier` is denied.
  - Anon reads nothing.
- [ ] **Step 2:** `npm run test:db -- suppliers`. Expected: FAIL.
- [ ] **Step 3: Implement 0038** to the Interfaces. Validate in SQL:
  - CR `^\d{10}$`;
  - VAT `^3\d{13}3$` or null;
  - phone the existing Saudi phone check;
  - trade name 2–80;
  - about 20–1000;
  - terms 10–3000 each.
- [ ] **Step 4:** `./scripts/db-reset.sh && npm run test:db`. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(suppliers): supplier store, service areas and review lifecycle`.

### Task 3: Products, variants, stock, rates, offers and the badge (migration 0039)

**Files:**
- Create: `supabase/migrations/0039_supplier_products.sql`
- Test: `tests/db/supplier-products.test.ts`, `tests/db/partner-benefit.test.ts`

**Interfaces:**
- Consumes: `suppliers`, `is_supplier_member`, `supplier_service_areas`, categories (Task 2).
- Produces:
  - **Enums:**
    - `product_status`: draft, pending_review, published, hidden, rejected, suspended.
    - `stock_status`: in_stock, low, out, on_order.
    - `price_type`: fixed, from, negotiable.
    - `offer_kind`: percent, amount, special_price, free_delivery, free_installation, quantity.
  - **`supplier_products`:**
    - id, supplier_id, category_id, name, brand, description, specs jsonb (array of {label,value}, ≤30), video_url;
    - base_price, partner_price, price_type, show_negotiable, prices_include_vat;
    - min_order_qty ≥ 1, warranty, sale_terms, return_policy, offer_valid_until date, installation_available;
    - excluded_city_ids int[] default '{}';
    - status, review_note, badge_blocked bool default false, badge_note;
    - view_count int default 0, featured_until, published_at, timestamps;
    - check `partner_price < base_price` when both are set.
  - **`product_images`:** product_id, path, sort_order, is_cover, with ≤10 per product.
  - **`product_variants`:** product_id, name, sku, base_price, partner_price, sort_order, the same price check, ≤30 per product.
  - **`product_inventory`:** id, product_id, variant_id null, quantity int null ≥ 0, stock_status. Unique (product_id, coalesce(variant_id, zero uuid)). A trigger forces `out` when quantity = 0.
  - **`supplier_shipping_rates`:** product_id, city_id, fee, lead_days_min, lead_days_max.
  - **`supplier_installation_rates`:** product_id, city_id, available, fee.
  - **`partner_offers`:** id, product_id, kind, value bigint null, min_qty int null, starts_at default now(), ends_at null, active default true, admin_flag bool default false, admin_note. Validated by a trigger per spec call 1:
    - percent 1–90;
    - amount < subscriber price;
    - special_price < base_price;
    - quantity needs min_qty ≥ 2 and a percent/amount value;
    - ends_at required for percent/amount/special_price and ≤ offer_valid_until;
    - no overlapping live price offer; at most one live free_delivery and one live free_installation.
  - **`product_price_history`:** product_id, variant_id, field, old_value, new_value, changed_by, changed_at. Written by a trigger on price columns and offers.
  - **Functions:**
    - `product_missing(p_product uuid) → text[]`. Codes: `name`, `category`, `description`, `photos`, `price` (per the price_type rule on each variant's effective price), `stock`, `cities` (served set minus exclusions is empty), `terms`, `warranty`, `supplier_not_approved`.
    - `publish_product(p_product uuid) → text /* 'published' | 'pending_review' */`:
      - errors `INCOMPLETE` (detail = codes) and `SUPPLIER_NOT_APPROVED`;
      - follows `flag('supplier_product_prereview')`;
      - notifies admins `product_submitted` when it goes to review.
    - `set_product_visibility(p_product uuid, p_hidden boolean) → void`: published ↔ hidden only.
    - `delete_product(p_product uuid) → text[] /* storage paths to remove */`: allowed when there is no dependent row (none exist in phase 1).
    - `admin_review_product(p_product uuid, p_decision text /* approve|reject|suspend|reinstate */, p_note text) → void`, with notifications.
    - `admin_set_badge_block(p_product uuid, p_blocked boolean, p_note text) → void`.
    - `admin_flag_offer(p_offer uuid, p_flag boolean, p_note text) → void`.
    - `product_partner_benefit(p_product uuid) → jsonb {badge boolean, saving_amount bigint|null, saving_pct int|null, up_to boolean, labels text[]}` per spec call 1 and the badge section. Owner-safe; used by phase 2.
  - **RLS:**
    - Members manage their products and child rows.
    - A guard trigger lets status, review_note, badge_* and admin_flag change only via RPCs.
    - Admins read all.
  - **Storage:** bucket `supplier-media` (public, 5 MB, webp/jpeg/png/avif) with `can_write_supplier_object(name)`. The first folder must be the caller's supplier id, and the second a product id of that supplier or `logo`.

- [ ] **Step 1: Failing tests.**
  - **`supplier-products`:**
    - CRUD by the member works.
    - A second supplier cannot read, insert or update any product, child row or storage object of the first.
    - Direct status/badge updates are refused.
    - Publishing:
      - an incomplete product returns `INCOMPLETE` with exact codes;
      - an unapproved supplier gets `SUPPLIER_NOT_APPROVED`;
      - pre-review on → `pending_review`, then admin approve → `published` with a notification;
      - pre-review off → `published` directly.
    - Hide/show works.
    - Delete returns the storage paths.
    - Price history rows are written on a price change.
    - quantity 0 forces `out`.
  - **`partner-benefit`** (one test per Review Focus 3 case plus the positives):
    - partner < base → badge, saving amount and %;
    - partner ≥ base refused at insert;
    - percent offer without base_price → no saving;
    - an expired offer → no badge;
    - overlapping price offers refused;
    - free delivery with all fees 0 → no badge, and with one fee > 0 → badge with label «توصيل مجاني»;
    - variant saving gives `up_to = true`;
    - `badge_blocked` → no badge;
    - a flagged offer is ignored;
    - `offer_valid_until` passed → no badge.
- [ ] **Step 2:** `npm run test:db -- supplier-products partner-benefit`. Expected: FAIL.
- [ ] **Step 3: Implement 0039** to the Interfaces.
- [ ] **Step 4:** `./scripts/db-reset.sh && npm run test:db`. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(suppliers): products, variants, stock, delivery rates, offers and the partner badge`.

### Task 4: Supplier area — shell, onboarding and store settings

**Files:**
- Create:
  - `src/app/supplier/layout.tsx`, `src/app/supplier/loading.tsx`, `src/app/supplier/page.tsx` (home);
  - `src/app/supplier/onboarding/[step]/page.tsx` with steps `profile`, `areas`, `terms`, and `src/app/supplier/onboarding/review/page.tsx`;
  - `src/app/supplier/onboarding/actions.ts`;
  - `src/app/supplier/settings/page.tsx`;
  - `src/components/app/supplier-nav.tsx`;
  - `src/components/supplier/profile-form.tsx`, `areas-form.tsx`, `terms-form.tsx`, `submit-panel.tsx`;
  - `src/lib/supplier/schemas.ts`, `src/lib/supplier/data.server.ts`.
- Modify: `src/lib/notifications/templates.ts` (supplier_* and product_* templates, hrefs `/supplier` or `/supplier/products/<id>`, and admin ones `/admin/suppliers`)
- Test: `tests/unit/supplier-schemas.test.ts`, `tests/unit/supplier-onboarding.test.tsx`, `tests/unit/notification-templates.test.ts` (extend the dynamic list)

**Interfaces:**
- Consumes: Task 2 RPCs.
- Produces:
  - `loadMySupplier(): Promise<MySupplier | null>`;
  - `parseSupplierProfile`, `parseServiceAreas`, `parseSupplierTerms` (Parsed style);
  - server actions `saveProfile`, `saveAreas`, `saveTerms`, `submitStore`.
- **Nav items:** الرئيسية، المنتجات، إضافة منتج، إعدادات المتجر.
- **Home:**
  - state card: draft «أكمل بيانات متجرك», pending «متجرك قيد المراجعة», returned with its note, approved «متجرك معتمد», suspended;
  - checklist: profile, cities, terms, first product, first publish;
  - product counters (total, published, unpublished, under review).
- **Areas form:** one row per city, with
  - city select (no duplicates);
  - «التوصيل متاح» and «رسوم التوصيل للطلب»;
  - «التركيب متاح» and «رسوم التركيب للقطعة»;
  - «مدة التوصيل من/إلى (أيام)».
- **Terms step:** default warranty, sale terms, return policy, and a checkbox «أوافق على شروط الموردين» linking `/suppliers/terms`.
- **Settings:** the same forms. Identity fields are read-only after approval, with «لتعديلها تواصل مع دعم Jolt».
- **VAT:** with no VAT number, the VAT switch is hidden (spec call 9).

- [ ] **Step 1: Failing tests.**
  - Schemas:
    - CR, VAT, phone and about rules and their Arabic messages;
    - areas: duplicate city, `lead_days_max < min`, a negative fee;
    - terms length.
  - Home state card per status, and checklist items.
  - Areas form adds and removes rows.
  - Every new template has its Arabic title and href.
- [ ] **Step 2:** Run the three files. Expected: FAIL.
- [ ] **Step 3: Implement.** Copy the structure of `src/app/provider/onboarding` and `src/lib/provider/schemas.ts`.
- [ ] **Step 4:** Run the tests, the full unit suite, `npx tsc --noEmit` and `npx eslint .`. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(suppliers): supplier area, onboarding and store settings`.

### Task 5: Supplier products UI

**Files:**
- Create:
  - `src/app/supplier/products/page.tsx`, `src/app/supplier/products/new/page.tsx`, `src/app/supplier/products/[id]/page.tsx`, `src/app/supplier/products/actions.ts`;
  - `src/components/supplier/product-form.tsx` (sections البيانات، السعر، المخزون، التوصيل والتركيب، الضمان والشروط);
  - `src/components/supplier/product-photos.tsx`, `product-variants.tsx`, `product-rates.tsx`, `product-offers.tsx`, `product-row.tsx`, `badge-state.tsx`;
  - `src/lib/supplier/products.server.ts`, `src/lib/supplier/product-schemas.ts`.
- Test: `tests/unit/supplier-product-schemas.test.ts`, `tests/unit/supplier-product-form.test.tsx`, `tests/unit/supplier-product-actions.test.ts`

**Interfaces:**
- Consumes: Task 3 tables and RPCs.
- Produces:
  - `listMyProducts(filter)` and `loadMyProduct(id)` (with images, variants, inventory, rates, offers, `missing`, `benefit`);
  - actions `saveProduct`, `uploadProductPhoto`, `removeProductPhoto`, `reorderPhotos`, `saveVariants`, `saveInventory`, `saveRates`, `saveOffer`, `toggleOffer`, `publishProduct`, `setVisibility`, `deleteProduct`.
- **Behaviour:**
  - **List:** search by name; filter by state and category; each row shows cover, name, state badge, subscriber price and the `badge-state` («شارة شريك Jolt فعّالة» or the reason).
  - **Form:** saves drafts at any time. «نشر» shows «أكمل قبل النشر: …», with each code mapped to Arabic.
  - **Prices:** entered in riyals. The VAT switch only shows when the supplier has a VAT number. The «إظهار المنتج بسعر قابل للتفاوض» switch is present.
  - **Photos:** resized client-side to webp like `service-photos.tsx`. The path is `<supplier>/<product>/<uuid>.webp`.
  - **Offers:** form per kind with the spec call 1 rules mirrored client-side. Errors from the trigger are mapped to Arabic.
  - **States:** every action has loading, error and success states.

- [ ] **Step 1: Failing tests.**
  - Schemas:
    - partner ≥ base refused with «سعر المشترك يجب أن يكون أقل من السعر الأساسي»;
    - a fixed price with no price is refused;
    - specs > 30 refused;
    - a non-YouTube/Vimeo video refused;
    - offer rules.
  - The form shows the VAT switch only with a VAT number.
  - Publish with missing codes renders the Arabic list.
  - The photo action refuses a non-image and stores under the caller's supplier folder.
  - The delete action removes the returned storage paths.
- [ ] **Step 2:** Run the three files. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests, the full unit suite, tsc and eslint. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(suppliers): product management with photos, variants, stock, rates and offers`.

### Task 6: Admin — suppliers, product review and categories

**Files:**
- Create:
  - `src/app/admin/suppliers/page.tsx`, `src/app/admin/suppliers/[id]/page.tsx`, `src/app/admin/suppliers/products/page.tsx`, `src/app/admin/suppliers/categories/page.tsx`, `src/app/admin/suppliers/actions.ts`;
  - `src/components/admin/suppliers/*`;
  - `src/lib/admin/suppliers.server.ts`.
- Create: `supabase/migrations/0040_supplier_categories_admin.sql` with `admin_save_category(p_id int, p_name text, p_sort int, p_active boolean) → int`.
- Modify: the admin nav (add «الموردون»).
- Test: `tests/unit/admin-suppliers.test.tsx`, `tests/db/supplier-categories.test.ts`

**Interfaces:**
- Consumes: the Task 2 and 3 admin RPCs.
- Produces:
  - **Supplier list:** pending first; filters by status.
  - **Supplier detail** (read-only, spec call 4) with approve, return and suspend actions.
  - **Product review queue** (pending_review oldest first) with a full preview, approve and reject actions, plus suspend and block-badge on any product.
  - **Categories page:** add, rename, reorder, hide.

- [ ] **Step 1: Failing tests.**
  - The queue renders a pending supplier with its actions; return requires a note.
  - The product preview shows prices, the benefit and the offers.
  - Category save: a non-admin is denied; a duplicate name gives `NAME_TAKEN`.
- [ ] **Step 2:** Run the files. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests, then the full unit and DB suites. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(admin): supplier approval, product review and categories`.

### Task 7: End to end, live, review, ship

- [ ] **Step 1: E2E.**
  - Add `tests/e2e/supplier.spec.ts`: sign up as supplier → profile → areas → terms → submit; admin approves; supplier adds a product with a photo → publish → admin approves → the product list shows «منشور».
  - Run `pkill -f next-server; NODE_USE_ENV_PROXY=1 npm run build && npm run test:e2e`. Expected: all pass.
- [ ] **Step 2: Live.**
  - Apply 0036–0040 in order with `apply_migration`. Apply 0036 alone first.
  - Verify the flags, the 10 categories, and that bookings and services are untouched: demo chalet `services_open_at` is still true and `public_calendar` works.
  - Run `get_advisors` (security): only the new authenticated RPC grants are new.
- [ ] **Step 3: Live walkthrough and cleanup.** Run the e2e flow's key RPCs live inside a rolled-back transaction. Verify 0 leftover rows and no storage objects.
- [ ] **Step 4: Final review** by a fresh reviewer on the most capable model. Fix Critical and Important findings RED→GREEN.
- [ ] **Step 5: Merge and push.** Fast-forward to `main`, push `origin` and `live`, and confirm the Vercel deployment is READY.
