# Jolt Partner Pricing (أسعار شركاء Jolt) — design

Approved in conversation on 2026-12-14. This document covers the whole programme at the level of decisions, and
**Phase 1 (suppliers and products)** in full. Later phases get their own design section before they are planned.

## Intent

A business-to-business marketplace inside Jolt. Suppliers, factories and companies run their own store: products,
photos, prices, stock, cities, delivery and installation fees, warranty and terms. Chalet owners who subscribe to
Jolt browse those products, then **ask, buy or negotiate** from one place. Jolt provides the platform and the access
to owners. It is not the seller and holds no money.

Why: it makes the owner's Jolt subscription worth more (better prices on what a chalet needs), and it opens future
revenue (commission on completed orders, supplier subscriptions, promoted listings, group buying, Jolt Supply)
without charging anyone today.

## Decisions taken by the owner of Jolt

- **Payment for purchases: directly to the supplier.** The owner transfers to the supplier's bank account and
  uploads the receipt, and the supplier confirms receipt. Jolt never collects, splits or holds money in this
  version. (Phase 3.)
- **Who sees the section:** every owner with a live subscription (trial or paid) on a plan that includes it. The
  platform admin decides which plans include it with the plan feature `partner_pricing`. It is on for both current
  plans by default. (Phase 2.)
- **No commission and no supplier fees** in this version. The data model leaves room for them.
- **Tourism-licence work is postponed;** it is not part of this programme.

## Non-goals and anti-goals

- **Do not touch stays, bookings, the guest services marketplace or their payments.** This is a separate module with
  its own tables, routes and role.
- **No demo screens or dead buttons.** A phase ships only what works end to end against the database. A
  dashboard counter appears when the phase that fills it ships.
- **Anti-goals:**
  - A price shown as final before delivery and installation are counted.
  - A "Jolt Partner Price" badge without a real, checkable benefit.
  - A price that changes after the owner agreed, without the owner agreeing again.
  - An inquiry or a negotiation that takes payment.
  - A supplier seeing another supplier's data, or an owner seeing another owner's conversations or orders.

## Phases

1. **Suppliers and products** (this document):
   - supplier role, signup and admin approval;
   - the supplier's store, cities, delivery and installation rates;
   - products with photos, variants, stock and terms;
   - partner offers and the badge;
   - the admin queues and categories.
2. **Owner catalogue and inquiries:**
   - the «أسعار شركاء Jolt» section for subscribed owners: categories, city first, product cards and a product page;
   - «استفسر عن المنتج»: a conversation with attachments and notifications on both sides;
   - the `partner_pricing` plan feature and its admin toggle;
   - product views;
   - the supplier's «مركز العملاء والطلبات», with the inquiries tab.
3. **Purchase:**
   - «اشترِ المنتج»: checkout with quantity, city, delivery, installation, VAT, total, delivery date, warranty and terms;
   - supplier confirmation when the price or stock is not confirmed;
   - direct bank transfer to the supplier, with a receipt the supplier confirms;
   - the 11 order states and their status history;
   - order tracking for the owner;
   - the orders tab.
4. **Negotiation:**
   - «تفاوض على السعر»: offers and counter-offers, all kept with their times;
   - agreement creates a binding final quote (`supplier_quotes`) with a validity date;
   - «تأكيد الشراء» turns that quote into a phase-3 order;
   - the negotiations tab.
5. **Admin oversight:**
   - monitoring of inquiries, negotiations and orders;
   - complaints and disputes;
   - supplier reviews and performance;
   - misleading-offer flags;
   - the supplier agreement and future-commission settings;
   - city management.

Each phase is merged and deployed on its own.

---

## Phase 1 — suppliers and products

### Roles and access

- **New role:** `supplier` in `app_role`, labelled «مورد».
- **New area:** `/supplier`, which the proxy protects and whose layout runs `requireRole("supplier")`.
  - Admins can open it, as with every other area.
  - `homeForRoles` order: super_admin > provider > supplier > owner.
- **Signup:**
  - `/signup?role=supplier`, which the signup trigger accepts.
  - A marketing page `/suppliers` («انضم كمورد لشركاء Jolt»).
  - The new flag `supplier_signup` gates signup. It is **on** by default, so suppliers can start filling
    the catalogue before owners see it.
- **Rename for clarity:** the admin flag label «تسجيل الموردين», which today controls *service-provider* signup,
  becomes «تسجيل مقدمي الخدمات». «مورد» now means supplier only.
- **Team members:** `supplier_users(supplier_id, user_id, member_role 'owner'|'staff')`.
  - The signing-up user is the supplier's `owner` member.
  - Inviting staff is not built in phase 1, but every access rule checks membership, not a single user id.
