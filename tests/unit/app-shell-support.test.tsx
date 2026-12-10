import { render, screen } from "@testing-library/react";
import { vi } from "vitest";

vi.mock("@/app/(auth)/actions", () => ({ logOut: vi.fn() }));
import { AppShell } from "@/components/app/app-shell";

test.each([["owner", "/owner/support"], ["provider", "/provider/support"]] as const)("%s header links to support on every screen size", (area, href) => {
  render(<AppShell area={area} name="س">x</AppShell>);
  expect(screen.getByRole("link", { name: "الدعم" })).toHaveAttribute("href", href);
});

test("the admin header has no support link (admins run support)", () => {
  render(<AppShell area="admin" name="س">x</AppShell>);
  expect(screen.queryByRole("link", { name: "الدعم" })).toBeNull();
});
