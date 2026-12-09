const trim = (base: string) => base.replace(/\/+$/, "");

export const bookingUrl = (base: string, slug: string) => `${trim(base)}/c/${slug}`;
export const servicesUrl = (base: string, slug: string) => `${trim(base)}/c/${slug}/services`;
export const shareText = (name: string, url: string) => `احجز في ${name} مباشرة من هنا: ${url}`;
export const whatsappShareUrl = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;
