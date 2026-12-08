import { expect, test } from "vitest";
import { homeForRoles } from "@/lib/auth/roles";

test.each([
  [["owner"], "/owner"],
  [["provider"], "/provider"],
  [["owner", "super_admin"], "/admin"],
  [["owner", "provider"], "/provider"],
  [[], "/owner"],
] as const)("homeForRoles(%j) → %s", (roles, home) => {
  expect(homeForRoles([...roles])).toBe(home);
});
