const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** A guest's email as the database stores it (trimmed, lower-case), or null when it is not an address. */
export function parseGuestEmail(raw: string): string | null {
  const v = raw.trim().toLowerCase();
  return v.length <= 254 && EMAIL.test(v) ? v : null;
}

/** «s•••@example.com»: enough for the guest to recognise, not enough to read it off a shoulder. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  return at > 0 ? `${email[0]}•••${email.slice(at)}` : email;
}