- **Admin rights stay separate:**
  - every admin action is an `admin_*` RPC that checks `is_admin()`;
  - a supplier can never call one;
  - an admin acting in `/supplier` acts through admin RPCs.

### Supplier lifecycle

- **States:** `draft` → `pending_review` → `approved` | `returned` (with a note), and `approved` ↔ `suspended`.
  Same semantics as service providers.
- **Onboarding profile.** Required fields:
  - trade name (shown to owners);
  - legal name;
  - commercial registration number (10 digits);
  - contact phone and email;
  - main city;
  - about (20–1000 chars).

  Optional fields: VAT number (15 digits, starting and ending with 3), logo.

  Store defaults: default warranty text, sale terms, return and exchange policy. A product starts from these defaults.
- **Service areas** (`supplier_service_areas`), one row per city served:
  - `delivery_available`, `delivery_fee` (halalas);
  - `installation_available`, `installation_fee` (halalas);
  - `lead_days_min`, `lead_days_max`.
  - The main city counts only if it is listed.
- **Submitting for review requires:** the complete profile, at least one service area, and the sale and return terms.
- **Admin decisions:**
  - Approve, return with a note, suspend or reinstate.
  - Each notifies the supplier (in-app and email). Templates: `supplier_approve`, `supplier_return`,
    `supplier_suspend`, `supplier_reinstate`.
  - A suspended supplier's products disappear from every owner-facing surface. Its data is kept.
- **Products before approval:** a supplier can create and edit drafts, but cannot publish until approved.

### Categories

`supplier_categories(id, name, slug, sort_order, active)`:

- **Admin-managed:** add, rename, reorder, hide.
- **Seeded:**
  - الأثاث والجلسات
  - الأجهزة الكهربائية
  - المكيفات والتبريد
  - الشاشات والإلكترونيات
  - مستلزمات المطابخ
  - المفروشات والضيافة
  - المسابح ومعداتها
  - التجهيزات الخارجية
  - الصيانة وقطع الغيار
  - مستلزمات تشغيل الشاليهات
- **Hiding a category** hides it from new product forms and from owners. Its products stay assigned.

### Products

`supplier_products`, owned by one supplier.

**Content**
- name (3–120);
- category;
- brand (optional);
- description (20–4000);
- technical specs: a list of label/value pairs, up to 30;
- optional video URL (https, YouTube or Vimeo);
- photos: 1–10, cover first, in `product_images`.

**Price**
- `base_price` (optional, halalas): the supplier's normal price.
- `partner_price` (optional): the price for Jolt subscribers.
- `price_type`:
  - `fixed` (ثابت): at least one of the two prices is required.
  - `from` (يبدأ من): at least one price, shown as «يبدأ من».
  - `negotiable` (قابل للتفاوض): prices optional.
- `show_negotiable` (the «إظهار المنتج بسعر قابل للتفاوض» switch): tells owners the price can be negotiated. It can
  be on with any price type; `negotiable` implies it.
- `prices_include_vat` (boolean, default true). VAT is 15% and is shown and charged in phase 3.
- `partner_price < base_price` must hold when both are set. A partner price equal to or above the base price is
  refused («سعر المشترك يجب أن يكون أقل من السعر الأساسي»).

**Stock and limits**
- `stock_status`: in_stock «متوفر», low «كمية محدودة», out «غير متوفر», on_order «حسب الطلب».
- The quantity and stock live in `product_inventory`, one row per product (or per variant when variants exist).
- `min_order_qty` (≥ 1).
- `offer_valid_until` (optional date): the partner price and offers stop applying after it.

**Variants** (`product_variants`, optional, up to 30)
- name, e.g. «رمادي / 3 مقاعد»;
- optional SKU;
- optional own base and partner prices, with the same rule;
- own stock row.

**Delivery and installation**
- The defaults come from the supplier's service areas.
- Per-product, per-city overrides:
  - `supplier_shipping_rates(product_id, city_id, fee, lead_days_min, lead_days_max)`;
  - `supplier_installation_rates(product_id, city_id, available, fee)`.
