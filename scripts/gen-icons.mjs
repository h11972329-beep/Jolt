// Writes the SVG logo files and PNG app icons from src/components/brand/geometry.ts.
import { writeFileSync, mkdirSync } from "node:fs";
import sharp from "sharp";
import { logoSvg } from "../src/components/brand/geometry.ts";

mkdirSync("public/brand", { recursive: true });
mkdirSync("public/icons", { recursive: true });
writeFileSync("public/brand/jolt-logo.svg", logoSvg("full"));
writeFileSync("public/brand/jolt-mark.svg", logoSvg("mark"));
writeFileSync("public/brand/jolt-logo-white.svg", logoSvg("white"));
writeFileSync("src/app/icon.svg", logoSvg("mark"));

async function icon(size, file) {
  const pad = Math.round(size * 0.12);
  const inner = size - pad * 2;
  const mark = await sharp(Buffer.from(logoSvg("mark"))).resize(inner, inner, { fit: "contain", background: "#FFFFFF" }).png().toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: "#FFFFFF" } })
    .composite([{ input: mark, left: pad, top: pad }])
    .png()
    .toFile(file);
}
await icon(192, "public/icons/icon-192.png");
await icon(512, "public/icons/icon-512.png");
await icon(180, "public/icons/apple-touch-icon.png");
// Preview render for visual comparison with the original (not committed).
await sharp(Buffer.from(logoSvg("full"))).resize(1032, 340).flatten({ background: "#FFFFFF" }).png().toFile(process.argv[2] ?? "/dev/null");
console.log("brand assets written");
