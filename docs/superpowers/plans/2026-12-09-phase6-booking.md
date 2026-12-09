# Phase 6 — Public Booking Page, OTP, Overlap Protection and Tracking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A guest opens `/c/<slug>` from WhatsApp, sees the chalet (gallery, description, amenities, map link, prices, a calendar of available days only), picks dates or a period, gets a server-computed price, verifies their phone by OTP, and sends a **booking request** (no online payment yet). The request holds the dates (DB overlap constraint), reaches the owner, who accepts or rejects it from `/owner/bookings`, and the guest follows it at `/t/<token>`. When bookings are not open, the same page runs as a **preview** with the banner «معاينة — الحجز غير مفعّل», and the owner can enter bookings by hand.

**Architecture:** Guests have no account, and this phase does not depend on the service-role key. Every guest action goes through a small set of `SECURITY DEFINER` RPCs that check everything themselves: `public_calendar`, `quote_stay`, `request_otp`, `create_booking_request`, `booking_by_token`. They are granted to `anon` and are safe to call directly over REST. OTP codes are made and hashed inside Postgres. The plain code goes only into the `notifications` outbox, which only admins and the service role can read. Phase 11 sends it; until then an admin sees pending messages (the code only when `APP_ENV=development`). Prices are always recomputed in SQL from `price_calendar` (Phase 5). The client sends dates, never amounts. Owner actions go through the owner's RLS session. Decisions use one `SECURITY DEFINER` RPC that checks `owns_property`, because they must also write guest notifications. Stale requests expire through `expire_stale_bookings()`, which is called before every new request and every 5 minutes by `pg_cron` where it is installed (live).

