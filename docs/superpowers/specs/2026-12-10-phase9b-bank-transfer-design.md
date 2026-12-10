# Phase 9B — Bank-transfer payments for stay bookings (design)

Status: agreed with the owner of the product in conversation on 2026-12-10. Supersedes spec §8.2أ where they differ.

## Intent and why

Jolt launches before the Moyasar contract is signed. Until then guests pay for a stay by **bank transfer to Jolt's
IBAN**. The product owner chose a simple, manual flow: **no automatic receipt reading and no Anthropic API**, no bank
statement import. A Jolt admin checks each transfer against Jolt's bank account by hand.

The guest must not wait on the admin to get an answer: the **chalet owner** decides on the booking within minutes,
and the booking is confirmed automatically if the owner does not answer. Money safety comes from the admin step:
**nothing reaches the owner's earnings or payouts until the admin has confirmed the money arrived.**

## The flow (decided by the product owner)

1. **Booking + transfer details.** The guest completes the booking form (OTP as today). Instead of Moyasar they see:
   Jolt's IBAN, beneficiary name, bank name, the exact amount and the booking reference (JLT-XXXX) to write in the
   transfer note. The dates are **held for 10 minutes** to upload the receipt (the product owner changed 60 → 10).
2. **Receipt upload.** On the tracking page `/t/<token>` the guest uploads a photo or PDF of the transfer receipt
   within the 10 minutes. On upload:
   - the guest sees «تم استلام طلب الحجز» and the stage **«بانتظار تأكيد المالك»** — explicitly *before* «تم الحجز»;
   - the owner is notified at once with the guest's name and phone, the dates, the amount and a link to the receipt;
   - the hold is lifted from the 10-minute timer: the dates stay held while the booking is in the owner window.
3. **Owner window: 25 minutes.** The owner can **accept** or **cancel with a written reason** (the reason reaches
   the guest; the admin sees it). If the owner has not answered, a **reminder** is sent (builder's call: at 15
   minutes). At **25 minutes from the upload** with no answer, the booking is **confirmed automatically**.
4. **Confirmed («تم الحجز»).** After confirmation (by the owner or automatically) the owner can still **cancel with
   a written reason until 2 hours before check-in**. The reason reaches the guest and the admin.
5. **Admin money check.** Every uploaded receipt appears in `/admin/finance` with the receipt, amount, reference,
   guest and booking, and two one-click actions:
   - **«تأكيد الدفع»**: the payment becomes `paid` and the money enters the ledger (as a 9A payment does). Only then
     can the stay's earning reach the owner's balance and the weekly payout.
   - **«رفض»** (with a reason): the payment fails; if the booking is not already cancelled it is cancelled and the
     guest and owner are told.
   The admin step does **not** block the guest-facing confirmation (steps 3–4); it blocks the money.
6. **Refunds.** When the owner cancels (in the window or later), the full amount is owed back. When the admin rejects a
   receipt, a refund is offered only if the admin judges money did arrive. Refunds are **manual bank transfers**:
   - the guest is asked for their IBAN (and name) on the tracking page once a refund is owed;
   - the admin sees «استرداد يدوي» with the guest's IBAN and enters the bank transfer reference to mark it done (the
     9A manual refund path, `admin_mark_manual_refund`).
   - A refund of a payment the admin has not yet confirmed waits until the admin confirms the money (otherwise it is
     closed by «رفض» with no refund).

Guest cancellation keeps the 9A rules (the policy preview and percentage); for a bank-transfer payment the refund is
manual as above.

## Goals

- Guests can book and pay by bank transfer with no gateway contract.
- The owner always has a short, clear decision window and is reminded; no booking hangs.
- No owner earning or payout is based on a receipt alone.
- Moyasar can replace bank transfer later by configuration, with no code change to the booking flow.

## Non-goals

- Automatic receipt reading (Claude Vision), Anthropic API, bank-statement import or matching.
- Bank transfer for service orders: orders stay **cash only** while bank transfer is the gateway (builder's call
  accepted in conversation).
- Subscription billing; SMS/WhatsApp delivery (notifications go to the outbox as today; Phase 11 delivers them).

## Anti-goals (would be a failure even if it works)

- A booking counted as paid, or an owner balance increased, before an admin confirmed the transfer.
- A guest told «تم الحجز» before the owner window ended or the owner accepted.
- A guest's money owed back with no visible refund task for the admin.
- Cash and request flows (flag off) changing behaviour.

## Constraints

- Builds on 9A: `payments` (gateway `bank_transfer`, statuses `initiated → receipt_review → paid | failed`), the
  ledger and `post_ledger`, refunds (`refunds.customer_iban`, `admin_mark_manual_refund`), `transfer_receipts`
  (exists since 0005, unused), notifications outbox, pg_cron, private Storage.
