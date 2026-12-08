"use client";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

/** Resizes an image in the browser to WebP with its longest side ≤ maxSide. Throws Arabic messages. */
export async function resizeToWebp(file: File, maxSide = 2000, quality = 0.85): Promise<Blob> {
  if (!file.type.startsWith("image/")) throw new Error("اختر ملف صورة");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("تعذرت قراءة الصورة، جرّب صورة أخرى");
  }
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
  if (!blob || blob.type !== "image/webp") throw new Error("تعذرت معالجة الصورة، جرّب صورة أخرى");
  if (blob.size > MAX_UPLOAD_BYTES) throw new Error("الصورة كبيرة جداً");
  return blob;
}
