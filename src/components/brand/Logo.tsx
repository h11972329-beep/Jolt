import {
  CHEVRON_PATH, CHEVRON_STROKE, FULL_VIEWBOX, HEX_POINTS, HEX_STROKE, LOGO_BLUE, LOGO_INK,
  MARK_VIEWBOX, WHITE, WORDMARK, type LogoVariant,
} from "./geometry";

export function Logo({ variant = "full", className }: { variant?: LogoVariant; className?: string }) {
  const hexFill = variant === "white" ? WHITE : LOGO_BLUE;
  const chevron = variant === "white" ? LOGO_BLUE : WHITE;
  const ink = variant === "white" ? WHITE : LOGO_INK;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={variant === "mark" ? MARK_VIEWBOX : FULL_VIEWBOX}
      role="img"
      aria-label="Jolt"
      className={className}
    >
      <polygon points={HEX_POINTS} fill={hexFill} stroke={hexFill} strokeWidth={HEX_STROKE} strokeLinejoin="round" />
      <path d={CHEVRON_PATH} fill="none" stroke={chevron} strokeWidth={CHEVRON_STROKE} strokeLinecap="round" strokeLinejoin="round" />
      {variant !== "mark" && (
        <g data-part="wordmark" fill={ink}>
          {WORDMARK.fills.map((d) => (
            <path key={d} d={d} fillRule="evenodd" />
          ))}
          {WORDMARK.strokes.map((s) => (
            <path key={s.d} d={s.d} fill="none" stroke={ink} strokeWidth={s.width} />
          ))}
        </g>
      )}
    </svg>
  );
}
