import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { LogoutForm } from "@/components/app/logout-form";

test("signing out unsubscribes this browser from push, so the next person does not get the last one's notifications", async () => {
  const unsubscribe = vi.fn(async () => true);
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { controller: null, getRegistration: async () => ({ pushManager: { getSubscription: async () => ({ unsubscribe }) } }) },
  });
  render(<LogoutForm action={async () => {}}><button type="submit">خروج</button></LogoutForm>);
  fireEvent.click(screen.getByRole("button", { name: "خروج" }));
  await vi.waitFor(() => expect(unsubscribe).toHaveBeenCalled());
});
