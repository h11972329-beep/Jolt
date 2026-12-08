# Phase 2 — Marketing Site + Editable Images Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the public homepage and marketing pages (`/`, `/pricing`, `/contact`, `/providers`, `/terms`, `/privacy`), with real photos in place. Jolt admins can replace any marketing photo, owners can replace their chalet photos, and the contact form saves to `inquiries`.

**Architecture:** A new `site_media` table maps named slots (e.g. `home.hero`) to a Storage path, and every slot has a bundled default photo under `public/images/home/`. Pages are Server Components. They read plans, categories, flags and media through a cookie-less anon Supabase client, and fall back to the defaults when the database can't be reached. Storage buckets `site-media` (admin writes) and `property-images` (the owner writes under their property's folder) are created in migration 0008. The upload screens come with login (Phase 3 for owners, Phase 10 admin); this phase ships the data layer, the bucket permissions and the fallbacks.

**Tech Stack:** Next.js 16 (App Router, `cacheComponents`), React 19, Tailwind v4, Supabase (Postgres + Storage), zod, sharp, Vitest, Playwright library via Vitest.

**Spec:** `docs/superpowers/specs/2026-12-08-jolt-platform-design.md` (§4 identity, §5أ marketing pages, §9 plans, §10 flags, §14 SEO).

## Global Constraints

- Arabic, `dir="rtl"`, mobile-first, logical CSS properties only (`ms-`/`me-`/`ps-`/`pe-`/`start`/`end`).
- Colors only from the `@theme` tokens in `src/app/globals.css`; font IBM Plex Sans Arabic.
- Money is halalas in data; display with `formatSAR` (Latin digits, "300 ر.س").
- Hero title verbatim: `إدارة شاليهك أصبحت أسهل — زد دخلك واربط مع خدماتنا`; buttons `ابدأ اشتراكك` and `اكتشف كيف تعمل المنصة`.
- `public_marketing` off (default) → the homepage shows "قريباً + سجّل اهتمامك" instead of public signup. The primary CTA reads `سجّل اهتمامك` and links to `/contact`.
- Plans and prices come from the `plans` table. Never hardcode 150/200 in UI copy.
- Photos: Unsplash License, downloaded into the repo; credits in `public/images/home/CREDITS.md`.
- Before writing Next code, read the relevant guide in `node_modules/next/dist/docs/` (AGENTS.md); Next 16 APIs differ from older versions.
- Sitemap lists marketing pages only.
- No fake financial data: the commission example is labelled `مثال توضيحي` and computed by `splitByRatio`.

## Review Focus

1. Supabase unreachable or the env vars missing at build/render → the homepage still renders with default photos, no plans grid crash (pricing shows an empty state). Test in Task 2 (`getSiteMedia` falls back) and Task 4 (plans section empty state).
2. A `site_media` row with a `path` that isn't a safe storage key (`../`, absolute URL, `javascript:`) → ignored, the default is used. Test in Task 2.
3. A contact form with only whitespace, a 5000-char message, or an invalid phone → field errors in Arabic, nothing inserted. Test in Task 5.
4. An owner uploading into another owner's property folder, or anon uploading to `site-media` → denied. Test in Task 1.
5. Narrow phones (360px): the hero title wraps without horizontal scroll, and the header doesn't overflow. Test in Task 7 E2E (`scrollWidth <= innerWidth`).

---

### Task 1: Migration 0008 — `site_media` + Storage buckets

**Files:**
- Create: `supabase/migrations/0008_site_media.sql`
- Modify: `supabase/shim/auth_shim.sql` (minimal `storage` schema stub so policies apply locally: `storage.buckets(id text pk, name text, public bool)`, `storage.objects(id uuid pk default gen_random_uuid(), bucket_id text, name text, owner uuid)`, `storage.foldername(name text) returns text[]` = `string_to_array(name,'/')` minus last element, RLS enabled on objects, grants to anon/authenticated/service_role)
- Test: `tests/db/site_media.test.ts`

