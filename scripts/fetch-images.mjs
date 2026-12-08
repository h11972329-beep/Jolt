// Downloads the default marketing photos (Unsplash License) and writes optimized WebP files.
// Usage: node scripts/fetch-images.mjs   (behind a proxy: NODE_USE_ENV_PROXY=1 node scripts/fetch-images.mjs)
// next/image serves smaller sizes itself, so one 1600px master per photo is enough.
import sharp from "sharp";
import { mkdir, writeFile } from "node:fs/promises";

const OUT = new URL("../public/images/home/", import.meta.url);
const PHOTOS = {
  hero: "1613490493576-7fde63acd811",
  "villa-pool": "1600596542815-ffad4c1539a9",
  "pool-evening": "1571896349842-33c89424de2d",
  deck: "1582719508461-905c673771fd",
  "house-pool": "1564013799919-ab600027ffc6",
  "resort-pool": "1566073771259-6a8506099945",
  pool: "1520250497591-112f2f40a3f4",
  balloons: "1530103862676-de8c9debad1d",
  "event-table": "1464366400600-7168b8af9bc3",
  coffee: "1511920170033-f8396924c348",
  "ice-cream": "1497034825429-c343d7c6a68f",
};

await mkdir(OUT, { recursive: true });
const credits = ["# Photo credits", "", "All photos from Unsplash, used under the Unsplash License (https://unsplash.com/license).", ""];
for (const [name, id] of Object.entries(PHOTOS)) {
  const res = await fetch(`https://images.unsplash.com/photo-${id}?w=1920&q=80&fm=jpg`);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await sharp(buf).resize({ width: 1600, withoutEnlargement: true }).webp({ quality: 72 }).toFile(new URL(`${name}.webp`, OUT).pathname);
  credits.push(`- \`${name}.webp\` — https://unsplash.com/photos/${id}`);
  console.log("ok", name);
}
await writeFile(new URL("CREDITS.md", OUT), credits.join("\n") + "\n");
