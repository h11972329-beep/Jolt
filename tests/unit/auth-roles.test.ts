import { expect, test } from "vitest";
import { homeForRoles } from "@/lib/auth/roles";

test.each([
  [["owner"], "/owner"],
  [["provider"], "/provider"],
  [["owner", "super_admin"], "/admin"],
  [["owner", "provider"], "/provider"],
  [[], "/owner"],
  [["supplier"], "/supplier"],
  [["owner", "supplier"], "/supplier"],
  [["provider", "supplier"], "/provider"],
] as const)("homeForRoles(%j) → %s", (roles, home) => {
  expect(homeForRoles([...roles])).toBe(home);
});

import { decideAccess } from "@/lib/auth/roles";

const u = (roles: ("owner" | "provider" | "supplier" | "super_admin")[], status = "active") => ({ roles, status });

test("signed out → login with next", () => {
  expect(decideAccess(null, "owner")).toEqual({ redirect: "/login?next=%2Fowner" });
  expect(decideAccess(null, "admin")).toEqual({ redirect: "/login?next=%2Fadmin" });
});
test("suspended → sign out and login notice", () => {
  expect(decideAccess(u(["owner"], "suspended"), "owner")).toEqual({ signOut: true, redirect: "/login?error=suspended" });
});
test("wrong role → own home", () => {
  expect(decideAccess(u(["owner"]), "admin")).toEqual({ redirect: "/owner" });
  expect(decideAccess(u(["owner"]), "provider")).toEqual({ redirect: "/owner" });
  expect(decideAccess(u(["provider"]), "owner")).toEqual({ redirect: "/provider" });
});
test("admin may open owner and provider areas (support view)", () => {
  expect(decideAccess(u(["owner", "super_admin"]), "owner")).toEqual({ ok: true });
  expect(decideAccess(u(["super_admin"]), "provider")).toEqual({ ok: true });
});
test("matching role → ok", () => {
  expect(decideAccess(u(["owner"]), "owner")).toEqual({ ok: true });
  expect(decideAccess(u(["super_admin"]), "admin")).toEqual({ ok: true });
});

test("a user with no roles is signed out instead of looping", () => {
  expect(decideAccess(u([]), "owner")).toEqual({ signOut: true, redirect: "/login" });
  expect(decideAccess(u([]), "admin")).toEqual({ signOut: true, redirect: "/login" });
});

test("a supplier enters only the supplier area", () => {
  expect(decideAccess(u(["supplier"]), "supplier")).toEqual({ ok: true });
  expect(decideAccess(u(["supplier"]), "owner")).toEqual({ redirect: "/supplier" });
  expect(decideAccess(u(["owner"]), "supplier")).toEqual({ redirect: "/owner" });
  expect(decideAccess(u(["super_admin"]), "supplier")).toEqual({ ok: true });
  expect(decideAccess(null, "supplier")).toEqual({ redirect: "/login?next=%2Fsupplier" });
});
