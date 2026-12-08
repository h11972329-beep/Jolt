import type React from "react";
import { vi } from "vitest";

vi.mock("next/font/google", () => ({
  IBM_Plex_Sans_Arabic: () => ({ variable: "font-plex", className: "font-plex" }),
}));

import RootLayout, { metadata } from "@/app/layout";

test("root layout is Arabic RTL", () => {
  const el = RootLayout({ children: null }) as React.ReactElement<{ lang: string; dir: string }>;
  expect(el.props.lang).toBe("ar");
  expect(el.props.dir).toBe("rtl");
});

test("metadata title mentions Jolt", () => {
  expect(String((metadata.title as { default: string }).default)).toContain("Jolt");
});
