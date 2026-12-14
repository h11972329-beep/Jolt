/** Public origin of the site (no trailing slash). */
export function siteUrl(): string {
  return (process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}

export const MARKETING_PATHS = ["/", "/pricing", "/providers", "/suppliers", "/contact", "/terms", "/privacy"] as const;
