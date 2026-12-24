import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractHtmlMeta, PANE_BACKGROUNDS } from '../meta';

describe('extractHtmlMeta', () => {
  it('omits absent or blank fields and ignores lookalikes outside the head', () => {
    expect(extractHtmlMeta('')).toEqual({});
    expect(
      extractHtmlMeta(
        '<title> </title><meta name="description" content=" "><meta name="theme-color">' +
          '<body><svg><title>Chart</title></svg><meta name="description" content="late">',
      ),
    ).toEqual({});
  });

  it('uses the first declarations, trims whitespace and decodes entities as text', () => {
    expect(
      extractHtmlMeta(
        '<title> A &amp; B </title><title>Second</title>' +
          '<meta content=" &lt;img src=x&gt; " name="Description"><meta name="description" content="second">' +
          '<meta name="THEME-COLOR" content=" #007f80 "><meta name="theme-color" content="red">',
      ),
    ).toEqual({ title: 'A & B', description: '<img src=x>', themeColor: '#007f80' });
  });

  it.each([
    'url(https://example.invalid/x)',
    'expression(alert(1))',
    'var(--x)',
    'rgb(var(--x) 0 0)',
    'currentColor',
    'red; background: url(/leak)',
    'x'.repeat(10000),
  ])('discards unsafe or oversized colour declarations (case %#)', (value) => {
    expect(extractHtmlMeta('<meta name="theme-color" content="' + value + '">')).toEqual({});
  });

  it('bounds caption text and ignores script, comment and template contents', () => {
    const long = 'a'.repeat(10000);
    const source =
      '<script>"<title>fake</title>"</script><!--<title>fake</title>-->' +
      '<template><title>fake</title></template><title>' +
      long +
      '</title>' +
      '<meta name="description" content="' +
      long +
      '">';
    expect(extractHtmlMeta(source)).toEqual({
      title: 'a'.repeat(256),
      description: 'a'.repeat(512),
    });
  });
});

it('checks tint contrast against both actual pane backgrounds', () => {
  const css = readFileSync(path.join(__dirname, '../../styles.css'), 'utf8');
  expect(css).toMatch(/\.html-pane--preview\s*\{[^}]*background:\s*var\(--color-bg\)/);
  expect([...css.matchAll(/--color-bg:\s*(#[0-9a-f]{6});/gi)].map((match) => match[1])).toEqual(
    PANE_BACKGROUNDS,
  );
});
