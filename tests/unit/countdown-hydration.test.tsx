import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { renderToString } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";
import { Countdown } from "@/components/orders/countdown";

describe("Countdown hydration", () => {
  it("hydrates without a mismatch when a second passes between server and browser", async () => {
    const until = new Date(Date.UTC(2026, 11, 10, 5, 0, 0)).toISOString();
    const spy = vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2026, 11, 10, 4, 40, 0));
    const html = renderToString(<Countdown until={until} expiredLabel="انتهت" />);
    spy.mockReturnValue(Date.UTC(2026, 11, 10, 4, 40, 1));
    const el = document.createElement("div"); el.innerHTML = html; document.body.appendChild(el);
    const errors: unknown[] = [];
    await act(async () => { hydrateRoot(el, <Countdown until={until} expiredLabel="انتهت" />, { onRecoverableError: (e) => errors.push(e) }); });
    expect(errors).toEqual([]);
    expect(el.textContent).toMatch(/(20:00|19:59)/);
    spy.mockRestore();
  });
});