- **Gateway choice by configuration:** Moyasar when it is configured (9A `paymentsConfigured`); otherwise bank
  transfer when Jolt's bank details are configured (`JOLT_BANK_IBAN`, `JOLT_BANK_BENEFICIARY`, `JOLT_BANK_NAME`;
  server env, not secrets); otherwise online payment is unavailable. Always behind the `online_payments` flag. The
  guest only ever sees one method.
- **Both booking modes** (instant and request) follow the 25-minute owner window when paying by bank transfer; it
  replaces the 24-hour request approval (builder's call stated in conversation, not objected to).
- Receipts: PDF/JPEG/PNG/WebP, at most 5 MB, in a private bucket; readable by the admin and the property's owner;
  uploaded only by the guest holding the tracking token, only while the booking is waiting for a receipt.
- Times: 10-minute receipt hold, reminder at 15 minutes, auto-confirm at 25 minutes, owner cancel until 2 hours before
  check-in. A per-minute cron job drives expiry, reminder and auto-confirm; pages also apply them lazily on load.
- Arabic-first RTL, mobile-first, no horizontal scroll at 360px; no sample data live; walkthrough data deleted
  afterwards; never deploy the auth shim; commits with the standard trailers.

## Approaches considered

1. **Extend the 9A payment layer (chosen).** Bank transfer is a second gateway on the same `payments` row; the
   booking moves through existing statuses (`pending_payment` → `pending_approval` (owner window) → `confirmed`), and
   the money moves only on admin confirmation through the same confirm/ledger path. One booking flow, one ledger,
   one refunds table; Moyasar swaps in by configuration.
2. Separate bank-transfer module with its own tables and statuses. Rejected: duplicates holds, refunds and ledger
   rules, and two flows to keep consistent.
3. Model the owner window on the booking only and keep payments out until the admin confirms. Rejected: the receipt
   and the refund obligation would have no payment row to hang on, and the admin queue would be a second source of
   truth.

## Left to the builder

- Exact copy beyond the phrases quoted above; the notification payloads; the owner's in-app alert for a new
  bank-transfer booking (reuse the pending-bookings count and outbox).
- The reminder minute (15 suggested), table/column additions, RPC names, and how the per-minute job is split.
- How the owner views the receipt (signed URL) and how the admin queue is laid out inside `/admin/finance`.
- Handling a guest who uploads a second receipt before the owner answers (suggested: replace, keep the old file
  until the admin decides).

## Calls made by the designer (after a builder check; the product owner can overturn any)

1. **Money sent after the 10-minute hold.** The booking expires as today, but the guest can still upload a receipt on
   the expired booking for 24 hours. It goes to the admin queue marked «إيصال متأخر»: the booking is not revived (the
   dates may be taken). The admin confirms the money and it is refunded in full (manual, guest IBAN), or rejects it.
2. **Admin queue order and late rejection.** The queue is ordered by check-in date, soonest first. Until the admin
   confirms, the owner sees «الدفع قيد التحقق» on the booking. A rejection before check-in cancels the booking and
   tells the guest and owner. A rejection after check-in marks the payment failed, keeps the booking as it is and
   produces no earning; the admin follows up by phone. If the admin confirms after the stay has completed, the stay
   is earned at that moment (not only by `complete_finished_stays`).
3. **Wrong amount.** «تأكيد الدفع» asks the admin for the amount received (pre-filled with the expected amount).
   - Equal: paid.
   - More: paid, and a manual refund of the excess is created.
   - Less: the booking is not confirmed by this payment. The money received is recorded and fully refunded manually,
     and the booking is cancelled if it is not past check-in. The guest is told to rebook.
4. **Rejected, but money did arrive.** That is not a «رفض». The admin records what arrived through rule 3 (less than
   due, or the late receipt in rule 1), so the money enters the ledger before it is refunded. «رفض» means no money
   arrived: the payment fails, there is no refund, and there are no ledger lines.
5. **Guest cancels while the receipt is in review.** Allowed, with the usual policy preview. The refund and the owner's
   retained share both wait for the admin.
   - If the admin confirms: the refund task appears and the owner's share is earned.
   - If the admin rejects: neither happens.
6. **Who gets the «until 2 hours before check-in» limit.** Bank-transfer bookings only. Cash and Moyasar bookings keep
   today's owner rules.
7. **Statuses for owner cancellations.** A cancellation inside the 25-minute window is stored as `rejected` («اعتذر
   المالك»). A later one is stored as `cancelled`. Both carry the owner's reason, and both owe a full refund.