- The cities a product serves are the supplier's service areas, optionally narrowed by a product-level
  `excluded_city_ids`. (My call: simpler than a full per-product city list, and the common case is "everywhere I
  serve".)
- `installation_available` on the product. Installation fees apply only where it is true.

**After-sale**
- warranty (text, e.g. «سنتان على المحرك», or «بدون ضمان»);
- delivery lead time (from the rates);
- sale terms and return/exchange policy. Prefilled from the store defaults; required.

**States**
- `draft`;
- `pending_review`;
- `published`;
- `hidden` (by the supplier);
- `rejected` (with a note);
- `suspended` (by the admin).

**Publishing**
- Publishing requires every required field, at least one photo, at least one served city, and an approved supplier.
  A database check returns the list of what is missing. The form shows it as «أكمل قبل النشر: …».
- The review policy is the new flag `supplier_product_prereview`, **on** by default:
  - **On:** «نشر» sends the product to `pending_review`, and an admin approves or rejects it with a note.
  - **Off:** the product publishes at once, and the admin can suspend it afterwards.
- After a published product changes, it stays published in both cases. Edits to price, partner price and offers are
  logged in `product_price_history` for misleading-discount checks in phase 5.
- **Delete:** a product with no inquiries or orders is deleted outright, with its storage objects. A product that has
  them can only be hidden. In phase 1 none have them.

### Partner offers and the badge

`partner_offers(product_id, kind, value, min_qty, starts_at, ends_at, active, admin_flag)`.

**Kinds**
- `percent`: 1–90 %.
- `amount`: a fixed reduction (halalas), below the price it applies to.
- `special_price`: below the base price.
- `free_delivery`.
- `free_installation`: only if installation is available.
- `quantity`: «عند شراء N فأكثر» with a percent or amount.

**Validity**
- An offer has a window. `ends_at` is required for `percent`, `amount` and `special_price` («عرض لفترة محدودة»).
- An offer is live when `active` is true, it is inside its window, the product is published and the supplier is
  approved.

**The badge «Jolt Partner Price» shows only when a real benefit exists:**
- `partner_price < base_price` (and `offer_valid_until` not passed); or
- a live offer of a price kind computed against a stated `base_price`; or
- a live free delivery or free installation offer where the normal fee is above zero in at least one served city.

One database function, `product_partner_benefit(product)`, returns the badge flag and the documented saving. Owners
never see a computed saving without a base price to compare against.

**Admin control of the badge**
- The admin can remove the badge from a product (`badge_blocked` with a note), for example for a misleading price.
- The admin can flag an offer, which stops it.

### Supplier dashboard (phase 1)

- **Home:**
  - counters for total, published, unpublished (draft, hidden, rejected) and waiting for review;
  - the store's state (draft, under review, approved, returned with its note, suspended);
  - a checklist that leads the supplier through profile, cities, first product and publish.
- **Views, inquiries, orders and negotiations** join the home page in the phase that creates them. No zero
  placeholders before that.
- **Products list:**
  - search by name;
  - filter by state and category;
  - actions: edit, publish, hide or show, delete;
  - each row shows its badge state («شارة شريك Jolt فعّالة» or why not).
- **Product form:**
  - sections in this order: البيانات، الصور، السعر، المخزون، التوصيل والتركيب، الضمان والشروط، العروض;
  - saves as a draft at any point;
  - loading, error and success states on every action;
  - every input validated with Zod on the server and the same messages on the client.
- **Store settings:** the profile, the service areas, and the default terms.

### Admin (phase 1)

`/admin/suppliers`, with:

- **Supplier queue:** pending first, then all with filters; open a supplier to see the profile and service areas;
  approve, return with a note, suspend, reinstate.
- **Product review queue:** used when pre-review is on. Product preview with photos, prices, offers and terms;
  approve or reject with a note; suspend any product; block the badge.
- **Categories:** add, rename, reorder, hide.
- **The two flags:** `supplier_signup` and `supplier_product_prereview` appear on the existing flags page.

### Storage

- New public bucket `supplier-media`:
  - images: webp, jpeg, png, avif, 5 MB;
  - path `<supplier uuid>/<product uuid>/<file>`, plus `<supplier uuid>/logo/<file>` for the logo.
- **Writes:** only members of that supplier, or an admin, through `can_write_supplier_object(name)`. This is the same
  pattern as `service-images`.
- **Reads:** the bucket is public, as service images are. Paths are unguessable UUIDs, and nothing of a draft
  product is reachable through the app until it is published.

### Security rules (enforced in Postgres, tested)

- **Supplier members:** read and write only rows of their own supplier: supplier, service areas, products, images,
  variants, inventory, rates, offers, price history.
  - Writes go through RLS policies or RPCs that re-check membership.
  - Status columns (supplier status, product published, rejected or suspended, `badge_blocked`, `admin_flag`) can be
    changed only by the proper RPC.
- **Owners (phase 2):** published products of approved suppliers, through RPCs that return only owner-safe columns.
  In phase 1 no owner surface exists.
- **Admins:** everything, through RLS `is_admin()` and admin RPCs.
- **Anonymous users:** nothing.

### Notifications

Every one is in-app and email, using the existing outbox and templates:

- **To the supplier:** `supplier_approve`, `supplier_return`, `supplier_suspend`, `supplier_reinstate`,
  `product_approved`, `product_rejected`, `product_suspended`.
- **To admins:** `supplier_submitted` and `product_submitted`, in-app only.

### Future-proofing (data only, no behaviour)

- `suppliers.commission_pct` (nullable, unused) and `suppliers.agreement_accepted_at` (set when the supplier ticks the
  supplier terms at submit).
- `supplier_products.featured_until` (nullable, unused) for promoted listings later.
- No fee, charge or invoice is created for suppliers.

### What is left to the builder

- Exact component split and visual details. Keep Jolt's look:
  - purple primary, blue interactive, green success;
  - #F7F6F1 background, white cards;
  - RTL, mobile first.
- Indexes and constraint names.
- Wording of helper texts not quoted here. Keep it short Arabic in the existing tone.

### Calls made after the builder check (my calls, marked for review)

1. **Offers and the badge.**
   - **The subscriber price** is `partner_price` when set, else `base_price`. Every price offer (`percent`, `amount`,
     `special_price`, `quantity`) applies to the subscriber price.
   - **No stacking:** a product has at most one live price offer at a time, so overlapping price offers are
     refused. Separately, it can have one free-delivery and one free-installation offer.
   - **`quantity` offers** need no `ends_at`.
   - **`offer_valid_until`** caps everything: an offer's `ends_at` may not be later than it.
   - **The documented saving** is `base_price` minus the best unit subscriber price for one unit, in halalas and %.
     It is null when there is no `base_price`.
     - Quantity offers are reported separately as «وفّر X عند شراء N فأكثر».
     - Free delivery and free installation are reported as labels («توصيل مجاني»), with no amount, because fees vary
       by city.
2. **Variants.**
   - **Prices:** a variant's own prices override the product's; a missing variant price falls back to the product's.
   - **Publishing** checks the `price_type` rule on each variant's effective price.
   - **Stock:** when variants exist, stock is per variant (one inventory row each) and the product row's stock is
     not used.
   - **Offers** apply to all variants.
   - **The badge** is per product: shown when any variant qualifies, with the saving shown as «حتى …».
3. **Fees.**
   - **Units:** `delivery_fee` is per order (one delivery per supplier order). `installation_fee` is per unit.
     The form labels say so: «رسوم التوصيل للطلب», «رسوم التركيب للقطعة».
   - **Product rates cannot enable what the city disables.** Delivery is possible only in served cities with
     `delivery_available`. A product shipping row changes only fee and days.
   - **Installation** is possible where the product has `installation_available` **and** the city allows it. A
     product installation row can turn it off for that city or change the fee; it cannot turn it on where the
     city's service area does not offer installation.
4. **Admins and `/supplier`.**
   - Admins do not edit a supplier's store.
   - `/admin/suppliers/[id]` is a read-only view of the profile, cities and products, with the admin actions only
     (status, product approval or suspension, badge block).
   - An admin opening `/supplier` without a supplier record sees «هذا الحساب ليس حساب مورد», as `/provider` behaves.
5. **Stock quantity.**
   - The quantity is optional.
   - `stock_status` is set by the supplier, except that a quantity of 0 forces `out`, by a trigger.
   - Phase 3 decides whether confirmed orders decrement it; phase 1 never changes it on its own.
6. **One role per account, as today.** A chalet owner who is also a supplier signs up for the store with another
   email. Adding a role to an existing account is a later improvement.
7. **The supplier agreement.**
   - A short page `/suppliers/terms` («شروط الموردين», version `v1`). It states only the rules the owner of Jolt
     gave:
     - the supplier is responsible for the accuracy of specs, prices, stock, delivery and warranty;
     - prices do not change after the customer agrees without new agreement;
     - discounts must be real;
     - Jolt is the platform, not the seller, and holds no payments;
     - no fees or commission in this version, and any future fee needs notice and new acceptance.
   - Ticking it at submit stores `agreement_accepted_at` and `agreement_version`.
   - **Flagged for a legal review** by the owner of Jolt before marketing to suppliers.
8. **Identity fields lock after approval.** Trade name, legal name, CR number and VAT number cannot be changed by
   the supplier once approved. The settings page shows «لتعديلها تواصل مع دعم Jolt». Everything else stays editable.
9. **VAT.**
   - A supplier with no VAT number is not VAT-registered. Its prices carry no VAT and the VAT switch is hidden.
   - With a VAT number, `prices_include_vat` decides whether 15% is inside or added (phase 3).

---

## Phase 2 — owner catalogue and inquiries

Approved in conversation on 2026-12-14 («موافق ابدأ»). Builds on phase 1 and touches nothing in stays, bookings or the
guest services marketplace.

### Access

- **Plan feature** `partner_pricing` in `plans.features`, set to `true` on both current plans by the migration.
- **Who has access:** an owner with a subscription in `trialing` or `active` whose `current_period_end` is in the future,
  on a plan whose `partner_pricing` is true. Admins always have access (for checking). One database function
  `has_partner_pricing()` decides; every owner RPC of this phase calls it.
- **Admin toggle (my call):** a new page `/admin/plans` («الباقات») lists the plans with one switch each for
  «أسعار شركاء Jolt». It changes only `features.partner_pricing`, through `admin_set_plan_partner_pricing(plan_key,
  enabled)`. No other plan field becomes editable.
- **Without access:** the nav item «أسعار شركاء Jolt» still shows. Its page explains the section and links to
  «اشتراكي». No product data is sent.

### What owners see

A product is **visible to owners** when it is `published`, its supplier is `approved`, and its category is active.

- **Catalogue** `/owner/partners`:
  - **City first (my call):** the default city is the city of the owner's current chalet; a select changes it. Only
    products that serve the chosen city (delivery or installation available there) are listed.
  - Category chips, a name/brand search, and a sort: newest (default) or lowest subscriber price.
  - 24 per page with «عرض المزيد».
  - **Card:** cover photo, name, supplier trade name, subscriber price (with «يبدأ من» or «قابل للتفاوض» as the price
    type says), the base price struck through only when the documented saving is real, the badge «سعر شريك Jolt»
    with the saving, the stock label, and the delivery fee for the chosen city («توصيل مجاني» when an offer makes it so).
- **Product page** `/owner/partners/[id]?city=`:
  - photos, name, brand, category, description, specs, video link;
  - prices per variant, stock per variant, minimum order quantity;
  - live offers in words (`offerText`) and the badge;
  - for the chosen city: delivery fee and days, installation availability and fee;
  - warranty, sale terms, return policy;
  - a supplier card: trade name, logo, main city, about;
  - the notice «السعر لا يشمل التوصيل والتركيب، والضريبة حسب حالة المورد» (exact wording left to the builder, but a
    price is never presented as final);
  - **only the «استفسر عن المنتج» action.** «اشترِ» and «تفاوض» arrive with phases 3 and 4.
- **Product views:** one row per owner per product per Riyadh day in `product_views`; the first view of the day adds 1
  to `supplier_products.view_count`. Admin and supplier views are not counted.

### Inquiries («استفسر عن المنتج»)

- **Tables:**
  - `supplier_inquiries(id, product_id, supplier_id, owner_id, city_id, status 'open'|'closed', last_message_at,
    last_sender 'owner'|'supplier', owner_read_at, supplier_read_at, created_at)`, unique `(product_id, owner_id)`:
    **one conversation per owner per product.**
  - `inquiry_messages(id, inquiry_id, sender_kind, sender_id, body, attachments text[], created_at)`.
- **Messages:** body 1–2000 characters after trimming, or empty when at least one attachment is sent; up to 5
  attachments per message.
- **Attachments:** private bucket `inquiry-files`, images (jpeg, png, webp) and PDF, 10 MB each, path
  `<inquiry id>/<uuid>.<ext>`. The server uploads with the service role only after the database confirms the caller
  is a participant, and removes the files if the message is refused. They are read through 10-minute signed URLs,
  issued only for messages the caller can read.
- **Lifecycle:**
  - The owner starts the conversation from the product page; asking again reopens and continues the same one.
  - Either side can close it. A new message reopens it.
  - **Locked (my call):** when the product is no longer visible to owners, or the supplier is suspended, the
    conversation stays readable and sending is refused («لم يعد هذا المنتج متاحاً»).
  - The owner needs access (`has_partner_pricing`) to start or send; reading stays possible after access ends.
  - Rate limit: 30 messages per sender per hour.
- **Privacy (my call):** the supplier sees the owner's full name and the chosen city only. No phone or email of
  either side is exposed by these RPCs.
- **Notifications** (in-app and email):
  - `inquiry_new` to the supplier's members when an owner starts or reopens a conversation;
  - `inquiry_message` to the other side for each later message.
- **Owner pages:** «استفساراتي» `/owner/partners/inquiries` (list with unread marks) and the conversation page.
- **Supplier «مركز العملاء والطلبات»** `/supplier/inbox`:
  - phase 2 has only the «الاستفسارات» tab;
  - filters: all, waiting for my reply, closed;
  - the conversation page with reply and close.
- **Supplier home** gains three counters: views in the last 30 days, open inquiries, and waiting for reply. The
  products list shows each product's views.
- **Admins** can read inquiries through RLS; their monitoring screen is phase 5.

### Security rules (enforced in Postgres, tested)

- Owners read published product data only through the catalogue RPCs, which return owner-safe columns. Table RLS
  for products stays as in phase 1 (members and admins).
- An owner reads only their own inquiries and messages; a supplier member only their supplier's; admins all.
- Writes go only through RPCs. No direct table writes for anyone.
- Anonymous users: nothing.

---

## Phase 3 — purchase

Approved in conversation on 2026-12-15 («موافق ابدأ»), with the owner's additions: the supplier chooses which
payment methods to offer (electronic, cash on delivery, deposit), the owner picks one at checkout, and the owner and
supplier can message each other about the order inside Jolt. Electronic payment means **the supplier's own payment
link** (the owner's answer to the one question asked): Jolt never collects, holds or splits money.

### Payment methods (supplier settings, «طرق الدفع»)

- Four methods, each switched on or off by the supplier; at least one must stay on:
  - `bank_transfer` «تحويل بنكي»: needs approved bank details (IBAN `SA` + 22 digits, beneficiary, bank name).
    The owner uploads a receipt.
  - `payment_link` «دفع إلكتروني»: needs an approved `https` payment link (the supplier's own gateway page). The
    owner pays there, then presses «دفعت» (a receipt or screenshot is optional).
  - `cash_on_delivery` «الدفع عند الاستلام»: nothing is paid before delivery.
  - `deposit` «دفع عربون»: the supplier sets a percentage (10–90). The owner pays the deposit by transfer or link
    (so one of those must be on), the rest on delivery.
- **Bank details and the payment link are reviewed by the admin** before owners see them (a stolen supplier account
  must not be able to redirect money). A change goes back to review; until it is approved the last approved value
  stays in use, and the methods that need it are hidden if there is none.
- Each order keeps a copy of the method, the bank details or link, and the deposit percentage as they were when it
  was placed.

### Checkout («اشترِ المنتج»)

- Button on the product page (next to «استفسر عن المنتج»), for owners with access, when the product is visible, the
  chosen city is served, the price type is not `negotiable`, and the supplier offers at least one usable method.
- The page `/owner/partners/[id]/buy?city=` has: variant (if any), quantity (≥ the product's minimum), city,
  delivery and installation choices (only those the city offers), payment method, delivery address (district and
  street, 5–300 characters), a note, and a live summary.
- **The database computes every amount** (`quote_order`), the page only shows it; `place_order` recomputes and
  refuses if the owner's shown total differs (`PRICE_CHANGED`):
  - unit price: partner price if the partner terms are live, else base; then the live price offer;
  - quantity offer when quantity ≥ its minimum;
  - delivery and installation fees of the city, zero under a live free-delivery or free-installation offer;
  - VAT 15% on (items + fees) when the supplier has a VAT number and the product's prices exclude VAT;
  - total, deposit (rounded to the halala) and the amount due on delivery;
  - expected delivery: today + the city's lead days, shown as a range of dates;
  - warranty, sale terms and return policy copied onto the order.
- **Supplier confirmation first** («بانتظار تأكيد المورد») when any of these holds: price type `from`; stock
  `on_order`, `out`, or a known quantity below the order; partner terms expired; or `cash_on_delivery` is chosen.
  Otherwise the order is confirmed at once.
- Rate limit: 10 orders per owner per hour.

### Order states (the 11 of the brief)

`new` → `awaiting_supplier` → `confirmed` → `awaiting_payment` → `paid` → `preparing` → `shipped` →
`out_for_delivery` → `delivered` → `completed`, and `cancelled` or `returned`.

- `new` and `confirmed` are recorded in the history and pass at once to the next state.
- After confirmation: `bank_transfer` and `payment_link` go to `awaiting_payment`; `deposit` goes to
  `awaiting_payment` for the deposit; `cash_on_delivery` goes straight to `preparing`.
- A separate payment state tells what has been paid: `unpaid`, `proof_sent`, `deposit_paid`, `paid`. An order is
  never shown as paid because it was sent.
- **The supplier confirms with changes:** unit price, delivery fee, installation fee, and delivery dates. A change
  sets «بانتظار موافقتك» and the owner must accept the new total (or cancel) before anything is paid. No price
  changes after the owner's acceptance.
- Payment: the owner sends a receipt (transfer) or «دفعت» (link); the supplier presses «تم استلام المبلغ» (full →
  `paid` → the supplier moves on to `preparing`; deposit → `deposit_paid` and `preparing`). For cash and the rest of
  a deposit, the supplier records «تم استلام المبلغ» on delivery; `completed` needs the payment state `paid`.
- The supplier moves `preparing` → `shipped` → `out_for_delivery` → `delivered` (skipping steps forward is allowed).
  The owner confirms receipt («تم الاستلام») → `completed`; otherwise it completes 7 days after `delivered`, once paid.
- Cancel: the owner before any payment is confirmed; the supplier before shipping, with a reason. After a confirmed
  payment, only the supplier records `cancelled` or `returned` with a note; money is returned between them, outside
  Jolt.
- Timeouts (daily job): `awaiting_payment` with no receipt after 72 hours → `cancelled`; `awaiting_supplier` with no
  answer after 72 hours → `cancelled`; `delivered` and paid after 7 days → `completed`.
- Stock: a known quantity is reduced at confirmation and restored on a cancellation before `shipped`.
- Every change goes into `supplier_order_events` with time, actor and note; both sides are notified
  (`order_new`, `order_update`).

### Messages about an order

- The order page shows the conversation of that owner and product (phase 2's inquiry), created if missing, with
  the same attachments.
- While the owner has an order with the supplier that is not `completed`, `cancelled` or `returned` (or finished
  less than 30 days ago), the conversation stays writable even if the product is hidden or the owner's access lapses.

### Screens

- Owner: «طلباتي» `/owner/partners/orders` (list with state) and `/owner/partners/orders/[id]` (summary, timeline,
  payment instructions and receipt upload, accept changes, cancel, confirm receipt, conversation).
- Supplier: the «طلبات الشراء» tab in «مركز العملاء والطلبات» `/supplier/orders` and `/supplier/orders/[id]` (confirm
  or change, payment received, next state, cancel or return, conversation, search by owner or product).
- Supplier settings: «طرق الدفع» (switches, deposit %, bank details, payment link, with their review state).
- Supplier home: new orders, orders in progress, completed orders, total value of recorded orders (not cancelled).
- Admin: the payment-details review queue in `/admin/suppliers` (approve or return with a note).

### Security rules (enforced in Postgres, tested)

- Orders are read by their owner, the supplier's members and admins; written only through RPCs.
- An owner cannot set prices, totals, states reserved to the supplier, or another owner's order; a supplier cannot
  touch another supplier's orders or set owner actions.
- Amounts are computed in the database; the browser's total is only compared.
- Receipts go to a private bucket `order-receipts` (5 MB; jpg, png, webp, pdf), uploaded through signed links after
  the checks, readable by the order's parties and admins.

### Left to the builder

- Copy of empty states and buttons, the layout of the summary and timeline.

---

## Phase 4 — negotiation («تفاوض على السعر»)

Requested on 2026-12-15 («ابدأ في المرحلتين 4,5»). Builds on phases 2–3; touches nothing in stays, bookings or guest
services. A negotiation never takes payment: money moves only on the phase-3 order it may end in.

### Where it starts

- Button «تفاوض على السعر» on the product page, beside «استفسر» and «اشترِ», for owners with access when the product
  is visible, the chosen city is served and the supplier offers at least one usable payment method. **Any price type
  (my call):** a `negotiable` product can only be bought this way; a fixed or «يبدأ من» product can also be
  negotiated, and the supplier may decline.
- **One open negotiation per owner per product.** Asking again opens the one in progress.

### Offers and counter-offers

- The owner opens with: variant (if any), quantity (≥ the minimum), delivery and installation choices for the city,
  a proposed unit price (halalas > 0) and an optional note (≤ 500).
- Turns alternate. On their turn a side can **accept** the last offer, **decline** (with a reason, ending the
  negotiation) or **counter**. The owner can counter the unit price and quantity; the supplier can counter the unit
  price, quantity, delivery fee, installation fee, delivery days (from–to, 0–120) and the quote's validity (1–30
  days, default 3). A side can withdraw (end) the negotiation at any time while it is open.
- Every offer is kept with its time, side, amounts and note (`negotiation_offers`); nothing is edited or deleted.
- At most 20 offers per negotiation. An offer not answered within 72 hours ends the negotiation as `expired` (daily
  job, as for orders).
- States: `open`, `agreed`, `declined`, `withdrawn`, `expired`, `ordered`, `quote_expired`.
- Each offer posts a line in the owner–supplier conversation of that product (phase 2), so the two can talk around
  the numbers; the negotiation page shows the offers and the conversation together.

### The binding quote (`supplier_quotes`)

- Acceptance creates one quote: product, variant, city, quantity, delivery and installation, agreed unit price and
  fees, VAT (the phase-3 rule, decided at agreement time), total, delivery days, warranty and terms copied from the
  product, and `valid_until` = agreement time + the validity of the accepted offer (3 days when the owner's offer was
  accepted). **The database computes every amount**; the browser only shows it.
- The quote is binding for both: its price cannot change. It shows «عرض سعر نهائي ملزم — صالح حتى …».
- **«تأكيد الشراء»** (owner, before `valid_until`): choose a payment method the supplier offers now, the address and
  a note. It creates a phase-3 order at the quote's amounts (the deposit from the supplier's current percentage,
  shown before confirming and compared like the total). The order is confirmed at once unless known stock is short,
  in which case it waits for the supplier as in phase 3. Delivery dates run from the order day with the quote's
  delivery days. The quote becomes `ordered`; one order per quote.
- A quote not used by `valid_until` becomes `quote_expired`. The owner may start a new negotiation.

### Screens and notifications

- Owner: «مفاوضاتي» `/owner/partners/negotiations` (list with whose turn it is) and
  `/owner/partners/negotiations/[id]` (offers timeline, accept / counter / decline / withdraw, the quote and
  «تأكيد الشراء», the conversation). A link sits beside «طلباتي» on the partners page.
- Supplier: the «التفاوض» tab in «مركز العملاء والطلبات» `/supplier/negotiations` (filters: my turn, waiting for the
  owner, ended) and `/supplier/negotiations/[id]`. The supplier home gains «مفاوضات بانتظار ردّك».
- Notifications (in-app and email): `negotiation_new` to the supplier; `negotiation_update` to the other side on each
  offer, acceptance, decline, withdrawal or expiry.

### Security rules (enforced in Postgres, tested)

- Read by the owner, the supplier's members and admins; written only through RPCs that check the side and the turn.
- An owner cannot set fees, validity or the supplier's answer; a supplier cannot open a negotiation or act on another
  supplier's. Rate limit: 10 new negotiations per owner per hour.

---

## Phase 5 — admin oversight

Requested on 2026-12-15 with phase 4. Admin pages only for admins; owner and supplier actions only through RPCs.

### Monitoring («مراقبة أسعار الشركاء») `/admin/partners`

- Tabs: inquiries, negotiations, orders; each filtered by state, supplier and city, searchable by reference, product
  or name, newest first, opening a read-only page with the full history and conversation.
- Counters at the top: open orders, orders waiting over 48 hours, open negotiations, open complaints, offers reported.

### Complaints and disputes («الشكاوى والنزاعات»)

- The owner or the supplier opens a complaint on an order they are party to, after it was placed: type (not
  delivered, damaged, different from the description, payment problem, other) and a description (10–2000).
  At most one open complaint per order per side.
- States: `open` → `in_review` → `resolved` or `rejected`. The complaint has a thread between the complainant, the
  other party and Jolt's admin; the admin closes it with a decision note shown to both. **Jolt decides nothing about
  money** (it holds none): the decision records what the parties are told to do.
- The order page shows «تقديم شكوى» and the complaint's state; admin queue at `/admin/partners/complaints`.
- Notifications: `complaint_new` to admins and the other party; `complaint_update` to both parties.

### Supplier reviews and performance

- After an order is `completed`, the owner can rate it once: 1–5 stars and an optional comment (≤ 500). The supplier
  may reply once. The admin can hide a review with a note (it stops counting).
- The supplier card and product page show the average and the count once there are at least 3 visible reviews.
- Admin performance page per supplier: orders, completion rate, cancellation rate (by the supplier), median first
  reply time to inquiries, average rating, complaints (open and total), reported offers. The supplier sees their own
  figures on their home page.

### Misleading-offer reports («إبلاغ عن عرض مضلل»)

- On the product page, an owner can report an offer or the badge as misleading with a reason (10–500), once per
  product. Reports queue at `/admin/partners/reports`; the admin acts with the existing offer flag (phase 1, which
  removes the badge and the offer's effect) and/or hides the product, or dismisses the report. The reporter is not
  shown to the supplier.

### Supplier agreement and future-commission settings

- **Agreement:** the admin publishes a numbered version of the supplier agreement (text). Suppliers see the current
  version and accept it; acceptance is recorded with time and user. **My call:** a supplier that has not accepted the
  current version can still be read but cannot publish products or confirm orders until they accept (a banner shows
  why). The first version is published by the admin from the page; until one is published nothing is gated.
- **Commission settings (recorded only):** a page with a switch «تفعيل العمولة» (off) and a percentage (0–30), global
  with optional overrides per category. While off, nothing happens. While on, each new order records
  `commission_pct` and `commission_amount` for Jolt's reports only. **Nothing is charged, collected or deducted** and
  the supplier is not shown an amount owed, per the brief, until Jolt approves a payment model.

### City management («المدن») `/admin/cities`

- List of cities with name (Arabic and English), region and the active switch; add a city; rename. A city in use
  cannot be deleted, only made inactive; an inactive city disappears from new choices (owner catalogue, supplier
  coverage, checkout), while existing records keep it.
