export type AppRole = "super_admin" | "owner" | "provider" | "supplier";
export type RoleHome = "/admin" | "/provider" | "/supplier" | "/owner";

/** Where a signed-in user lands: super_admin > provider > supplier > owner. */
export function homeForRoles(roles: readonly AppRole[]): RoleHome {
  if (roles.includes("super_admin")) return "/admin";
  if (roles.includes("provider")) return "/provider";
  if (roles.includes("supplier")) return "/supplier";
  return "/owner";
}

export type Area = "owner" | "provider" | "supplier" | "admin";
export type Access = { ok: true } | { redirect: string; signOut?: true };

/** Who may enter an area. Admins may open every area (support view); others only their own. */
export function decideAccess(user: { roles: readonly AppRole[]; status: string } | null, area: Area): Access {
  if (!user) return { redirect: `/login?next=${encodeURIComponent(`/${area}`)}` };
  if (user.status === "suspended") return { signOut: true, redirect: "/login?error=suspended" };
  if (user.roles.length === 0) return { signOut: true, redirect: "/login" };
  if (user.roles.includes("super_admin")) return { ok: true };
  if (area !== "admin" && user.roles.includes(area)) return { ok: true };
  return { redirect: homeForRoles(user.roles) };
}

/** The roles an account can sign up for, and the switch that opens each (as the signup trigger, 0037, checks it). */
export const SIGNUP_FLAG = { owner: "owner_signup", provider: "provider_signup", supplier: "supplier_signup" } as const;
export type SignupRole = keyof typeof SIGNUP_FLAG;
