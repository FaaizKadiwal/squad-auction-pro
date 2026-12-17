/**
 * Small colour helpers. Team/category colours come from `<input type="color">`
 * and the DEFAULT_* constants (always #rrggbb), but these tolerate #rgb shorthand
 * and non-hex input (e.g. a `var(--token)`) by falling back gracefully.
 */

function parseHex(hex: string): { r: number; g: number; b: number } | null {
  let clean = hex.replace('#', '');
  if (clean.length === 3) clean = clean.split('').map((c) => c + c).join('');
  if (clean.length !== 6) return null;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
  return { r, g, b };
}

/** `rgba(...)` string from a hex colour at the given alpha (0–1). Falls back to accent cyan for non-hex input. */
export function withAlpha(hex: string, alpha: number): string {
  const c = parseHex(hex);
  if (!c) return `rgba(0, 212, 255, ${alpha})`;
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${alpha})`;
}

/** Darken a hex colour by multiplying each channel by `factor` (0–1). Used for category badge backgrounds. */
export function darken(hex: string, factor: number): string {
  const c = parseHex(hex);
  if (!c) return hex;
  const ch = (v: number) => Math.round(v * factor).toString(16).padStart(2, '0');
  return `#${ch(c.r)}${ch(c.g)}${ch(c.b)}`;
}

/** WCAG relative luminance, 0 (black) to 1 (white). */
function luminance({ r, g, b }: { r: number; g: number; b: number }): number {
  const [lr, lg, lb] = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

const DARK_SURFACE_LUMINANCE = 0.0066; // --surface (#12121a)
const READABLE_CONTRAST = 4.5;

/**
 * A team colour as text on the app's dark surfaces: the colour itself when it is
 * readable there, otherwise the same hue mixed with white until it is. A black
 * or navy team would be invisible in its own colour.
 */
export function readableOnDark(hex: string): string;
export function readableOnDark(hex: string | undefined): string | undefined;
export function readableOnDark(hex: string | undefined): string | undefined {
  const base = hex ? parseHex(hex) : null;
  if (!base) return hex;
  for (let white = 0; white <= 1; white += 0.05) {
    const mix = (v: number) => Math.round(v + (255 - v) * white);
    const c = { r: mix(base.r), g: mix(base.g), b: mix(base.b) };
    if ((luminance(c) + 0.05) / (DARK_SURFACE_LUMINANCE + 0.05) >= READABLE_CONTRAST) {
      return white === 0 ? hex : `rgb(${c.r}, ${c.g}, ${c.b})`;
    }
  }
  return '#ffffff';
}