**Tech Stack:** Next.js 16 App Router (cacheComponents, Server Actions, `useActionState`), Supabase Postgres (RLS, pgcrypto, btree_gist, pg_cron live only), Zod 4, Vitest + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-jolt-platform-design.md`. Relevant sections:
- §2 (customer identity = phone + OTP)
- §5د (`/c/[slug]`, `/c/[slug]/services`, `/t/[token]`)
- §5ج (`/owner/bookings`, `/owner/bookings/[id]`)
- §6 الحجوزات, plus the RLS summary row for العامة / العميل
- §7.2 (the operational note: while online payments are off, the flow is a booking request the owner confirms)
- §10 (`stay_bookings`, per-property `bookings_enabled`, the preview mode)
- §11 (without provider keys, messages are recorded, and in development the OTP is visible)
- §14 (server-side prices, rate limits, noindex for unapproved pages, OG tags)
- §16 step 6
- §18 (24-hour owner response window)

## Global Constraints

- **Layout and language:** Arabic-first, RTL, mobile-first. No horizontal scroll at 360px on any new page. Dates are Gregorian with Latin digits (`ar-SA-u-nu-latn-ca-gregory`). The timezone is Asia/Riyadh. The week starts on Sunday.
- **Money:** integer halalas. Totals are computed only in SQL. No amount from the client is ever trusted.
- **Phones:** guest phones are normalized to `05XXXXXXXX` by `normalizeSaudiMobile`. The DB re-checks `^05[0-9]{8}$`.
- **Bookability:** a stay is bookable from the public page only when the flag `stay_bookings` is on AND `properties.status = 'active'` AND `properties.bookings_enabled`. Otherwise the page is a preview and submitting is refused in SQL with `BOOKINGS_CLOSED`.
- **Payments:** no online payment and no bank transfer in this phase (Phase 9). Requests are `pending_approval` with `payment_status = 'unpaid'`.
- **Data hygiene:** no fake or sample data in the live project. Live walkthrough data is deleted afterwards, and any flag turned on for it is turned off again.
- **Shim:** never deploy `supabase/shim/auth_shim.sql` to live.
- **Commits:** trailers as in earlier phases. No model ids in code or commits.

## Review Focus

1. **Two guests request overlapping dates at the same moment:** exactly one request is stored. The other gets «هذه التواريخ حُجزت للتو، اختر تواريخ أخرى» (`DATES_TAKEN`, mapped from the exclusion violation). Tested in Task 1.
2. **OTP abuse:**
   - A code works once, expires after 10 minutes, and locks after 5 wrong tries.
   - More than 3 codes per phone in 15 minutes is refused (`OTP_RATE_LIMIT`).
   - A phone with 3 open requests cannot open a 4th (`TOO_MANY_REQUESTS`).
   - Tested in Task 1.
3. **Price or rule tampering by calling the RPC directly:** the price comes from SQL. A stay that crosses a closed or booked night, is shorter than the minimum nights, starts in the past (Riyadh), or is longer than 30 nights is refused with a specific code. Tested in Task 1.
4. **Booking while closed:** with the flag off, the property not enabled, or the property in draft, `create_booking_request` raises `BOOKINGS_CLOSED` even when called directly, and the page shows the preview banner. Tested in Tasks 1 and 3.
5. **Privacy of the public surface:**
   - Anon cannot read `bookings`, `booking_guests`, `otp_verifications` or `notifications`.
   - `public_calendar` reveals only `available`, never closed vs booked.
   - `booking_by_token` returns one booking for the exact token, and nothing for a wrong one.
   - An owner cannot decide another owner's booking.
   - Tested in Task 1.

---

### Task 1: Migration 0015 — booking RPCs, OTP, expiry, owner decisions

**Files:**
- Create: `supabase/migrations/0015_bookings.sql`
- Test: `tests/db/bookings.test.ts` (uses `as`, `asService`, `createUser`, `expectError`, `completeProperty`, `insertBooking`)

**Interfaces — Produces:**

All functions pin `search_path = public, extensions`. Grants as listed; execute is revoked from `public` first.

- **`guard_booking_owner_fields()` (replaced):**
  - It also treats `current_user not in ('anon','authenticated')` as trusted, so DEFINER RPCs can insert `source='web'` rows.
  - For untrusted UPDATEs it allows only these status moves:
    - `pending_approval → confirmed | rejected`
    - `confirmed → cancelled`
  - Anything else raises `BAD_TRANSITION` (23514).
- **`expire_stale_bookings() returns int`** (DEFINER; execute for service_role only). In one statement each:
  - `pending_payment` with `hold_expires_at < now()` becomes `expired`.
  - `pending_approval` with `hold_expires_at < now()` becomes `expired`, with an sms notification `booking_expired`.
  - `confirmed` with `upper(stay) < now()` becomes `completed`.
  - It returns the number of rows changed.
  - If `pg_available_extensions` has `pg_cron`: `create extension if not exists pg_cron` and `cron.schedule('jolt-expire-bookings', '*/5 * * * *', 'select public.expire_stale_bookings()')`. This is guarded, so the local test DB skips it.
- **`public_calendar(p_property uuid, p_from date, p_to date) returns table(day date, price bigint, available boolean, min_nights int)`** (DEFINER; anon + authenticated):
  - It returns rows only if the property is `active` or `owns_property(p_property)`. Otherwise it returns zero rows.
  - `available = not closed and not booked and day >= today in Riyadh`.
  - It builds on `price_calendar`. Range limit: 400 days (inherited).
- **`quote_stay(p_property uuid, p_check_in date, p_check_out date, p_period uuid) returns table(nights int, subtotal bigint, stay tstzrange)`** (DEFINER; anon + authenticated; same visibility rule as above; an invisible property raises `NOT_FOUND`):
  - **Night unit:**
    - `nights = p_check_out - p_check_in`. Raises `DATES_INVALID` if nights < 1 or `p_check_in` is before today in Riyadh.
    - Raises `TOO_LONG` above 30 nights.
    - Every night `p_check_in .. p_check_out-1` must have `available`, else `UNAVAILABLE`. Every night must have a price, else `NO_PRICE`.
    - Raises `MIN_NIGHTS` if nights < the max `min_nights` over those nights.
    - `subtotal` = the sum of the prices.
    - `stay = [(p_check_in + check_in_time) at Riyadh, (p_check_out + check_out_time) at Riyadh)`. The defaults are 16:00 and 12:00.
  - **Period unit:**
    - `p_check_out` is ignored. `p_period` must belong to the property, else `PERIOD_INVALID`.
    - The day must be available, `nights = 0`, `subtotal = period.price`.
    - `stay = [(day + start_time), (day + end_time, plus 1 day if end_time <= start_time))` in Riyadh.
    - A stay that overlaps a live booking raises `UNAVAILABLE`.
- **`request_otp(p_phone text) returns void`** (DEFINER; anon + authenticated):
  - The phone must match `^05[0-9]{8}$`, else `PHONE_INVALID`.
  - Raises `OTP_RATE_LIMIT` if there are 3 or more rows for the phone in the last 15 minutes.
  - It makes a 6-digit code from `gen_random_bytes`. It stores `crypt(code, gen_salt('bf'))` with `purpose='booking'` and `expires_at = now() + 10 min`.
  - It inserts `notifications(phone, type='otp', channel='sms', payload={"code": code}, status='queued')`.
  - It never returns the code.
- **`create_booking_request(p_property uuid, p_check_in date, p_check_out date, p_period uuid, p_name text, p_phone text, p_code text, p_guests int, p_notes text) returns table(reference text, tracking_token text)`** (DEFINER; anon + authenticated). Order:
  1. Run `expire_stale_bookings()`.
  2. Gate: `flag('stay_bookings')`, active, `bookings_enabled`. Otherwise raise `BOOKINGS_CLOSED`.
  3. Validate:
     - name: 2–80 characters after trim, else `NAME_INVALID`.
     - guests: 1..`max_guests`, else `GUESTS_INVALID`.
     - notes: ≤ 500 characters, else `NOTES_TOO_LONG`.
     - phone: `PHONE_INVALID`.
  4. Open requests: 3 or more `pending_approval` for the phone raises `TOO_MANY_REQUESTS`.
  5. OTP, through `check_otp(p_phone, p_code) returns text`. It looks at the newest unconsumed row for the phone and returns one of:
     - `'expired'`: none, or past `expires_at`.
     - `'locked'`: `attempts >= 5`.
     - `'invalid'`: a mismatch. It first increments `attempts`.
     - `'ok'`: it sets `consumed_at`.
     A non-`ok` result is **returned** as `error = 'OTP_' || upper(result)` (no raise), so the attempt count is kept.
  6. Price: `quote_stay(...)`.
  7. Insert the booking:
     - `status = 'pending_approval'`, `payment_status = 'unpaid'`, `source = 'web'`
     - `hold_expires_at = now() + interval '24 hours'`
     - `cancellation_policy_snapshot` = the policy's `rules`
     - `subtotal = total` = the quote; `nights`; `period_id`
  8. Insert `booking_guests`.
  9. Notifications: owner `in_app` `booking_request` with `{booking_id, reference}`, and guest `sms` `booking_received` with `{reference, token}`.
  10. An `exclusion_violation` raises `DATES_TAKEN`.
- **`booking_by_token(p_token text) returns jsonb`** (DEFINER; anon + authenticated):
  - Null for an unknown token (the length must be 48 hex characters, else null).
  - Fields: `reference, status, created_at, check_in, check_out` (Riyadh local timestamps as text), `nights, total, guests_count, guest_name`, and `property {name, slug, address, lat, lng, check_in_time, check_out_time}`.
  - `owner_phone` only while the status is `pending_approval|confirmed`.
  - `cancellation_rules`.
- **`owner_decide_booking(p_booking uuid, p_decision text, p_note text) returns void`** (DEFINER; authenticated):
  - The caller must own the booking's property, else `NOT_FOUND`.
  - Allowed decisions:
    - `confirm`: `pending_approval → confirmed`
    - `reject`: `pending_approval → rejected`
    - `cancel`: `confirmed → cancelled`
  - Anything else raises `BAD_TRANSITION`.
  - It sets `owner_note` (≤ 500 characters) and writes the guest sms notification (`booking_confirmed|booking_rejected|booking_cancelled`).
- **`owner_create_booking(p_property uuid, p_check_in date, p_check_out date, p_period uuid, p_name text, p_phone text, p_guests int, p_notes text) returns uuid`** (INVOKER; authenticated):
  - It uses `quote_stay` for price and stay, but ignores closed days. Use an internal `p_ignore_closed boolean default false` argument on a private `quote_stay_internal`; `quote_stay` calls it with false.
  - Insert: `status = 'confirmed'`, `source = 'owner_manual'`, the guest row.
  - `DATES_TAKEN` on overlap. Not gated by flags: preview mode lets owners enter bookings.

**Return shape:** `create_booking_request` returns `table(reference text, tracking_token text, error text)`, with exactly one of `error` or (`reference`, `tracking_token`) set. Only OTP failures use `error`. Every other failure raises.

- [ ] **Step 1: Write the failing tests** in `tests/db/bookings.test.ts`. Setup:
  - The flag is on: `update feature_flags set enabled = true where key = 'stay_bookings'` in `beforeAll`, reset in `afterAll`.
  - An `activeProperty(c, owner)` helper = `completeProperty`, then as a trusted session `update properties set status = 'active', bookings_enabled = true`.
  - Read the code as service: ``readOtp(phone) = select payload->>'code' from notifications where phone = $1 and type = 'otp' order by created_at desc limit 1``.

  Tests (anon = `as(c, null, …)`). Use dates in 2027 so "today" never interferes; for the past-date case use `current_date - 1`.
  1. **`public_calendar` shows availability only.**
     - Active property: a closed day and a booked day both read `available=false`.
     - The columns are exactly `day, price, available, min_nights`.
     - A draft property returns 0 rows for anon and rows for its owner.
  2. **`quote_stay` prices and refuses.**
     - Base 85000 plus weekday {4,5} 120000 over Wed–Sat (3 nights) gives `subtotal = 85000+120000+120000`.
     - Each refusal raises its code: `DATES_INVALID` (out ≤ in, and a past date), `TOO_LONG` (31 nights), `UNAVAILABLE` (a closed night inside), `MIN_NIGHTS` (a season with `min_nights` 3 and a 2-night stay).
     - A period property: the period price, and `PERIOD_INVALID` for another property's period.
  3. **`request_otp`.**
     - `PHONE_INVALID` for `"12345"`.
     - The 4th call within 15 minutes raises `OTP_RATE_LIMIT`.
     - Anon `select * from otp_verifications` and `from notifications` are denied or empty.
  4. **`create_booking_request` happy path.**
     - Returns a reference matching `^JLT-` and a 48-hex token.
     - The booking is `pending_approval`, unpaid, with `hold_expires_at` ≈ now+24h, and `total` equals the quote.
     - The guest row is saved and the OTP is consumed.
     - There is one owner `in_app` `booking_request` notification.
  5. **Gates.** `BOOKINGS_CLOSED` when:
     - the flag is off;
     - `bookings_enabled` is false;
     - the status is draft.
  6. **OTP failures.**
     - A wrong code returns `error = 'OTP_INVALID'` and attempts become 1 (verify as service).
     - After 5 wrong codes: `OTP_LOCKED`.
     - Reusing a consumed code: `OTP_EXPIRED`.
     - An expired code (as service, set `expires_at` in the past): `OTP_EXPIRED`.
  7. **Overlap.** A second request for overlapping nights (new phone, valid code) raises `DATES_TAKEN`. A request starting on the first one's checkout day succeeds.
  8. **Open-request limit.** The same phone with 3 open requests: the 4th raises `TOO_MANY_REQUESTS`.
  9. **`booking_by_token`.**
     - Correct token: the reference, `guest_name`, the property name, and `owner_phone` present.
     - After a reject: `owner_phone` is null.
     - A wrong 48-hex token returns null. A short string returns null.
     - Anon `select * from bookings` returns 0 rows.
  10. **`owner_decide_booking`.**
      - The owner confirms, then cancels. A second confirm raises `BAD_TRANSITION`.
      - Another owner raises `NOT_FOUND`.
      - The guest sms notifications are written.
      - The owner updating `status` directly from `rejected` to `confirmed` raises `BAD_TRANSITION`.
  11. **`expire_stale_bookings`.**
      - Set a request's `hold_expires_at` to the past, and a confirmed booking with a stay in the past.
      - Run it as service: it returns 2, with statuses `expired` and `completed`.
      - The freed dates can be requested again.
  12. **`owner_create_booking`.**
      - It creates a confirmed `owner_manual` booking on a closed day, with the price from the calendar, while the flag is off.
      - An overlap raises `DATES_TAKEN`.
      - Another owner gets an RLS error.

- [ ] **Step 2: Run and see them fail.** Run `./scripts/db-reset.sh && npx vitest run --config vitest.db.config.ts tests/db/bookings.test.ts`. Expected: FAIL (`function public.public_calendar does not exist`).
- [ ] **Step 3: Write `0015_bookings.sql`** as specified above. Error codes:
  - `P0001` with the message text as the code.
  - `23514` for business refusals; `23P01` is caught and re-raised as `DATES_TAKEN`.
- [ ] **Step 4: Run.** Run `./scripts/db-reset.sh && npm run test:db`. Expected: PASS, 130 earlier tests plus the new ones.
- [ ] **Step 5: Commit** `feat(db): booking requests, guest OTP, public calendar and owner decisions`.

### Task 2: Booking library — schemas, errors, stay formatting

**Files:**
- Create:
  - `src/lib/booking/schemas.ts`
  - `src/lib/booking/errors.ts`
  - `src/lib/booking/stay.ts`
  - `src/lib/booking/gate.ts`
- Tests:
  - `tests/unit/booking-schemas.test.ts`
  - `tests/unit/booking-errors.test.ts`
  - `tests/unit/booking-stay.test.ts`
  - `tests/unit/booking-gate.test.ts`

**Interfaces — Produces:**
- **`parseSelection(fd: FormData): {ok:true, data:{checkIn:string, checkOut:string|null, periodId:string|null}} | {ok:false, errors}`:**
  - Dates must be `YYYY-MM-DD`.
  - For the night unit, `checkOut` is required and must be after `checkIn` («اختر تاريخ المغادرة بعد الوصول»).
  - For the period unit, `periodId` is a uuid.
  - The unit is read from the hidden field `unit`.
- **`parseGuest(fd, maxGuests: number)`** returns `{name, phone, guests, notes}`:
  - name: 2–80 characters («اكتب اسمك»).
  - phone: through `normalizeSaudiMobile` («رقم جوال سعودي يبدأ بـ 05»).
  - guests: 1..maxGuests («عدد الضيوف بين 1 و N»).
  - notes: ≤ 500 characters.
  - `parseOtp(code)`: 6 digits, Arabic digits accepted.
- **`bookingErrorMessage(code: string): string`.** Arabic copy for every code from Task 1:
  - `DATES_TAKEN`: «هذه التواريخ حُجزت للتو، اختر تواريخ أخرى»
  - `UNAVAILABLE`: «بعض الأيام المختارة غير متاحة»
  - `MIN_NIGHTS`: «أقل مدة للحجز في هذه الأيام أطول مما اخترت»
  - `TOO_LONG`: «أقصى مدة للحجز 30 ليلة»
  - `DATES_INVALID`: «اختر تواريخ صحيحة من اليوم فصاعداً»
  - `NO_PRICE`: «لا يوجد سعر لهذه الأيام، تواصل مع المالك»
  - `PERIOD_INVALID`: «اختر فترة من القائمة»
  - `BOOKINGS_CLOSED`: «الحجز غير مفعّل لهذا الشاليه بعد»
  - `OTP_INVALID`: «الرمز غير صحيح»
  - `OTP_EXPIRED`: «انتهت صلاحية الرمز، اطلب رمزاً جديداً»
  - `OTP_LOCKED`: «تجاوزت عدد المحاولات، اطلب رمزاً جديداً»
  - `OTP_RATE_LIMIT`: «طلبت رموزاً كثيرة، حاول بعد 15 دقيقة»
  - `TOO_MANY_REQUESTS`: «لديك 3 طلبات مفتوحة، انتظر رد المالك»
  - `PHONE_INVALID`, `NAME_INVALID`, `GUESTS_INVALID`, `NOTES_TOO_LONG`: the matching field messages
  - `BAD_TRANSITION`: «تغيّرت حالة الحجز، حدّث الصفحة»
  - `NOT_FOUND`: «الحجز غير موجود»
  - Unknown: «حدث خطأ غير متوقع، حاول مرة أخرى»
  - It extracts the code from a Postgres error message that contains it.
- **`stay.ts`:** `formatStayRange(checkIn: string, checkOut: string): string` (e.g. «الخميس 4 مارس ← السبت 6 مارس 2027»), `nightsLabel(n)` («ليلة واحدة», «ليلتان», «3 ليالٍ», «11 ليلة»), `maskPhone("0501234567") → "050•••4567"`.
- **`gate.ts`:** `bookingMode(flags: Flags, p: {status, bookings_enabled}): "live" | "preview"`, plus `previewReason(...)` → Arabic text for the owner («بانتظار اعتماد الشاليه» | «الحجوزات غير مفعّلة لهذا الشاليه» | «استقبال الحجوزات مغلق مؤقتاً على المنصة»).

- [ ] **Step 1:** write the tests with the exact strings above, including:
  - Arabic digits in the OTP and the phone.
  - A night selection with checkout = checkin, rejected.
  - Each `bookingMode` combination.
  - `nightsLabel(1,2,3,11)`.
  - `bookingErrorMessage('ERROR: DATES_TAKEN (SQLSTATE 23514)')` → the `DATES_TAKEN` copy.
- [ ] **Step 2:** `npx vitest run tests/unit/booking-*` → FAIL (modules missing).
- [ ] **Step 3:** implement.
- [ ] **Step 4:** run → PASS.
- [ ] **Step 5:** commit `feat(booking): selection, guest and OTP schemas, error copy, booking gate`.

### Task 3: Public chalet page `/c/[slug]` (display, calendar, preview, SEO)

**Files:**
- Create:
  - `src/lib/booking/public.server.ts`
  - `src/app/c/[slug]/page.tsx`
  - `src/app/c/[slug]/not-found.tsx`
  - `src/app/c/[slug]/services/page.tsx`
  - `src/components/booking/gallery.tsx`
  - `src/components/booking/public-calendar.tsx`
  - `src/components/booking/preview-banner.tsx`
- Test: `tests/e2e/booking.e2e.ts` (signed-out: an unknown slug gives 404 with «الشاليه غير موجود»), `tests/unit/public-calendar.test.tsx`

**Interfaces:**
- **Consumes:** `public_calendar`; `bookingMode`/`previewReason`; `monthGrid`, `addMonths`, `todayRiyadh`, `formatSAR`; `storagePublicBase`; `getFlags()` from `src/lib/flags.server.ts` (exists).
- **Produces:**
  - **`loadPublicProperty(slug): Promise<PublicProperty | null>`:**
    - Uses `createServerSupabase()` (the cookie session), so RLS shows active properties to everyone and drafts to their owner.
    - Returns: name, type, city, description, address, lat/lng, capacity fields, check-in/out times, `booking_unit`, `booking_mode`, `max_guests`, `min_nights`, images (sorted, with captions), amenities, periods, base and weekend price, the cancellation policy name and rules, `status`, `bookings_enabled`, and `isOwner`.
  - **`loadPublicCalendar(id, ym)` → `{days: {day, price, available, minNights}[]}`** for one month.
  - **The page.**
    - Sections in order:
      1. Gallery (swipeable on mobile, a dialog on tap).
      2. Name, city and type.
      3. Price from («ابتداءً من X ر.س / الليلة»).
      4. Description.
      5. Amenities.
      6. Times («الدخول 4:00 م · الخروج 12:00 م»).
      7. Location: a «فتح في خرائط Google» link to `https://www.google.com/maps?q=lat,lng`, and no map key.
      8. Cancellation policy text.
      9. Calendar.
      10. The booking panel (Task 4).
    - `generateMetadata`:
      - title `${name} | Jolt`, the description trimmed to 160 characters, `openGraph.images` = the cover image.
      - `robots: {index: false}` unless active.
    - It returns `notFound()` when the property is invisible.
    - A preview shows `<PreviewBanner reason>`: «معاينة — الحجز غير مفعّل», plus the reason line when `isOwner`.
  - **`/c/[slug]/services`:** the services page for the printed QR. It renders the chalet name and «طلب الخدمات الإضافية متاح قريباً» (Phase 7). `noindex`.
  - **`PublicCalendar`.** A client component:
    - It shows a month with prices on available days. Unavailable days are struck through with `aria-disabled`. There are no closed or booked labels.
    - `?m=` navigation, never before the current month.
    - The tap logic chooses check-in, then check-out. A period property chooses one day.
    - It calls `onSelect({checkIn, checkOut})`.

