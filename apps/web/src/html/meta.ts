import { channels, contrast } from '../contrast';

export interface HtmlMeta {
  title?: string;
  description?: string;
  themeColor?: string;
}

// Only accept literal colours. CSS.supports alone also accepts substitutions
// such as var(--x), which would resolve against the app's own custom properties.
function colorCandidate(value: string): boolean {
  return (
    value.length <= 128 &&
    /^(?:#[\da-f]{3,8}|[a-z]+|(?:rgba?|hsla?|hwb|(?:ok)?l(?:ab|ch)|color)\([a-z\d.,%+\s/-]+\))$/i.test(
      value,
    ) &&
    !/^(?:inherit|initial|unset|revert|currentcolor)$/i.test(value)
  );
}

/** Read the first declaration of each field. The preview can share its detached
 * DOMParser document with the sandbox builder. Never mount any of its nodes. */
export function extractHtmlMeta(source: string | Document): HtmlMeta {
  const doc =
    typeof source === 'string' ? new DOMParser().parseFromString(source, 'text/html') : source;
  const meta: HtmlMeta = {};
  const title = doc.head.querySelector('title')?.textContent?.trim();
  const description = doc.head
    .querySelector('meta[name="description" i]')
    ?.getAttribute('content')
    ?.trim();
  const color = doc.head
    .querySelector('meta[name="theme-color" i]')
    ?.getAttribute('content')
    ?.trim();
  if (title) meta.title = title.slice(0, 256);
  if (description) meta.description = description.slice(0, 512);
  if (color && colorCandidate(color)) meta.themeColor = color;
  return meta;
}

// --color-bg in styles.css, guarded by meta.test.ts.
export const PANE_BACKGROUNDS = ['#111419', '#f8f9fb'] as const;

/** Resolve supported CSS colours to a fixed sRGB sample before measuring or
 * painting them. No author-provided CSS is ever applied to the app. */
export function previewTint(color?: string): string | undefined {
  if (!color || !colorCandidate(color) || !globalThis.CSS?.supports?.('color', color)) {
    return undefined;
  }

  let rgb: number[];
  let alpha = 1;
  if (color.startsWith('#')) {
    const hex = color.length <= 5 ? color.replace(/[\da-f]/gi, '$&$&') : color;
    rgb = channels(hex);
    if (hex.length === 9) alpha = parseInt(hex.slice(7), 16) / 255;
  } else {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const context = canvas.getContext('2d');
      if (!context) return undefined;
      context.fillStyle = 'transparent';
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
      rgb = [r, g, b].map((c) => c / 255);
      alpha = a / 255;
    } catch {
      // Canvas readback can be disabled. Keep the preview without a tint.
      return undefined;
    }
  }

  if (!PANE_BACKGROUNDS.every((bg) => contrast(rgb, bg, alpha) >= 3)) return undefined;
  const components = rgb.map((c) => Math.round(c * 255)).join(', ');
  return alpha === 1 ? `rgb(${components})` : `rgba(${components}, ${alpha})`;
}
