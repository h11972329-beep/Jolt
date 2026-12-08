export type AppRole = "super_admin" | "owner" | "provider";
export type RoleHome = "/admin" | "/provider" | "/owner";

/** Where a signed-in user lands: super_admin > provider > owner. */
export function homeForRoles(roles: readonly AppRole[]): RoleHome {
  if (roles.includes("super_admin")) return "/admin";
  if (roles.includes("provider")) return "/provider";
  return "/owner";
}
