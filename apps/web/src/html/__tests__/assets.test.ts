import { describe, expect, it, vi } from 'vitest';
import { inlineAssets, relativeVaultPath } from '../assets';
import { buildSandboxedSrcdoc } from '../sandbox';

const report = 'reports/q3/index.html';
const png = 'data:image/png;base64,eA==';
const asset = (body: BodyInit = 'x', type = 'image/png') =>
  new Response(body, { headers: { 'Content-Type': type } });

describe('relativeVaultPath', () => {
  it('resolves a relative URL once, within the vault', () => {
    expect(relativeVaultPath('../notes/first%20draft.md?v=1#title', report)).toBe(
      'reports/notes/first draft.md',
    );
    expect(relativeVaultPath('../../index.htm', report)).toBe('index.htm');
    expect(relativeVaultPath('./A%23B.png', report)).toBe('reports/q3/A#B.png');
  });

  it.each([
    '#a',
    '?link=x.md',
    '/a.png',
    '//host/a.png',
    'http://host/a.png',
    'data:image/png,x',
    'javascript:foo.md',
    'java\nscript:x.md',
    'C:\\file.png',
    'file:///a.md',
    '../../../a.png',
    'x/../../../../a.md',
    '.fsbrain/x.md',
    'foo/%2eprivate/a.md',
    'x/%2e%2e/a.md',
    '%2fhost/a.md',
    '..%5csecret.md',
    'bad%XX.md',
    'x%00.md',
    'a.md/.',
    'a.md/..',
  ])('rejects %s', (value) => {
    expect(relativeVaultPath(value, report)).toBeNull();
  });
});

