/** sRGB channels for a six-digit hex colour. */
export function channels(hex: string): number[] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
}

export function linear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map(linear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast after compositing the foreground over the opaque surface. */
export function contrast(foreground: string | number[], background: string, alpha = 1): number {
  const rgb = typeof foreground === 'string' ? channels(foreground) : foreground;
  const bg = channels(background);
  const painted = rgb.map((c, i) => c * alpha + bg[i] * (1 - alpha));
  const [hi, lo] = [luminance(painted), luminance(bg)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