**Interfaces:**
- Produces: table `public.site_media(slot text pk check (slot ~ '^[a-z0-9_.-]+$'), path text null, alt text not null default '', updated_by uuid null references users, updated_at timestamptz)`; buckets `site-media` (public) and `property-images` (public); objects in `property-images` must start with `<property_id>/`.

- [ ] **Step 1: Write failing tests**: `anon reads site_media`; `owner cannot update site_media` (rowCount 0); `admin updates site_media path and it is audited` (an `audit_logs` row with entity `site_media`); `seeded slots exist` = the 12 slots listed in Task 2; `anon cannot insert into storage.objects in site-media`; `admin can insert into site-media`; `owner can insert property-images/<own property id>/a.webp`; `owner cannot insert property-images/<other owner's property id>/a.webp` (expectDenied).
- [ ] **Step 2: Run** `./scripts/db-reset.sh && npx vitest run -c vitest.db.config.ts tests/db/site_media.test.ts` → FAIL (relation does not exist).
- [ ] **Step 3: Write the migration.**
  - Seed the 12 slots with `path = null` and Arabic alt text.
  - Add the `touch_updated_at` and `audit_row` triggers.
  - RLS: read `to anon, authenticated using (true)`; write `is_admin()`.
  - Wrap the storage part in `do $$ begin if to_regclass('storage.objects') is not null then … end if; end $$`. It inserts the buckets `on conflict do nothing` and creates the policies:
    - Public select for both buckets.
    - `site-media` insert/update/delete: `is_admin()`.
    - `property-images` insert/update/delete: `public.owns_property(((storage.foldername(name))[1])::uuid) or is_admin()`.
  - Guard the uuid cast with a regex check on the folder before casting.
- [ ] **Step 4: Run** `./scripts/db-reset.sh && npm run test:db` → all pass (previous 88 + new).
- [ ] **Step 5: Apply to Supabase** with `apply_migration` (name `0008_site_media`), then `get_advisors security` and confirm no new ERROR or WARN beyond the existing intentional ones.
- [ ] **Step 6: Commit** `feat(db): site_media slots and storage buckets for editable images`.

### Task 2: Default photos + media resolver

**Files:**
- Create: `scripts/fetch-images.mjs`, `public/images/home/*.webp`, `public/images/home/CREDITS.md`, `src/lib/site-media.ts`, `src/lib/supabase/public.ts`
- Modify: `next.config.ts` (`images.remotePatterns` for `https://kdlxbexffjrafsklxoja.supabase.co/storage/v1/object/public/**`, derived from `NEXT_PUBLIC_SUPABASE_URL` at config time)
- Test: `tests/unit/site-media.test.ts`

**Interfaces:**
- Produces:
  - `type SlotKey = "home.hero" | "home.gallery.1" | "home.gallery.2" | "home.gallery.3" | "home.income" | "home.steps" | "home.cta" | "category.entertainment" | "category.events" | "category.beverage_carts" | "category.sweets_machines" | "providers.hero"`
  - `SITE_MEDIA_DEFAULTS: Record<SlotKey, { src: string; alt: string }>`
  - `resolveMedia(rows: { slot: string; path: string | null; alt: string }[], storageBase: string): Record<SlotKey, { src: string; alt: string }>`
  - `getSiteMedia(): Promise<Record<SlotKey, {src,alt}>>` (server-only; catches every error → defaults)
  - `createPublicSupabase()` in `public.ts`: a cookie-less anon client, `persistSession:false`

Photo ids → file (download `?w=1920&q=80&fm=jpg`, convert with sharp to webp at widths 1600 and 800 → `<name>.webp`, `<name>-sm.webp`):

