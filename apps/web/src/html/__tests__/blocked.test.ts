import { describe, expect, it } from 'vitest';
import { blockedContentNotice, findBlockedContent } from '../blocked';

const find = (source: string) =>
  findBlockedContent(new DOMParser().parseFromString(source, 'text/html'));

describe('findBlockedContent', () => {
  it.each([
    '<script>draw()</script>',
    '<script type="module">draw()</script>',
    '<script type=" text/JavaScript ">draw()</script>',
    '<script src="chart.js"></script>',
  ])('reports a script that would run: %s', (source) => {
    expect(find(source)).toEqual({ scripts: true, remote: false });
  });

  it.each([
    '<script type="application/ld+json">{}</script>',
    '<script type="application/json">{}</script>',
    '<script type="text/template"><b>x</b></script>',
  ])('ignores a data block: %s', (source) => {
    expect(find(source)).toEqual({ scripts: false, remote: false });
  });

  it.each([
    '<img src="https://example.com/a.png">',
    '<img src=" //example.com/a.png">',
    '<img srcset="https://example.com/a.png 2x">',
    '<link rel="preload stylesheet" href="https://example.com/a.css">',
    '<iframe src="https://example.com/"></iframe>',
    '<svg><image xlink:href="https://example.com/a.png" /></svg>',
    '<style>@import "https://example.com/a.css";</style>',
    '<style>h1 { background: url( "//example.com/a.png" ) }</style>',
  ])('reports a file from the web: %s', (source) => {
    expect(find(source)).toEqual({ scripts: false, remote: true });
  });

  it.each([
    '<h1>Report</h1>',
    '<img src="logo.png"><img src="data:image/png;base64,AA==">',
    '<link rel="stylesheet" href="css/a.css"><link rel="icon" href="https://example.com/i.png">',
    '<a href="https://example.com/">Source</a>',
    '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    `<style>h1 { background: url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>") }</style>`,
  ])('stays quiet when the preview is complete: %s', (source) => {
    expect(find(source)).toEqual({ scripts: false, remote: false });
  });
});

describe('blockedContentNotice', () => {
  it('names only what was blocked', () => {
    expect(blockedContentNotice({ scripts: false, remote: false })).toBeNull();
    expect(blockedContentNotice({ scripts: true, remote: false })).toMatch(/scripts/);
    expect(blockedContentNotice({ scripts: true, remote: false })).not.toMatch(/web/);
    expect(blockedContentNotice({ scripts: false, remote: true })).toMatch(/files from the web/);
    expect(blockedContentNotice({ scripts: false, remote: true })).not.toMatch(/scripts/);
    expect(blockedContentNotice({ scripts: true, remote: true })).toMatch(
      /scripts and files from the web/,
    );
  });
});