- [ ] **Step 1:** the unit test for `PublicCalendar`:
  - Past and unavailable days are disabled.
  - Two taps produce `{checkIn, checkOut}`.
  - A tap on a day before check-in restarts the selection.
  - The period mode emits `checkOut: null`.
- [ ] **Step 2:** the e2e test for the 404. Run both and see them fail.
- [ ] **Step 3:** implement the page and components. Leave `robots.ts` unchanged: active pages may be indexed, and the rest carry a per-page `noindex`.
- [ ] **Step 4:** run unit, e2e (`npm run build` first) → PASS.
- [ ] **Step 5:** commit `feat(booking): public chalet page with availability calendar and preview mode`.

### Task 4: Booking panel — quote, OTP, request

**Files:**
- Create:
  - `src/app/c/[slug]/actions.ts`
  - `src/components/booking/booking-panel.tsx`
- Test: `tests/unit/booking-panel.test.tsx`

**Interfaces:**
- **Consumes:** Task 1 RPCs; Task 2 parsers and messages; `PublicCalendar.onSelect`.
- **Produces (server actions, using the cookie-less public client `createPublicSupabase()` so guests and owners alike call as anon):**
  - `quoteAction(propertyId, prev, fd)` → `{ok, nights, subtotal, label}` | `{ok:false, message}`.
  - `sendOtpAction(propertyId, prev, fd)` → `{ok:true, phone: masked, sentAt}` | `{ok:false, errors|message}`. It validates the guest fields first, then `request_otp`.
  - `submitRequestAction(propertyId, prev, fd)`. It re-parses everything, calls `create_booking_request`, and on success `redirect('/t/' + token)`. On an `error` column or an exception it returns `{ok:false, message, values}`.
