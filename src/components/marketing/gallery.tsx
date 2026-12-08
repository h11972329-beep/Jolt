import Image from "next/image";
import type { MediaImage } from "@/lib/site-media";

export function Gallery({ images }: { images: [MediaImage, MediaImage, MediaImage] }) {
  const [a, b, c] = images;
  return (
    <section aria-label="صور" className="pb-20 sm:pb-28">
      <div className="mx-auto grid max-w-6xl gap-4 px-4 sm:grid-cols-3 sm:grid-rows-2 sm:px-6">
        <div className="relative aspect-[4/3] overflow-hidden rounded-card sm:col-span-2 sm:row-span-2 sm:aspect-auto">
          <Image src={a.src} alt={a.alt} fill sizes="(min-width: 640px) 66vw, 100vw" className="object-cover" />
        </div>
        {[b, c].map((img) => (
          <div key={img.src + img.alt} className="relative aspect-[4/3] overflow-hidden rounded-card">
            <Image src={img.src} alt={img.alt} fill sizes="(min-width: 640px) 33vw, 100vw" className="object-cover" />
          </div>
        ))}
      </div>
    </section>
  );
}
