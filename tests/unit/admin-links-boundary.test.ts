import fs from "node:fs";
import path from "node:path";

// A server component that reads ADMIN_LINKS as data must get it from a module without "use client":
// across that boundary an export is a client reference, not an array (ADMIN_LINKS.filter is not a function).
const root = path.resolve(__dirname, "../..");
const resolve = (spec: string) => ["", ".ts", ".tsx"].map((e) => path.join(root, "src", spec.replace(/^@\//, "") + e)).find((f) => fs.existsSync(f) && fs.statSync(f).isFile())!;
const isClient = (file: string) => /^\s*["']use client["']/.test(fs.readFileSync(file, "utf8"));

test("server pages import ADMIN_LINKS from a server-safe module", () => {
  const page = path.join(root, "src/app/admin/page.tsx");
  expect(isClient(page)).toBe(false);
  const m = fs.readFileSync(page, "utf8").match(/import\s*\{[^}]*\bADMIN_LINKS\b[^}]*\}\s*from\s*"([^"]+)"/);
  expect(m).not.toBeNull();
  expect(isClient(resolve(m![1]))).toBe(false);
});
