# Owner subscription and free trial — design

Approved in conversation on 2026-12-12. Payment method chosen by the owner of Jolt: **bank transfer**.

## Intent

Chalet owners today pick a plan during onboarding, and picking "premium" unlocks the services marketplace
immediately and for free. Nobody pays, and the owner dashboard has no place to see or upgrade a plan. Jolt wants:

- every new owner to get a free trial, so they can feel the value before paying;
- an "Activate Jolt subscription" card in the owner dashboard, with premium sold as "opens services and raises
  your earnings";
- payment by bank transfer to Jolt's account, with a receipt the super admin confirms.

## Goals

- **Trial:** 14 days on the premium plan, starting when the owner's **first chalet is approved by the admin**. My
  call: starting at signup would burn days in onboarding and review before the owner can earn anything.
- **"My subscription" page in the owner area,** with:
  - the current plan and status (trial, active, expired);
  - the days left;
  - both plans side by side;
  - a "pay by bank transfer" flow: Jolt's IBAN, beneficiary, bank, the exact amount and a payment reference, then a
    receipt upload (PDF or image).
- **Admin confirmation:** receipts land in the admin finance area.
  - Confirm: activates or extends the subscription by one month from the later of now and the current end, and
    writes an invoice.
  - Reject: requires a reason, which the owner sees.
- **Premium gate (services marketplace)** = trialing **or** active on the premium plan, with the period not ended.
  The plan picked at onboarding becomes "the plan you intend to subscribe to"; it no longer grants premium on its own.
- **Expiry:** when the trial or a paid month ends unpaid, only the services marketplace closes. Bookings keep working.
- **Notifications** (in-app bell + email via the existing outbox):
  - 3 days before the trial or period ends;
  - on expiry;
  - on confirm or reject.

## Non-goals

- Card payments (Moyasar stays off).
- Auto-renew charging.
- VAT logic beyond the existing invoice columns.
- Yearly plans.
- Proration on upgrade: a basic→premium change mid-month takes effect on the next confirmed payment.
- Suspending chalets for non-payment: an admin decision, unchanged.

## Anti-goals

- An owner keeping premium without paying after the trial.
- An owner seeing another owner's receipt.
- A receipt confirmed twice extending twice.

## Approach

Reuse what exists:
- the `subscriptions` table (status enum already has `trialing`, `active`, `expired`);
- `payments` (purpose `subscription` is already allowed) and `transfer_receipts`;
- the private `transfer-receipts` bucket;
- the outbox.

New SECURITY DEFINER RPCs, owner-scoped or admin-only, mirror the booking bank-transfer RPCs:
- `start_trial_on_first_approval`: a trigger on property approval;
- `open_subscription_transfer(plan)`;
- `admin_confirm_subscription(payment)`;
- `admin_reject_subscription(payment, reason)`.

A daily sweep (run from the existing daily outbox cron) expires ended subscriptions and queues the 3-day reminders.
`owner_is_premium_internal` switches from `users.selected_plan_id` to the subscription.

**Alternatives dropped:**
- A separate subscription-payments table: it duplicates `payments`.
- Trial starting at signup: it burns the trial before the owner can earn.

**Existing owners on live:** the demo owner gets a trial row starting now, so the services marketplace stays open.

## Left to the builder

Exact copy, the layout of the page (match the existing owner cards), and the reference format (reuse `gen_reference('SUB')`).