| Slot / file | Unsplash id |
|---|---|
| home.hero → `hero` | 1613490493576-7fde63acd811 |
| home.gallery.1 → `villa-pool` | 1600596542815-ffad4c1539a9 |
| home.gallery.2 → `pool-evening` | 1571896349842-33c89424de2d |
| home.gallery.3 → `deck` | 1582719508461-905c673771fd |
| home.income → `house-pool` | 1564013799919-ab600027ffc6 |
| home.steps → `resort-pool` | 1566073771259-6a8506099945 |
| home.cta / providers.hero → `pool` | 1520250497591-112f2f40a3f4 |
| category.entertainment → `balloons` | 1530103862676-de8c9debad1d |
| category.events → `event-table` | 1464366400600-7168b8af9bc3 |
| category.beverage_carts → `coffee` | 1511920170033-f8396924c348 |
| category.sweets_machines → `ice-cream` | 1497034825429-c343d7c6a68f |

- [ ] **Step 1: Write failing tests**:
  - `defaults cover all 12 slots with /images/home/ src and Arabic alt`
  - `row with path overrides src as <storageBase>/site-media/<path>`
  - `null path keeps default`
  - `unknown slot ignored`
  - `unsafe paths ignored`: `"../x.webp"`, `"/etc/passwd"`, `"https://evil.test/a.jpg"`, `"javascript:alert(1)"`, `""`. Safe pattern: `/^[a-z0-9][a-z0-9/_.-]*\.(webp|jpe?g|png|avif)$/i` and no `..`.
  - `empty alt keeps default alt`
- [ ] **Step 2: Run** `npx vitest run tests/unit/site-media.test.ts` → FAIL.
- [ ] **Step 3: Implement** `resolveMedia` plus the defaults; `getSiteMedia` selects `slot,path,alt` from `site_media` via `createPublicSupabase()` and returns defaults on any error or missing env.
- [ ] **Step 4: Run** `node scripts/fetch-images.mjs`; verify that 11 × 2 webp files exist and each large file is under 350 KB (`ls -l public/images/home`). Write `CREDITS.md` with each photo URL `https://unsplash.com/photos/<id>` and "Unsplash License".
- [ ] **Step 5: Run** `npm test` → PASS.
- [ ] **Step 6: Commit** `feat: bundled default photos and site media resolver`.

### Task 3: Site shell — header, footer, marketing layout

**Files:**
- Create: `src/app/(marketing)/layout.tsx`, `src/components/marketing/site-header.tsx`, `src/components/marketing/site-footer.tsx`, `src/lib/flags.ts`
- Move: `src/app/page.tsx` → `src/app/(marketing)/page.tsx` (rebuilt in Task 4)
- Test: `tests/unit/flags.test.ts`

**Interfaces:**
- Produces:
  - `getFlags(): Promise<Record<FlagKey, boolean>>`, with `FlagKey` = the 6 keys in 0006. On any error it returns the migration defaults (`public_marketing:false, owner_signup:true, stay_bookings:false, online_payments:false, services_marketplace:false, provider_signup:true`).
  - `primaryCta(flags): { label: string; href: string }` → `{label:"ابدأ اشتراكك", href:"/signup"}` when `public_marketing`, else `{label:"سجّل اهتمامك", href:"/contact"}`.
- [ ] **Step 1: Failing tests** for `primaryCta` (both flag states) and `flagsFromRows` (pure: unknown keys ignored; missing keys take the defaults).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** the flags helpers.
- [ ] **Step 4: Build the shell.**
  - Header: sticky, white/blur, `Logo` full, nav links (`المميزات #features`, `طريقة العمل #how`, `الأسعار /pricing`, `مقدمو الخدمات /providers`, `تواصل معنا /contact`). On mobile the nav collapses into the existing `Sheet`. CTA from `primaryCta`.
  - Footer: navy background, white logo, the links, the legal links, `© {year} Jolt`.
- [ ] **Step 5: Run** `npm test && npm run build` → PASS. **Step 6: Commit** `feat: marketing shell with flag-aware CTA`.

### Task 4: Homepage sections