- **The panel.** A stepper inside one card:
  1. Dates (from the calendar), or a period radio group plus a day.
  2. The price summary (nights × prices = the total, via `quoteAction`, which re-quotes on every selection).
  3. Guest details (name, phone, guest count, notes), then «أرسل رمز التحقق».
  4. A 6-digit OTP input (`inputMode="numeric"`, `autocomplete="one-time-code"`), then «أرسل طلب الحجز». «إعادة إرسال الرمز» is enabled after 60 seconds.
  - **Preview mode:** steps 1–2 work. Step 3 is replaced with «الحجز غير مفعّل بعد — هذه معاينة», and the submit is hidden.
  - **Request mode note above the submit:** «هذا طلب حجز: يصلك رد المالك خلال 24 ساعة، والدفع يتم بالاتفاق معه».

- [ ] **Step 1: The unit tests** (mock the actions):
  - Preview mode hides the guest form.
  - After a quote, the total shows formatted.
  - The OTP step appears only after `sendOtpAction` returns ok.
  - An error message renders in `role="alert"`.
  - Fields keep their values after a failed submit (React 19 reset).
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** run → PASS. `npx tsc --noEmit`, `npx eslint .` → clean.
- [ ] **Step 5:** commit `feat(booking): quote, phone OTP and booking request panel`.

