// Jolt logo geometry, redrawn from brand/jolt-logo-original.jpg.
// Shared by the React <Logo /> and scripts/gen-icons.mjs so both stay identical.

export const LOGO_BLUE = "#174BFF";
export const LOGO_INK = "#20212A";
export const WHITE = "#FFFFFF";

/** Full logo canvas: hexagon mark (0..316) + wordmark (359..1030). */
export const FULL_VIEWBOX = "0 0 1032 340";
/** Mark-only canvas. */
export const MARK_VIEWBOX = "0 0 316 340";

/** Rounded pointy-top hexagon, drawn as an inset polygon with a round-joined stroke. */
export const HEX_POINTS = "158,24 294,98 294,242 158,316 22,242 22,98";
export const HEX_STROKE = 44;

/** White chevron-check inside the hexagon. */
export const CHEVRON_PATH = "M 86 165 L 161 219 L 236 165";
export const CHEVRON_STROKE = 46;

/** Wordmark "Jolt" — filled shapes (fill) plus stroked strokes (stroke). */
export const WORDMARK = {
  fills: [
    // J top bar
    "M 399 85 H 536 V 135 H 399 Z",
    // o (outer ellipse minus inner ellipse, even-odd)
    "M 553 223 A 105 90 0 1 0 763 223 A 105 90 0 1 0 553 223 Z M 613 223 A 45 45 0 1 1 703 223 A 45 45 0 1 1 613 223 Z",
    // l
    "M 781 73 H 839 V 311 H 781 Z",
    // t crossbar
    "M 861 138 H 988 V 182 H 861 Z",
  ],
  strokes: [
    // J stem + bowl + hook
    { d: "M 506 85 V 230 C 506 278 478 297 442 297 C 414 297 393 286 378 268", width: 60 },
    // t stem + foot
    { d: "M 914 93 V 252 C 914 286 934 298 958 298 C 975 298 990 294 1002 288", width: 57 },
  ],
} as const;

export type LogoVariant = "full" | "mark" | "white";

/** Serialize the logo to a standalone SVG string (used for static files and icons). */
export function logoSvg(variant: LogoVariant): string {
  const hexFill = variant === "white" ? WHITE : LOGO_BLUE;
  const chevron = variant === "white" ? LOGO_BLUE : WHITE;
  const ink = variant === "white" ? WHITE : LOGO_INK;
  const viewBox = variant === "mark" ? MARK_VIEWBOX : FULL_VIEWBOX;
  const mark =
    `<polygon points="${HEX_POINTS}" fill="${hexFill}" stroke="${hexFill}" stroke-width="${HEX_STROKE}" stroke-linejoin="round"/>` +
    `<path d="${CHEVRON_PATH}" fill="none" stroke="${chevron}" stroke-width="${CHEVRON_STROKE}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const word =
    variant === "mark"
      ? ""
      : `<g data-part="wordmark" fill="${ink}">` +
        WORDMARK.fills.map((d) => `<path d="${d}" fill-rule="evenodd"/>`).join("") +
        WORDMARK.strokes
          .map((s) => `<path d="${s.d}" fill="none" stroke="${ink}" stroke-width="${s.width}"/>`)
          .join("") +
        `</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" role="img" aria-label="Jolt">${mark}${word}</svg>`;
}
