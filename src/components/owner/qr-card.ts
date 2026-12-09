"use client";
import QRCode from "qrcode";

export type QrCardInput = { heading: string; title: string; subtitle: string; url: string };

const W = 1240, H = 1748; // A5 at 150 dpi
const NAVY = "#0B1E5B", JOLT = "#174BFF", MUTED = "#6B6E7B";

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/** Splits text into at most `max` lines that fit `width`, ending with an ellipsis when cut. */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, max: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width <= width) { line = next; continue; }
    if (line) lines.push(line);
    line = w;
    if (lines.length === max) break;
  }
  if (lines.length < max && line) lines.push(line);
  const used = lines.join(" ").split(/\s+/).length;
  if (used < words.length || lines.some((l) => ctx.measureText(l).width > width)) {
    let last = lines[max - 1] ?? lines.at(-1) ?? "";
    while (last && ctx.measureText(`${last}…`).width > width) last = last.slice(0, -1).trimEnd();
    lines[Math.min(max, lines.length) - 1] = `${last}…`;
  }
  return lines.slice(0, max);
}

/** Draws a printable A5 card: logo, heading, property name, QR code, hint and the URL. */
export async function renderQrCard({ heading, title, subtitle, url }: QrCardInput): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const font = getComputedStyle(document.body).fontFamily || "sans-serif";
  await document.fonts?.ready;

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = JOLT;
  ctx.fillRect(0, 0, W, 24);

  const logo = await loadImage("/brand/jolt-logo.svg").catch(() => null);
  if (logo) ctx.drawImage(logo, (W - 420) / 2, 110, 420, 138);

  ctx.direction = "rtl";
  ctx.textAlign = "center";
  ctx.fillStyle = MUTED;
  ctx.font = `500 48px ${font}`;
  ctx.fillText(heading, W / 2, 360);

  ctx.fillStyle = NAVY;
  ctx.font = `700 76px ${font}`;
  const lines = wrap(ctx, title, W - 200, 2);
  lines.forEach((l, i) => ctx.fillText(l, W / 2, 470 + i * 96));

  const qrSize = 760;
  const qrTop = 470 + lines.length * 96 + 20;
  const qr = document.createElement("canvas");
  await QRCode.toCanvas(qr, url, { errorCorrectionLevel: "M", margin: 2, width: qrSize, color: { dark: NAVY, light: "#FFFFFF" } });
  ctx.drawImage(qr, (W - qrSize) / 2, qrTop, qrSize, qrSize);

  ctx.fillStyle = "#20212A";
  ctx.font = `500 46px ${font}`;
  ctx.fillText(subtitle, W / 2, qrTop + qrSize + 90);
  ctx.direction = "ltr";
  ctx.fillStyle = JOLT;
  ctx.font = `600 38px ${font}`;
  ctx.fillText(url.replace(/^https?:\/\//, ""), W / 2, qrTop + qrSize + 160);
  return canvas;
}

export async function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("png"))), "image/png"));
}

/** An A5 PDF holding the card as one full-page image (canvas already shaped the Arabic text). */
export async function canvasToPdf(canvas: HTMLCanvasElement): Promise<Blob> {
  const { PDFDocument } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([419.53, 595.28]);
  const png = await pdf.embedPng(await (await canvasToPng(canvas)).arrayBuffer());
  page.drawImage(png, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
  return new Blob([new Uint8Array(await pdf.save())], { type: "application/pdf" });
}

export function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
