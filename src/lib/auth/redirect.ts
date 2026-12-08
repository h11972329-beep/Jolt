const ALLOWED = ["/owner", "/provider", "/admin"];

/** Returns `next` only if it is a same-origin path inside a signed-in area; anything else → null. */
export function safeNext(next: string | null | undefined): string | null {
  if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//")) return null;
  if (/[\\%\s]/.test(next) || /[\x00-\x1f]/.test(next)) return null;
  const path = next.split(/[?#]/, 1)[0];
  if (path.split("/").some((seg) => seg === "." || seg === "..")) return null;
  return ALLOWED.some((p) => path === p || path.startsWith(`${p}/`)) ? next : null;
}