### Task 5: Guest tracking `/t/[token]` and owner bookings

**Files:**
- Create:
  - `src/app/t/[token]/page.tsx`
  - `src/lib/booking/tracking.server.ts`
  - `src/app/owner/(manage)/bookings/page.tsx`
  - `src/app/owner/(manage)/bookings/[id]/page.tsx`
  - `src/app/owner/(manage)/bookings/actions.ts`
  - `src/lib/owner/bookings.server.ts`
  - `src/components/owner/bookings-list.tsx`
  - `src/components/owner/booking-decision.tsx`
  - `src/components/owner/manual-booking-form.tsx`
- Modify:
  - `src/components/app/owner-nav.tsx`: enable «الحجوزات» → `/owner/bookings` (perProperty). The mobile bar keeps 4 items: الرئيسية · الحجوزات · التقويم · المشاركة. «الصور» moves to the sidebar and the home card.
  - `src/app/owner/page.tsx`: a «طلبات بانتظار ردك (n)» callout linking to the bookings page.
- Test:
  - `tests/unit/bookings-list.test.tsx`
  - `tests/e2e/booking.e2e.ts`: unknown token → 404; signed-out `/owner/bookings` → login.

**Interfaces:**
- **`loadTracking(token)`** calls `booking_by_token` through the public client, or returns `notFound()`.
- **The tracking page:**
  - Status badge (`BOOKING_STATUS`), but `pending_approval` reads «بانتظار موافقة المالك».
  - Reference with a copy button.
  - Chalet name, stay range, nights, total («المبلغ المتفق عليه يُدفع للمالك»).
  - While pending or confirmed: «اتصل بالمالك» (`tel:`) and «واتساب» (`https://wa.me/966…`).
  - Map link, the cancellation rules, and «احفظ هذا الرابط لمتابعة حجزك».
  - `noindex`, and `Referrer-Policy: no-referrer` via metadata.
