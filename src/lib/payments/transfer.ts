/** Whether the guest's tracking page takes a bank-transfer receipt: while the 10-minute hold runs, or after it
 *  expired (within 24 hours, before any receipt) so a late transfer can be refunded. */
export function receiptUploadOpen(
  t: { status: string; hold_expires_at: string | null; transfer_late?: boolean },
  paymentStatus: string | null,
  now: number = Date.now(),
): boolean {
  if (t.transfer_late || !t.hold_expires_at) return false;
  const hold = new Date(t.hold_expires_at).getTime();
  if (t.status === "pending_payment") return hold > now;
  if (t.status === "expired") return paymentStatus === "initiated" && hold > now - 24 * 3600e3;
  return false;
}