**Files:**
- Create: `src/components/marketing/{hero,income-example,features,how-it-works,plans-grid,service-categories,faq,gallery}.tsx`; `src/lib/marketing-data.ts`
- Modify: `src/app/(marketing)/page.tsx`
- Test: `tests/unit/marketing-data.test.ts`, `tests/unit/plans-grid.test.tsx`

**Interfaces:**
- Consumes: `getSiteMedia`, `getFlags`, `primaryCta`, `formatSAR`, `splitByRatio`.
- Produces:
  - `getPlans(): Promise<Plan[]>`, `Plan = {key,name,description,price_monthly,features}`, active plans sorted by `sort_order`; `[]` on error.
  - `getCategories(): Promise<{key,name_ar,icon}[]>`; on error it falls back to the four seeded categories.
  - `incomeExample(totalHalalas = 30000, bps = [7333, 2667, 0])` → `{provider, owner, platform}` via `splitByRatio`.

- [ ] **Step 1: Failing tests:**
  - `incomeExample()` equals `{provider:22000, owner:8000, platform:0}`.
  - `<PlansGrid plans={[]}/>` renders the EmptyState text `الخطط قيد التحديث`.
  - `<PlansGrid plans={[basic,premium]}/>` shows `150 ر.س` and `200 ر.س`, and the premium card has a gold `الأكثر طلباً` badge.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** the data helpers and PlansGrid.
- [ ] **Step 4: Build the sections in page order.** Everything uses `next/image` with `sizes`; the hero image gets `priority`.
  - Hero: full-bleed `home.hero` photo with a navy gradient overlay; the exact title, the description line `صفحة حجز خاصة لشاليهك، تقويم ذكي، وخدمات إضافية تزيد دخلك مع كل حجز`, the primary CTA, and a secondary `اكتشف كيف تعمل المنصة` → `#how`. When the flag is off, a `قريباً` gold badge.
  - Income example: `home.income` photo; the computed split rendered with `formatSAR`, labelled `مثال توضيحي — النسب يحددها Jolt`.
  - Features: 6 cards, Lucide icons. Content: booking page + WhatsApp link, in-chalet QR, smart calendar with no double booking, add-on services, financial reports, Arabic phone-first.
  - How it works: 3 numbered steps with `HexCheck` (اشترك وأكمل ملفك / شارك رابطك وQR / استقبل الحجوزات والطلبات) and the `home.steps` photo.
  - Plans: PlansGrid. Gallery: 3 gallery slots.
  - Categories: 4 cards with category photos.
  - FAQ: 6 `<details>` items (what Jolt is, do guests need an account, how payment works now (bank transfer), how commission works, can I cancel, licensing).
  - Final CTA band: `home.cta`.
- [ ] **Step 5: Run** `npm test && npm run build` → PASS; open `/` in Playwright at 390×844 and 1440×900, screenshot, and check visually.
- [ ] **Step 6: Commit** `feat: homepage sections with editable photos`.

### Task 5: Contact form → `inquiries`

**Files:**
- Create: `src/lib/inquiry.ts` (schema), `src/app/(marketing)/contact/actions.ts` (`"use server"`), `src/components/marketing/contact-form.tsx` (client, `useActionState`), `src/app/(marketing)/contact/page.tsx`
- Test: `tests/unit/inquiry.test.ts`

**Interfaces:**
- Produces:
  - `inquirySchema` (zod):
    - `name`: trimmed, 1–120 chars.
    - `phone`: optional, Saudi `^(05\d{8}|\+9665\d{8})$` after stripping spaces.
    - `email`: optional email.
    - `message`: trimmed, 1–4000 chars.
    - Refine: phone or email is required.
  - `submitInquiry(prev: InquiryState, form: FormData): Promise<InquiryState>`, `InquiryState = { ok: boolean; errors?: Partial<Record<"name"|"phone"|"email"|"message"|"form", string>> }`. A honeypot field `website`, if filled, returns `{ok:true}` without inserting.