- **`listOwnerBookings(propertyId, {status?: BookingStatus|'open', month?: string})`:**
  - Uses the RLS client.
  - Returns rows with reference, status, check-in/out, nights, total, guest name, masked phone, source and created_at.
  - Sorted with open requests first, then by check-in.
  - `open` = pending_approval.
- **`/owner/bookings`:**
  - Filter chips: الكل, بانتظار ردك, مؤكدة, منتهية/ملغاة.
  - A month picker.
  - A list (cards on mobile, a table at ≥ md). A row links to the detail page.
  - «+ حجز يدوي» opens `ManualBookingForm` in a dialog.
- **`/owner/bookings/[id]`:**
  - Guest name and full phone (`tel:` + WhatsApp), guests, notes, stay, total, source, the cancellation snapshot, and the history line from `created_at`/`updated_at`.
  - `BookingDecision`: «قبول الحجز», «رفض», and «إلغاء الحجز». Each asks for confirmation; reject and cancel take an optional note.
- **Actions:**
  - `decideBooking(bookingId, decision, note)` → `owner_decide_booking` → `revalidatePath('/owner/bookings')`.
  - `createManualBooking(propertyId, prev, fd)` → `owner_create_booking`.
  - Errors go through `bookingErrorMessage`.

- [ ] **Step 1:** the unit tests for `BookingsList`:
  - An open request shows «بانتظار ردك» first.
  - The phone is masked.
  - The empty state reads «لا حجوزات في هذا الشهر».
