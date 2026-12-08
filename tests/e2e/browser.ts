import { createRequire } from "node:module";
import type { Browser } from "playwright";

// The pre-installed Playwright lives outside the project; load it by name.
const require = createRequire(import.meta.url);
export const { chromium } = require("playwright") as typeof import("playwright");
export const BASE = `http://localhost:${process.env.E2E_PORT ?? "3100"}`;
export const SHOTS = process.env.E2E_SHOTS ?? "/tmp/jolt-e2e";
export type { Browser };
