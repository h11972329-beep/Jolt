export type AppRole = "super_admin" | "owner" | "provider";
export type RoleHome = "/admin" | "/provider" | "/owner";

/** Where a signed-in user lands: super_admin > provider > owner. */
export function homeForRoles(roles: readonly AppRole[]): RoleHome {
  if (roles.includes("super_admin")) return "/admin";
  if (roles.includes("provider")) return "/provider";
  return "/owner";
}

export type Area = "owner" | "provider" | "admin";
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