- [ ] **Step 2:** add the e2e tests. Run both → FAIL.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** unit + e2e → PASS.
- [ ] **Step 5:** commit `feat(booking): guest tracking page and owner bookings with decisions and manual entry`.

### Task 6: Admin outbox view, live migration and walkthrough

**Files:**
- Create:
  - `src/lib/admin/outbox.server.ts`
  - `src/components/admin/outbox-card.tsx`
- Modify: `src/app/admin/page.tsx`
- Test: `tests/unit/outbox-card.test.tsx`

**Interfaces:**
- **`loadOutbox(limit=20)`:** the newest `notifications` where `status in ('queued','skipped')` and `phone is not null` (RLS: admins only).
- **`OutboxCard`:**
  - Title «رسائل بانتظار مزود الإرسال», and «لم يُربط مزود رسائل بعد، الرسائل محفوظة هنا».
  - Rows: type in Arabic (otp→رمز تحقق, booking_received→استلام طلب, booking_confirmed→تأكيد, booking_rejected→رفض, booking_cancelled→إلغاء, booking_expired→انتهاء المهلة), phone, and time.
  - The code shows only when the `showCodes` prop is true. The page passes `env().APP_ENV === 'development'`.

- [ ] **Step 1:** a unit test: codes hidden when `showCodes=false` and shown when true; type labels. Run → FAIL. Implement. Run → PASS.
- [ ] **Step 2:** the full suite: `npm test`, `./scripts/db-reset.sh && npm run test:db`, `npx tsc --noEmit`, `npx eslint .`, `NODE_USE_ENV_PROXY=1 npm run build`, `NODE_USE_ENV_PROXY=1 npm run test:e2e` → all green.
- [ ] **Step 3: Apply 0015 to live** (`apply_migration` name `0015_bookings`). Check that `cron.job` has `jolt-expire-bookings`. Check that the security advisors show only the known set.
- [ ] **Step 4: Live walkthrough** at 390px and 360px, local server on :3100 against live, `APP_ENV=development`.
  1. **Setup:**
     - Create the temp owner (the existing recipe) and onboard a property through the UI.
     - As SQL (trusted), set it `active` and `bookings_enabled = true`.
     - The flag `stay_bookings` stays OFF at first.
     - Live has zero real properties (checked while planning), so turning the flag on briefly exposes no real chalet.
  2. **Preview:**
     - Signed out, `/c/<slug>` shows the banner. The calendar and quote work. No guest form.
     - Draft preview as the owner shows the banner and the reason line.
     - `/c/unknown` → 404.
  3. **Live booking:**
     - Turn the flag ON.
     - As the guest: pick dates and check the total against the calendar.
     - Request the OTP: the code shows in the admin outbox. Since there is no admin login, read it via SQL from `notifications`.
     - A wrong code shows the message. The right code redirects to `/t/<token>` with «بانتظار موافقة المالك» and the owner's contact.
  4. **Overlap:** a second guest phone requests the same nights and gets «هذه التواريخ حُجزت للتو…» (or the dates show unavailable).
  5. **Owner:** `/owner/bookings` shows the request first. Accept it; the tracking page shows «مؤكد». Add a manual booking on other dates and see it on the calendar as booked.
  6. **Layout:** no horizontal overflow at 360px on `/c/<slug>`, `/t/<token>`, `/owner/bookings`, `/owner/bookings/[id]`.
  7. **Cleanup:**
     - Turn the flag OFF.
     - Delete the bookings (as SQL), the property images through the storage API, and the auth user (which cascades).
     - Delete the walkthrough notifications by phone.
     - Confirm 0 rows remain for the user, property, bookings, notifications and otp.
- [ ] **Step 5:** commit `feat(admin): outbox of unsent guest messages`. Push. Run `task-done`.
