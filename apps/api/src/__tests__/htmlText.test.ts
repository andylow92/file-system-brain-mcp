import { describe, expect, it } from 'vitest';
import { chunkDocument, htmlToText, semanticSearch } from '@repo/shared';

describe('htmlToText', () => {
  it('keeps title, paragraph boundaries and heading positions across inline markup', () => {
    const source =
      '<!doctype html><title>Fish &amp; chips</title>' +
      '<h1>North <span>Sea</span></h1><p>First<br>second</p>' +
      '<section><H3>Deep <b>water <i>fish</i></b></H3><p>Cod</p></section>';
    expect(htmlToText(source)).toEqual({
      title: 'Fish & chips',
      text: 'Fish & chips\nNorth Sea\nFirst\nsecond\nDeep water fish\nCod',
      headings: [
        { line: 2, level: 1, text: 'North Sea' },
        { line: 5, level: 3, text: 'Deep water fish' },
      ],
    });
    const chunks = chunkDocument({ path: 'report.HTM', content: source });
    expect(chunks.map(({ heading, text }) => [heading, text])).toEqual([
      [undefined, 'Fish & chips'],
      ['North Sea', 'First\nsecond'],
      ['Deep water fish', 'Cod'],
    ]);
  });

  it('skips raw text, nested templates, comments and quoted or unquoted attributes', () => {
    const source =
      '<!-- <h1>fake</h1> -->' +
      '<SCRIPT nonce="x > y">if (a < b) "<h2>scriptsecret</h2>"</SCRIPT >' +
      '<style media="print">p::after { content: "stylesecret" }</style>' +
      '<template><template>nested</template><script>"</template>"</script>outer</template>' +
      '<p id=secret title="> <h2>fake</h2>" onclick=\'a > b\'>Safe</p>';
    expect(htmlToText(source)).toEqual({ title: '', text: 'Safe', headings: [] });
  });

  it('removes data URIs from attributes and decoded text including titles and headings', () => {
    const source =
      '<title>Brief data:,secret</title>' +
      '<img src="data:image/png;base64,secret" alt="secret">' +
      '<h2>Summary DATA&#58;text/plain,secret</h2>' +
      '<p>Before data:image/png;base64,sec<b>ret</b> after</p>' +
      '<p>data:text/plain;charset=utf-8,secret%20payload</p>' +
      '<p>data&colon;text/plain&comma;secret</p>';
    expect(htmlToText(source)).toEqual({
      title: 'Brief',
      text: 'Brief\nSummary\nBefore after',
      headings: [{ line: 2, level: 2, text: 'Summary' }],
    });
    expect(semanticSearch([{ path: 'report.html', content: source }], 'secret')).toEqual([]);
  });

  it('decodes common names and Unicode references once without interpreting decoded tags', () => {
    expect(
      htmlToText('<p>&lt;b&gt;&nbsp;&quot;A&#39;s&quot; &#x1F41F; &amp;lt; &copy; &unknown;</p>')
        .text,
    ).toBe('<b> "A\'s" 🐟 &lt; © &unknown;');
    expect(htmlToText('Caf&eacute; &rarr; Ni&ntilde;o').text).toBe('Café → Niño');
    expect(htmlToText('&#0; &#xD800; &#1114112;').text).toBe('� � �');
  });

  it('handles empty, plain and truncated input without leaking unfinished markup', () => {
    expect(htmlToText('')).toEqual({ title: '', text: '', headings: [] });
    expect(htmlToText('2 < 3 and 5 > 4').text).toBe('2 < 3 and 5 > 4');
    for (const tail of [
      '<!-- secret',
      '<script>secret',
      '<style>secret',
      '<template>secret',
      '<p title=">secret',
    ]) {
      expect(htmlToText('visible' + tail).text).toBe('visible');
    }
  });

  it('keeps heading-only reports and literal Markdown-looking text searchable', () => {
    const doc = {
      path: 'page.html',
      content: '<h1>Intro</h1><h2>Items</h2><p># Literal</p><p>`visible`</p>',
    };
    expect(semanticSearch([doc], 'intro')[0]).toMatchObject({ format: 'html', heading: 'Intro' });
    expect(semanticSearch([doc], 'visible')[0]).toMatchObject({
      heading: 'Items',
      snippet: '# Literal `visible`',
    });
    const long = chunkDocument({
      path: 'long.htm',
      content: '<h2>Scope</h2><p>' + 'x'.repeat(1300) + '</p>',
    });
    expect(long.map((chunk) => chunk.text.length)).toEqual([600, 600, 100]);
    expect(long.every((chunk) => chunk.heading === 'Scope')).toBe(true);
  });
});