- [ ] **Step 1: Failing tests:**
  - whitespace name → `errors.name = "الاسم مطلوب"`
  - 4001-char message → `errors.message = "الرسالة طويلة جداً"`
  - phone `12345` → `errors.phone = "رقم الجوال غير صحيح"`
  - neither phone nor email → `errors.form = "أدخل رقم الجوال أو البريد الإلكتروني"`
  - valid input parses, with the phone normalized to `05xxxxxxxx`
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** the schema.
- [ ] **Step 4: Implement the server action and form.**
  - The action inserts only `{name, phone, email, message}` with the anon client, since the RLS insert policy allows anon.
  - On a DB error it returns `errors.form = "تعذر الإرسال، حاول مرة أخرى"`.
  - On success the form shows a success toast `تم استلام رسالتك، سنتواصل معك قريباً` and resets.
  - The homepage contact section reuses `ContactForm`.
- [ ] **Step 5: Run** `npm test && npm run build`. Then do one manual submit against Supabase and delete that row via `execute_sql`, so no test data stays in production. **Step 6: Commit** `feat: contact form saves inquiries`.

### Task 6: Secondary pages + SEO

**Files:**
- Create under `src/app/(marketing)/`: `pricing/page.tsx`, `providers/page.tsx`, `terms/page.tsx`, `privacy/page.tsx`; `src/app/sitemap.ts`, `src/app/robots.ts`, `src/app/opengraph-image.tsx` (or static `opengraph-image.jpg` from the hero, 1200×630 via sharp)
- Test: `tests/unit/sitemap.test.ts`

- [ ] **Step 1: Failing test:** `sitemap()` returns exactly `/`, `/pricing`, `/contact`, `/providers`, `/terms`, `/privacy` on `APP_URL`, with no `/design`, `/owner`, `/admin` or `/p/` paths. `robots()` disallows `/design`, `/owner`, `/provider`, `/admin`, `/api`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** both.
- [ ] **Step 4: Build the pages.**
  - Pricing: PlansGrid + VAT note `الأسعار لا تشمل ضريبة القيمة المضافة`.
  - Providers: `providers.hero` photo, benefits, the 4 categories, CTA `سجّل كمقدم خدمة` → `/signup?role=provider`, shown only when `provider_signup` is on; otherwise it reads `قريباً`.
  - Terms and Privacy: initial Arabic text with sections, marked `نص أولي — يُراجع قانونياً`.
  - Each page exports `metadata` with an Arabic title/description.
  - Root metadata adds `openGraph` (locale `ar_SA`) and `metadataBase` from `APP_URL`.
- [ ] **Step 5: Run** `npm test && npm run build` → PASS. **Step 6: Commit** `feat: pricing, providers, legal pages, sitemap and OG`.

### Task 7: E2E + final review

**Files:**
- Create: `tests/e2e/home.e2e.ts`

- [ ] **Step 1: Write the E2E tests**:
  - `/` renders the h1 with the exact title, the hero `img` has loaded (`naturalWidth > 0`), and the CTA text is `سجّل اهتمامك` (flag off in production).
  - The plans section shows two cards.
  - At 360px, `document.documentElement.scrollWidth <= innerWidth`.
  - `/contact` with an empty submit shows `الاسم مطلوب` and makes no network insert.
  - `/sitemap.xml` returns 200 and contains `/pricing`.
- [ ] **Step 2: Run** `npm run build && npm run test:e2e` → PASS.
- [ ] **Step 3: Full verification:** run `npm test && npm run test:db && npm run build`, and `npx tsc --noEmit`.
- [ ] **Step 4: Run the final review.** An opus reviewer reads the whole branch diff against this plan; fix the findings with RED→GREEN.
- [ ] **Step 5: Push** with `git push -u origin phase2-marketing`.

## Out of scope (later phases)
- The admin screen to upload/replace `site_media` photos → Phase 10 (data and permissions are ready now).
- The owner photo uploader (drag and reorder) → Phase 5 (the `property-images` bucket and policies are ready now).
- Signup pages behind the CTA → Phase 3.
