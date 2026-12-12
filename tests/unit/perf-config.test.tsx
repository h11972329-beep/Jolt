import { readFileSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("navigation speed config", () => {
  it("runs functions next to the database (Supabase ap-south-1 = Vercel bom1)", () => {
    const cfg = JSON.parse(readFileSync("vercel.json", "utf8"));
    expect(cfg.regions).toEqual(["bom1"]);
  });

  it.each(["src/app/owner/loading.tsx", "src/app/provider/loading.tsx", "src/app/admin/loading.tsx", "src/app/c/[slug]/loading.tsx"])(
    "%s shows a loading state on navigation",
    (path) => expect(existsSync(path)).toBe(true),
  );
});