describe('inlineAssets', () => {
  it('resolves escaped spaces and skips the entire remainder of an unfinished CSS comment', async () => {
    const fetchAsset = vi.fn(async (path: string) =>
      path.endsWith('.css')
        ? asset(String.raw`div{background:url(header\20 image.png)}`, 'text/css')
        : asset(),
    );
    const { doc } = await inlineAssets(
      String.raw`<link rel="stylesheet" href="css/main.css"><style>p{background:url(\62 ody\ image.png)} /* url(ignored.png) /* unfinished</style>`,
      report,
      fetchAsset,
    );
    expect(fetchAsset.mock.calls.map(([path]) => path)).toEqual([
      'reports/q3/css/main.css',
      'reports/q3/css/header image.png',
      'reports/q3/body image.png',
    ]);
    for (const style of doc.querySelectorAll('style')) expect(style.textContent).toContain(png);
  });

  it('rewrites image candidates, SVG fragments and CSS relative to the correct file', async () => {
    const fetchAsset = vi.fn(async (path: string) => {
      if (path.endsWith('.css'))
        return asset(
          '@font-face{font-family:Demo;src:url(./fonts/main.woff2)} .bg{background:url("../logo.png")}',
          'text/css; charset=utf-8',
        );
      if (path.endsWith('.woff2')) return asset('f', 'font/woff2');
      if (path.endsWith('.svg')) return asset('s', 'image/svg+xml');
      return asset();
    });
    const { doc, limited } = await inlineAssets(
      `
      <base href="https://invalid.example/">
      <link rel="StyleSheet" media="screen" href="styles/theme.css">
      <style>/* url(fake.png) */ p{background:URL('logo.png')} p:after{content:"url(fake.png)"}</style>
      <picture><source srcset="a.png, b.png 2x">
      <img src="./logo.png?v=2" srcset="data:image/png;base64,eA== 1x, logo.png 2x, //host/a.png 3x"></picture>
      <svg><image href="../chart.svg#plot%201"/></svg>
      <div style="background:url( 'my (image).png' )"></div>`,
      report,
      fetchAsset,
    );

    expect(limited).toBe(false);
    expect(fetchAsset.mock.calls.map(([path]) => path)).toEqual([
      'reports/q3/styles/theme.css',
      'reports/q3/styles/fonts/main.woff2',
      'reports/q3/logo.png',
      'reports/q3/a.png',
      'reports/q3/b.png',
      'reports/chart.svg',
      'reports/q3/my (image).png',
    ]);
    expect(doc.querySelector('link')).toBeNull();
    const sheet = doc.querySelector('style[media="screen"]')?.textContent;
    expect(sheet).toContain('data:font/woff2;base64,Zg==');
    expect(sheet).toContain(png);
    expect(doc.querySelectorAll('style')[1].textContent).toContain(png);
    expect(doc.querySelector('div')?.getAttribute('style')).toContain(png);
    expect(doc.querySelector('img')?.getAttribute('src')).toBe(png);
    expect(doc.querySelector('source')?.getAttribute('srcset')).toBe(`${png}, ${png} 2x`);
    expect(doc.querySelector('img')?.getAttribute('srcset')).toBe(
      `${png} 1x, ${png} 2x, //host/a.png 3x`,
    );
    expect(doc.querySelector('image')?.getAttribute('href')).toBe(
      'data:image/svg+xml;base64,cw==#plot%201',
    );
  });

  it('leaves remote, hidden, absolute, unsupported and missing references alone', async () => {
    const fetchAsset = vi.fn(async () => new Response(null, { status: 404 }));
    const paths = [
      '//host/a.png',
      '/x.png',
      'https://host/x.png',
      'data:,x',
      '.private/x.png',
      '../../../x.png',
      'file.md',
      'missing.png',
      'missing.png',
    ];
    const { doc, limited } = await inlineAssets(
      '<link rel="stylesheet" href="//host/x.css"><style>p{background:url(/a.png)}</style>' +
        '<link rel="preload" href="ignored.css" style="background:url(unused.png)">' +
        paths.map((path) => `<img src="${path}">`).join(''),
      report,
      fetchAsset,
    );
    expect(fetchAsset.mock.calls).toEqual([['reports/q3/missing.png']]);
    expect(Array.from(doc.images, (image) => image.getAttribute('src'))).toEqual(paths);
    expect(limited).toBe(false);
  });

  it('prevents a sheet from introducing markup after srcdoc serialization', async () => {
    const source = '<link rel="stylesheet" href="x.css">';
    const { doc } = await inlineAssets(source, report, async () =>
      asset('/* </StYle><a target="_self" href="/escape">escape</a> */', 'text/css'),
    );
    const srcdoc = buildSandboxedSrcdoc(source, { parseFromString: () => doc });
    expect(new DOMParser().parseFromString(srcdoc, 'text/html').querySelector('a')).toBeNull();
  });

  it('budgets repeated CSS by the escaped size and keeps over-budget links intact', async () => {
    const sheet = '/*' + '</style'.repeat(68000) + '*/';
    const { doc, limited } = await inlineAssets(
      '<link rel="stylesheet" href="sheet.css">'.repeat(32),
      report,
      async () => asset(sheet, 'text/css'),
    );
    expect(limited).toBe(true);
    expect(doc.querySelectorAll('style')).toHaveLength(30);
    expect(doc.querySelectorAll('link[href="sheet.css"]')).toHaveLength(2);
  });

  it('counts failures against the request limit and preserves skipped URLs', async () => {
    const fetchAsset = vi.fn(async () => {
      throw new Error('offline');
    });
    const source = Array.from({ length: 40 }, (_, i) => `<img src="${i}.png">`).join('');
    const { doc, limited } = await inlineAssets(source, report, fetchAsset);
    expect(fetchAsset).toHaveBeenCalledTimes(32);
    expect(limited).toBe(true);
    expect(doc.images[39].getAttribute('src')).toBe('39.png');
  });

  it('bounds actual bytes without trusting the response length and honors HTTP 413', async () => {
    const fetchAsset = vi
      .fn()
      .mockResolvedValueOnce(asset(new Uint8Array(5 * 1024 * 1024 + 1)))
      .mockResolvedValueOnce(new Response(null, { status: 413 }));
    const { doc, limited } = await inlineAssets(
      '<img src="big.png"><img src="huge.png">',
      report,
      fetchAsset,
    );
    expect(limited).toBe(true);
    expect(doc.images[0].getAttribute('src')).toBe('big.png');
    expect(doc.images[1].getAttribute('src')).toBe('huge.png');
  });

  it('caps total reads and repeated expansion of the same cached image', async () => {
    const fetchAsset = vi.fn(async () => asset(new Uint8Array(5 * 1024 * 1024)));
    const { doc, limited } = await inlineAssets(
      '<img src="a.png"><img src="a.png"><img src="a.png"><img src="b.png"><img src="c.png">',
      report,
      fetchAsset,
    );
    expect(fetchAsset).toHaveBeenCalledTimes(2);
    expect(limited).toBe(true);
    expect(doc.images[1].getAttribute('src')?.startsWith('data:image/png;')).toBe(true);
    expect(doc.images[2].getAttribute('src')).toBe('a.png');
    expect(doc.images[4].getAttribute('src')).toBe('c.png');
  });
});
