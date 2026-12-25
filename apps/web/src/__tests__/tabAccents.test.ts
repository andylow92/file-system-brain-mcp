import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { channels, contrast, linear } from '../contrast';

/**
 * Guards the viewer-tab accent tokens (`--color-tab-*` in styles.css): each must
 * meet WCAG 1.4.11 non-text contrast (≥ 3:1) against the surface the tab bar
 * actually sits on, in both themes, and the set must stay clearly distinct.
 */
const css = readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');

const TAB_KEYS = ['preview', 'source', 'split', 'edit', 'activity', 'review', 'graph'];

/** The body of the first `{ … }` block opened at `start` (no nested braces inside). */
function blockAt(text: string, start: number): string {
  const open = text.indexOf('{', start);
  const close = text.indexOf('}', open);
  return text.slice(open + 1, close);
}

function ruleBody(selector: string): string {
  const index = css.indexOf(`\n${selector} {`);
  expect(index, `rule ${selector}`).toBeGreaterThan(-1);
  return blockAt(css, index);
}

function tokens(block: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const match of block.matchAll(/(--color-[a-z-]+):\s*(#[0-9a-f]{6})\s*;/gi)) {
    found[match[1]] = match[2].toLowerCase();
  }
  return found;
}

const darkTokens = tokens(blockAt(css, css.indexOf('\n:root {')));
const lightMedia = css.indexOf('@media (prefers-color-scheme: light)');
const lightTokens = tokens(blockAt(css, css.indexOf(':root {', lightMedia)));

/** OKLab coordinates — perceptual distance between accents. */
function oklab(hex: string): number[] {
  const [r, g, b] = channels(hex).map(linear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817104123 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function distance(a: string, b: string): number {
  const [pa, pb] = [oklab(a), oklab(b)];
  return Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]);
}

describe('text tokens', () => {
  for (const [theme, themeTokens] of [
    ['dark', darkTokens],
    ['light', lightTokens],
  ] as const) {
    it(`stay readable (≥ 4.5:1) on every resting surface in the ${theme} theme`, () => {
      for (const text of ['text', 'text-muted', 'text-dim', 'accent-text']) {
        for (const surface of ['bg', 'bg-raised', 'surface']) {
          const [fg, bg] = [themeTokens[`--color-${text}`], themeTokens[`--color-${surface}`]];
          expect(contrast(fg, bg), `${text} ${fg} on ${surface} ${bg}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });

    it(`keeps controls and selected rows readable at rest and on hover in the ${theme} theme`, () => {
      for (const [ink, fill] of [
        ['on-accent', 'accent'],
        ['on-accent', 'accent-strong'],
        ['on-danger', 'danger'],
        ['on-danger', 'danger-strong'],
        ['danger', 'surface'],
        ['danger', 'danger-soft'],
        ['text', 'surface-hover'],
        ['text', 'surface-strong'],
        ['text-strong', 'selection'],
        ['text-strong', 'selection-hover'],
        ['text-muted', 'selection'],
        ['accent-text', 'selection'],
        ['accent-text', 'selection-hover'],
      ] as const) {
        const fg = themeTokens[`--color-${ink}`];
        const bg = themeTokens[`--color-${fill}`];
        expect(contrast(fg, bg), `${ink} ${fg} on ${fill} ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});

describe('viewer tab accents', () => {
  it('sit on --color-bg: the layout paints it and nothing above it repaints', () => {
    expect(ruleBody('.layout')).toMatch(/background:\s*var\(--color-bg\)/);
    expect(ruleBody('.right-panel')).toMatch(/background:\s*transparent/);
    expect(ruleBody('.viewer-region')).not.toMatch(/background/);
    expect(ruleBody('.tabs')).not.toMatch(/background/);
  });

  for (const [theme, themeTokens] of [
    ['dark', darkTokens],
    ['light', lightTokens],
  ] as const) {
    describe(`${theme} theme`, () => {
      const background = themeTokens['--color-bg'];
      const accents = TAB_KEYS.map((key) => [key, themeTokens[`--color-tab-${key}`]] as const);

      it('defines a plain-hex accent for every viewer tab', () => {
        expect(background).toMatch(/^#[0-9a-f]{6}$/);
        for (const [key, value] of accents) {
          expect(value, `--color-tab-${key}`).toMatch(/^#[0-9a-f]{6}$/);
        }
      });

      it('gives every accent ≥ 3:1 non-text contrast against the tab bar', () => {
        for (const [key, value] of accents) {
          expect(contrast(value, background), `${key} ${value} on ${background}`).toBeGreaterThan(
            3,
          );
        }
      });

      it('keeps the accents pairwise distinct', () => {
        for (let i = 0; i < accents.length; i += 1) {
          for (let j = i + 1; j < accents.length; j += 1) {
            const [a, b] = [accents[i], accents[j]];
            expect(a[1], `${a[0]} vs ${b[0]}`).not.toBe(b[1]);
            // ~5× the OKLab just-noticeable difference (≈ 0.02).
            expect(distance(a[1], b[1]), `${a[0]} vs ${b[0]}`).toBeGreaterThanOrEqual(0.1);
          }
        }
      });
    });
  }

  it('maps each data-tab to its token and spends accents only on the indicator', () => {
    for (const key of TAB_KEYS) {
      expect(ruleBody(`.tab[data-tab='${key}']`)).toMatch(
        new RegExp(`--tab-accent:\\s*var\\(--color-tab-${key}\\)`),
      );
    }
    expect(ruleBody('.tab[data-tab].active::after')).toMatch(
      /border-bottom-color:\s*var\(--tab-accent/,
    );
    // Never label text or a surface: no `color:` / `background` takes an accent.
    expect(css).not.toMatch(/(^|[\s;{])color:\s*var\(--(tab-accent|color-tab-)/m);
    expect(css).not.toMatch(/background[a-z-]*:[^;]*var\(--(tab-accent|color-tab-)/);
  });
});
