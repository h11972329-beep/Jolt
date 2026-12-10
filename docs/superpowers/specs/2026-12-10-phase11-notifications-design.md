# Phase 11 — Notifications (design)

**Reference:** platform spec `2026-12-08-jolt-platform-design.md` §11, §16 item 11.
**Owner's choices:** option (b) — build a provider-agnostic outbox and sender now, with the in-app bell and Web Push; SMS stays «skipped» until an SMS account exists. **Guest verification at booking moves to email** (free), and the phone number stays a contact field only, so a real guest can finish a booking at launch without an SMS provider. "Start directly", no further questions; everything marked *my call* can be changed.

## Why
Today every event is written to `notifications` but nothing is delivered, and the guest OTP sits in the queue. In practice no real guest can book. This phase makes events reach people and unblocks public booking.

## Goals
1. **Outbox sender:** every queued notification is delivered by its channel adapter and marked `sent`, `failed` (with the error) or `skipped` (with the reason). It is safe to run in parallel: rows are claimed with `for update skip locked`. Runs from a cron route, and immediately for the OTP email.
2. **Channels:**
   - **in_app:** shown in the bell, which updates live through Supabase Realtime.
   - **Web Push:** for owners, providers and admins who allow it. Every `in_app` notification to a user with a push subscription is also pushed (*my call*: no separate push rows).
   - **email:** through Resend's HTTP API (`RESEND_API_KEY`, `EMAIL_FROM`). Without a key the row is `skipped («لا يوجد مزود بريد»)`.
   - **sms:** no provider adapter yet. An SMS to a phone whose guest left an email is **sent as an email instead** (*my call*). Otherwise it is `skipped («لا يوجد مزود رسائل SMS»)`.
   - **whatsapp:** `skipped`.
3. **Guest email OTP:**
   - The booking form and the QR service-order form ask for email (required) and phone (contact only). «أرسل رمز التحقق» emails a 6-digit code.
   - Same limits as today: 10 minutes, 5 attempts, 3 sends per 15 minutes per email and per phone.
   - The booking and order RPCs keep their signatures. The verified email is recorded on `booking_guests.email` and `service_orders.guest_email`.
   - Later guest messages go to that email.
4. **Arabic copy for every event type:** title, body and link. One template map shared by the bell, push and email. A test fails if any type the database emits has no template.
5. **Bell:**
   - In the header for every area, showing the number of unread notifications. It opens a list of the latest 20, where each item links to its page.
   - «تحديد الكل كمقروء» marks everything read. «تفعيل الإشعارات على هذا الجهاز» subscribes to Web Push.
   - Providers hear the existing alert tone when a new order arrives while the app is open.
6. **Admin outbox card:** the counts by status, plus the latest skipped and failed rows with their reasons.

## Non-goals
- A real SMS or WhatsApp provider. The adapters are an interface only.
- Notification preferences per user.
- Email for owners and providers beyond what the events already queue. They get in-app and push.
- Marketing email.

## Anti-goals
- A guest blocked from booking because no SMS exists.
- An OTP sent slowly. It is sent in the same request, not by the cron.
- Raw codes, keys or emails in logs or in pages. The OTP code is never shown, except that in development a skipped OTP is logged to the server console (spec §11).
- One failing adapter stopping the others.

## Constraints and facts
- **Supabase's built-in mailer does not deliver to people outside the project team.** We have already seen `email_address_not_authorized`. So "free email via Supabase Auth" cannot reach guests. Sending needs an email provider. Resend's free tier (3,000 emails a month, 100 a day) needs **a domain the owner controls**, verified by DNS. Until the owner adds `RESEND_API_KEY` and `EMAIL_FROM`, OTP emails are `skipped`, and in development the code appears in the server log.
- **VAPID keys:** generated once and stored in `.env.local`. The owner must add them to the hosting environment. They are never printed.
- **Cron:** Vercel Cron calls `/api/cron/outbox` with `CRON_SECRET`, as `/api/cron/refunds` already does, every 5 minutes (*my call*). In-app is live and the OTP is immediate, so the cron covers push and email for other events.

## Approaches considered
- **(chosen) Outbox in Postgres plus a sender in Next.js.** Every event writer stays unchanged. A sender claims rows and calls adapters. This builds on the table and queue index that already exist.
- Supabase Edge Function sender: a second runtime and deploy path, with no gain here.
- Supabase Auth `signInWithOtp` for guests: it creates auth users for every guest, and still needs custom SMTP to reach them. Rejected.
