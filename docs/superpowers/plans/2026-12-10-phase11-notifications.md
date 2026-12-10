# Phase 11 — Notifications Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver queued notifications (in-app live bell, Web Push, email via Resend, SMS→email fallback) and move guest booking verification to email OTP.

**Architecture:** Postgres outbox (`notifications`) claimed by a Next.js sender that calls channel adapters; one Arabic template map for every event type; guest OTP keyed by phone as today but delivered to (and recorded as) the guest's email.

**Tech Stack:** Next.js 16 server actions/route handlers, Supabase Postgres + Realtime, `web-push`, Resend HTTP API (fetch), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-10-phase11-notifications-design.md`

## Global Constraints
- Arabic copy, RTL; Riyadh time.
- Never log or render secrets, OTP codes (except dev console for a skipped OTP), or full emails in admin lists beyond what admins already see.
- Booking/order RPC signatures do not change.
- Every SECURITY DEFINER function: `set search_path`, revoke from public/anon unless it is meant for guests.
- Commit trailer as in previous phases; no model ids.

## Review Focus
1. Two senders running at once → each row delivered once (claim with `skip locked`).
2. OTP for phone A requested with email X, booking made → `booking_guests.email = X`; a later OTP request for the same phone with email Y re-binds only after Y's code is used.
3. Adapter throws (network) → row `failed` with message, others continue; stale `sending` rows (>10 min) requeue.
4. No `RESEND_API_KEY` → OTP request still succeeds for the guest UI (row `skipped`, dev log), never a 500.
5. A notification type with no template → generic Arabic text, never raw type or JSON.

---

### Task 1: Migration 0031 — outbox, email OTP, push subscriptions
**Files:** Create `supabase/migrations/0031_notifications.sql`; Test `tests/db/notifications.test.ts`
**Produces:**
- `notifications.email text`, check `(user_id or phone or email) is not null`; status adds `'sending'`; `attempts int default 0`.
- `otp_verifications.email text`.
- `request_email_otp(p_email text, p_phone text) returns uuid` (notification id): validates email (`^[^@\s]+@[^@\s]+\.[^@\s]+$`, ≤254, lowercased) → `EMAIL_INVALID`, phone `^05[0-9]{8}$` → `PHONE_INVALID`; advisory lock; ≥3 in 15 min per phone or per email → `OTP_RATE_LIMIT`; inserts otp (phone, email) and notification (`email`, type `otp`, channel `email`, payload `{code}`). anon+authenticated.
- `booking_guests.email`, `service_orders.guest_email` filled by BEFORE INSERT triggers from the latest OTP for that phone consumed in the last 15 minutes (null when none).
- `claim_notifications(p_limit int) returns setof notifications` (service_role only): requeues `sending` older than 10 min, then claims queued oldest-first `for update skip locked`, sets `sending`, `attempts+1`. `claim_notification(p_id uuid)` same for one row.
- `finish_notification(p_id uuid, p_status text, p_error text)` (service_role only): `sent`/`failed`/`skipped`, `sent_at` when sent.
- `guest_email_for_phone(p_phone text) returns text` (service_role): latest of booking_guests.email / service_orders.guest_email.
- `push_subscriptions(id, user_id, endpoint unique, p256dh, auth, created_at)` RLS: self select/insert/delete.
- `mark_notifications_read() returns void` (authenticated): sets read_at for own unread.
- `alter publication supabase_realtime add table public.notifications` (guarded if publication missing).
- [ ] Tests: rate limit per email; booking via `create_booking_request` after email OTP records the email; claim twice in parallel transactions never returns the same row; stale sending requeued; anon cannot call claim/finish; mark read only touches own rows.
- [ ] Commit `feat(db): notification outbox, email OTP, push subscriptions`.

### Task 2: Templates
**Files:** Create `src/lib/notifications/templates.ts`; Test `tests/unit/notification-templates.test.ts`
**Produces:** `notificationText(type: string, payload: Record<string, unknown>): { title: string; body: string; href: string | null }`; `emailHtml(t, appUrl): string` (RTL, escaped).
- [ ] Tests: every type string inserted by any migration (grep `'<type>', '(in_app|sms|email|push)'` and `|| 'property_'` decisions) has a non-generic template; unknown type → «إشعار جديد من Jolt»; `otp` body contains the code; html escapes `<`.
- [ ] Commit `feat(notifications): Arabic templates for every event`.

### Task 3: Sender and adapters
**Files:** Create `src/lib/notifications/deliver.server.ts`, `src/lib/notifications/adapters.server.ts`, `src/app/api/cron/outbox/route.ts`; Modify `vercel.json`, `.env.example`; Test `tests/unit/notification-deliver.test.ts`
**Produces:** `deliverRow(row, deps)`, `processOutbox(limit=50)`, `deliverNow(id)`. Deps injected (email, push, lookups) for tests.
- in_app → push to subscriptions (410/404 removes subscription) then `sent`; push failure doesn't fail in_app.
- email → Resend; missing key → `skipped`; in development a skipped `otp` logs the code.
- sms → guest email via `guest_email_for_phone` → email; none → `skipped`.
- whatsapp → `skipped`.
- [ ] Tests for each branch, adapter throw → failed, push 410 → subscription deleted.
- [ ] Commit `feat(notifications): outbox sender with email, push and SMS fallback`.

### Task 4: Guest email OTP in forms
**Files:** Modify `src/lib/booking/schemas.ts` (Guest.email), `src/app/c/[slug]/actions.ts`, `src/app/c/[slug]/services/actions.ts`, booking-panel and order-form, booking error copy (`EMAIL_INVALID`); Tests update.
- [ ] Email field required «البريد الإلكتروني»; phone hint «للتواصل فقط»; «أرسلنا الرمز إلى a***@domain». Action calls `request_email_otp` then `deliverNow(id)`.
- [ ] Commit `feat(booking): verify guests by email code`.

### Task 5: Bell, push opt-in, provider tone
**Files:** Create `src/components/app/notification-bell.tsx`, `src/lib/notifications/push-client.ts`, `src/app/notifications/actions.ts` (save/remove subscription); Modify `app-shell.tsx`, `public/sw.js`; Test `tests/unit/notification-bell.test.tsx`
- [ ] Bell: unread badge, list with template text and time, «تحديد الكل كمقروء», realtime insert prepends; provider + `service_order_new` plays alert.
- [ ] sw.js `push` shows notification (title/body/url), `notificationclick` focuses/opens url.
- [ ] Commit `feat(notifications): live bell and web push`.

### Task 6: Admin outbox, suites, review, live, walkthrough
- [ ] Admin outbox card: counts per status, latest skipped/failed with reason.
- [ ] Full suites; final review; live migration + advisors; VAPID keys in `.env.local`; walkthrough (email OTP booking with skipped email reading code from DB, bell live update, push subscription saved); cleanup.
