/** Named image slots on marketing pages. Each has a bundled default; Jolt admins can override it in `site_media`. */
export const SLOT_KEYS = [
  "home.hero",
  "home.gallery.1",
  "home.gallery.2",
  "home.gallery.3",
  "home.income",
  "home.steps",
  "home.cta",
  "providers.hero",
  "category.entertainment",
  "category.events",
  "category.beverage_carts",
  "category.sweets_machines",
] as const;

export type SlotKey = (typeof SLOT_KEYS)[number];
export type MediaImage = { src: string; alt: string };
export type SiteMedia = Record<SlotKey, MediaImage>;
export type SiteMediaRow = { slot: string; path: string | null; alt: string | null };

const img = (file: string, alt: string): MediaImage => ({ src: `/images/home/${file}.webp`, alt });

export const SITE_MEDIA_DEFAULTS: SiteMedia = {
  "home.hero": img("hero", "فيلا حديثة بمسبح خاص وإضاءة مسائية"),
  "home.gallery.1": img("villa-pool", "فيلا بمسبح وحديقة"),
  "home.gallery.2": img("pool-evening", "مسبح مضاء في المساء"),
  "home.gallery.3": img("deck", "جلسة خارجية على سطح خشبي"),
  "home.income": img("house-pool", "منزل عطلات بمسبح"),
  "home.steps": img("resort-pool", "مسبح منتجع واسع"),
  "home.cta": img("pool", "مسبح بمياه صافية"),
  "providers.hero": img("pool", "مسبح بمياه صافية"),
  "category.entertainment": img("balloons", "بالونات ملونة للترفيه"),
  "category.events": img("event-table", "طاولة مجهزة لحفلة"),
  "category.beverage_carts": img("coffee", "قهوة مختصة"),
  "category.sweets_machines": img("ice-cream", "آيسكريم ملون"),
};

/** Same rule as the `site_media.path` check constraint: a relative storage key to a raster image. */
const SAFE_PATH = /^[a-z0-9][a-z0-9/_.-]*\.(webp|jpe?g|png|avif)$/i;

export function isSafeMediaPath(path: string | null | undefined): path is string {
  return !!path && SAFE_PATH.test(path) && !path.includes("..");
}

const isSlot = (s: string): s is SlotKey => (SLOT_KEYS as readonly string[]).includes(s);

/** Merge admin overrides onto the defaults. Unknown slots and unsafe paths are ignored. */
export function resolveMedia(rows: SiteMediaRow[], storageBase: string): SiteMedia {
  const base = storageBase.replace(/\/+$/, "");
  const out: SiteMedia = { ...SITE_MEDIA_DEFAULTS };
  for (const row of rows) {
    if (!isSlot(row.slot) || !isSafeMediaPath(row.path)) continue;
    const alt = row.alt?.trim() || SITE_MEDIA_DEFAULTS[row.slot].alt;
    out[row.slot] = { src: `${base}/site-media/${row.path}`, alt };
  }
  return out;
}
