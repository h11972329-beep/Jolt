import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("@/app/(auth)/actions", () => ({ logIn: vi.fn(async () => ({ ok: false })) }));
const { LoginForm } = await import("@/components/auth/login-form");
const { LogoutForm } = await import("@/components/app/logout-form");

const postMessage = vi.fn();
beforeEach(() => {
  postMessage.mockClear();
  Object.defineProperty(navigator, "serviceWorker", { value: { controller: { postMessage } }, configurable: true });
});
afterEach(() => { delete (navigator as { serviceWorker?: unknown }).serviceWorker; });

test("signing in clears pages a previous person left in the offline cache", () => {
  render(<LoginForm />);
  fireEvent.submit(screen.getByRole("button", { name: "تسجيل الدخول" }).closest("form")!);
  expect(postMessage).toHaveBeenCalledWith({ type: "clear-cache" });
});

test("signing out clears them too", () => {
  render(<LogoutForm action={vi.fn(async () => {})}><button>خروج</button></LogoutForm>);
  fireEvent.submit(screen.getByRole("button", { name: "خروج" }).closest("form")!);
  expect(postMessage).toHaveBeenCalledWith({ type: "clear-cache" });
});
