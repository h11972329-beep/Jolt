import { readFileSync } from "node:fs";
import path from "node:path";

const css = readFileSync(path.resolve(__dirname, "../../src/app/globals.css"), "utf8");

const tokens: Record<string, string> = {
  "--color-jolt": "#174BFF",
  "--color-navy": "#0B1E5B",
  "--color-success": "#16A36A",
  "--color-gold": "#C9A24B",
  "--color-canvas": "#F7F6F1",
  "--color-ink": "#20212A",
  "--color-danger": "#DC4545",
  "--color-warning": "#E08A00",
  "--color-muted": "#6B6E7B",
};

test.each(Object.entries(tokens))("theme defines %s as %s", (name, hex) => {
  expect(css).toMatch(new RegExp(`${name}:\\s*${hex};`, "i"));
});

test("radius tokens", () => {
  expect(css).toMatch(/--radius-card:\s*16px;/);
  expect(css).toMatch(/--radius-control:\s*12px;/);
});
