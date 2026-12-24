import { describe, expect, it } from 'vitest';
import { readerStyleFor } from '../readerStyle';
import { buildSandboxedSrcdoc } from '../sandbox';

const parse = (source: string) => new DOMParser().parseFromString(source, 'text/html');

describe('readerStyleFor', () => {
  it('gives an unstyled document typography but never colours or a canvas', () => {
    const css = readerStyleFor(parse('<h1>Export</h1><table><tr><td>1</td></tr></table>'));
    expect(css).toContain('system-ui');
    expect(css).not.toMatch(/(?:^|[\s;{])(?:color|background(?:-color)?|color-scheme)\s*:/);
  });

  it.each([
    '<style>h1 { color: teal }</style><h1>x</h1>',
    '<style></style><h1>x</h1>',
    '<h1 style="color: teal">x</h1>',
    '<body bgcolor="#fff"><h1>x</h1>',
    '<table border="1"><tr><td>x</td></tr></table>',
    '<p align="center">x</p>',
    '<center>x</center>',
    '<svg><style>rect { fill: teal }</style></svg>',
    '<div><template shadowrootmode="open"><style>p { color: teal }</style></template></div>',
  ])('leaves any design of its own alone: %s', (source) => {
    expect(readerStyleFor(parse(source))).toBeNull();
  });
});

describe('buildSandboxedSrcdoc typography', () => {
  it('goes after the CSP and only into documents left without a stylesheet', () => {
    const head = (source: string) =>
      Array.from(parse(buildSandboxedSrcdoc(source)).head.children, (el) => el.localName);
    expect(head('<title>t</title><p>x</p>')).toEqual(['meta', 'base', 'meta', 'style', 'title']);
    // A blocked web stylesheet never applies, so its document is unstyled too.
    expect(head('<link rel="stylesheet" href="https://example.com/a.css"><p>x</p>')).toEqual([
      'meta',
      'base',
      'meta',
      'style',
    ]);
    expect(head('<title>t</title><p style="margin: 0">x</p>')).toEqual([
      'meta',
      'base',
      'meta',
      'title',
    ]);
  });
});
