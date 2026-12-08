// Starts `next start` on E2E_PORT for the e2e suite (run `npm run build` first).
import { spawn, type ChildProcess } from "node:child_process";

const PORT = process.env.E2E_PORT ?? "3100";
let proc: ChildProcess | undefined;

export async function setup() {
  proc = spawn("npx", ["next", "start", "-p", PORT], {
    stdio: "ignore",
    detached: true,
    // Vitest sets NODE_ENV=test, under which Next skips .env.local; run the server as in production.
    env: { ...process.env, NODE_ENV: "production" },
  });
  const url = `http://localhost:${PORT}`;
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(url)).status < 500) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("next start did not come up");
}

export async function teardown() {
  if (proc?.pid) try { process.kill(-proc.pid); } catch {}
}
