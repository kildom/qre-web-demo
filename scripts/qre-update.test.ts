import { describe, expect, it } from 'vitest';
import { compress as compressStr77, decompress as decompressStr77 } from '../src/compression/str77.ts';
import {
  buildImportData,
  filterVersionTags,
  formatSamplesHtml,
  formatTagSummary,
  formatVersionsModule,
  highestStableTag,
  parseVersionTag,
  shouldReplaceIcon,
} from './qre-update.ts';

type ParsedVersionTag = NonNullable<ReturnType<typeof parseVersionTag>>;

function parseTag(tag: string, timestamp: number): ParsedVersionTag {
  const parsed = parseVersionTag(tag, timestamp);
  if (!parsed) throw new Error(`Invalid test tag: ${tag}`);
  return parsed;
}

describe('qre-update version handling', () => {
  it('parses stable and channel version tags', () => {
    expect(parseVersionTag('v1.2.3', 100)).toMatchObject({
      major: 1,
      minor: 2,
      patch: 3,
      channel: 'latest',
      updateIndex: 0,
    });
    expect(parseVersionTag('v0.3.0-beta.4', 100)).toMatchObject({
      major: 0,
      minor: 3,
      patch: 0,
      channel: 'beta',
      updateIndex: 4,
    });
    expect(parseVersionTag('v1.2', 100)).toBeNull();
  });

  it('chooses icons by version, then latest, beta, and alpha channel priority', () => {
    const alpha = parseTag('v1.2.3-alpha.1', 1);
    const beta = parseTag('v1.2.3-beta.1', 2);
    const stable = parseTag('v1.2.3', 3);

    expect(shouldReplaceIcon(null, alpha)).toBe(true);
    expect(shouldReplaceIcon(alpha, beta)).toBe(true);
    expect(shouldReplaceIcon(beta, stable)).toBe(true);
    expect(shouldReplaceIcon(stable, parseTag('v1.2.2', 4))).toBe(false);
    expect(shouldReplaceIcon(stable, parseTag('v1.2.4-alpha.1', 5))).toBe(true);
    expect(shouldReplaceIcon(alpha, parseTag('v1.2.3-alpha.2', 6))).toBe(true);
  });

  it('selects the highest stable tag rather than a higher prerelease', () => {
    const tags = [
      parseTag('v0.2.6', 1),
      parseTag('v0.3.0-beta.1', 2),
      parseTag('v1.0.0-alpha.1', 3),
      parseTag('v0.2.4', 4),
    ];

    expect(highestStableTag(tags)?.tag).toBe('v0.2.6');
    expect(highestStableTag(tags.filter((tag) => tag.channel !== 'latest'))).toBeNull();
  });

  it('formats remote sample sources as playground script elements', () => {
    expect(formatSamplesHtml([{
      fileName: '12.number.mjs',
      source: '// Match <number> & values\n\nconsole.log("sample");\n',
    }])).toBe([
      '<html>',
      '<script type="module" data-file="number.js" title="Match &lt;number&gt; &amp; values">',
      '// Match <number> & values',
      '',
      'console.log("sample");',
      '</script>',
      '</html>',
      '',
    ].join('\n'));
  });

  it('requires sample files to have a title comment', () => {
    expect(() => formatSamplesHtml([])).toThrow('No sample scripts were found');
    expect(() => formatSamplesHtml([{ fileName: 'untitled.mjs', source: 'console.log("sample");' }]))
      .toThrow('must start with a title comment');
  });

  it('retains the latest stable version of old majors and filters other old tags', () => {
    const now = Date.UTC(2026, 11, 10);
    const tag = (name: string, date: number) => parseTag(name, date / 1000);
    const tags = [
      tag('v1.0.0', Date.UTC(2018, 0, 1)),
      tag('v1.2.0', Date.UTC(2019, 0, 1)),
      tag('v2.0.0', Date.UTC(2020, 0, 1)),
      tag('v2.1.0', Date.UTC(2026, 9, 1)),
      tag('v3.0.0-beta.1', Date.UTC(2026, 0, 1)),
      tag('v3.1.0-alpha.1', Date.UTC(2026, 9, 1)),
    ];

    expect(filterVersionTags(tags, now).map(({ tag: name }) => name)).toEqual([
      'v1.2.0',
      'v2.1.0',
      'v3.1.0-alpha.1',
    ]);
  });

  it('maps aliases to the highest matching stable or channel version', () => {
    const sharedEsm = 'export const implementation = "shared body";\n'.repeat(10);
    const sharedBrowser = 'globalThis.qre = { implementation: "shared body" };\n'.repeat(10);
    const sharedDeclaration = 'export declare const implementation: string;\n'.repeat(10);
    const entries = [
      { ...parseTag('v1.3.0-beta.2', 4), moduleName: 'qre' as const, esm: `${sharedEsm}beta 2`, browser: `${sharedBrowser}beta 2`, declaration: `${sharedDeclaration}beta 2` },
      { ...parseTag('v0.3.0', 0), moduleName: 'con-reg-exp' as const, esm: `${sharedEsm}stable 0.3`, browser: `${sharedBrowser}stable 0.3`, declaration: `${sharedDeclaration}stable 0.3` },
      { ...parseTag('v1.2.0', 2), moduleName: 'qre' as const, esm: `${sharedEsm}stable 1.2`, browser: `${sharedBrowser}stable 1.2`, declaration: `${sharedDeclaration}stable 1.2` },
      { ...parseTag('v1.3.0-beta.1', 3), moduleName: 'qre' as const, esm: `${sharedEsm}beta 1`, browser: `${sharedBrowser}beta 1`, declaration: `${sharedDeclaration}beta 1` },
      { ...parseTag('v1.0.0', 1), moduleName: 'qre' as const, esm: `${sharedEsm}stable 1.0`, browser: `${sharedBrowser}stable 1.0`, declaration: `${sharedDeclaration}stable 1.0` },
    ];

    const data = buildImportData(entries);
    const orderedEsm = [`${sharedEsm}beta 2`, `${sharedEsm}beta 1`, `${sharedEsm}stable 1.2`, `${sharedEsm}stable 1.0`, `${sharedEsm}stable 0.3`];
    const orderedBrowser = [`${sharedBrowser}beta 2`, `${sharedBrowser}beta 1`, `${sharedBrowser}stable 1.2`, `${sharedBrowser}stable 1.0`, `${sharedBrowser}stable 0.3`];
    const orderedDeclarations = [`${sharedDeclaration}beta 2`, `${sharedDeclaration}beta 1`, `${sharedDeclaration}stable 1.2`, `${sharedDeclaration}stable 1.0`, `${sharedDeclaration}stable 0.3`];
    expect(data.modules).toMatchObject({
      qre: 2,
      'qre@latest': 2,
      'qre@v1': 2,
      'qre@1': 2,
      'qre@v1.0.0': 3,
      'qre@1.2': 2,
      'qre@beta': 0,
      'qre@v1-beta': 0,
      'qre@1.3.0-beta': 0,
      'con-reg-exp@0': 4,
      'con-reg-exp@v0.3.0': 4,
    });
    expect(data.modules).not.toHaveProperty('qre@v0.3.0');

    let previousEsm = '';
    const decodedEsm = data.esm.map((compressed) => {
      const value = decompressStr77(previousEsm, compressed);
      previousEsm = value;
      return value;
    });
    let previousBrowser = orderedEsm[0]!;
    const decodedBrowser = data.browser.map((compressed) => {
      const value = decompressStr77(previousBrowser, compressed);
      previousBrowser = value;
      return value;
    });
    let previousDeclaration = orderedEsm[0]!;
    const decodedDeclarations = data.declaration.map((compressed) => {
      const value = decompressStr77(previousDeclaration, compressed);
      previousDeclaration = value;
      return value;
    });
    expect(decodedEsm).toEqual(orderedEsm);
    expect(decodedBrowser).toEqual(orderedBrowser);
    expect(decodedDeclarations).toEqual(orderedDeclarations);
    expect(data.esm[0]).toBe(compressStr77('', orderedEsm[0]!));
    expect(data.esm[1]).toBe(compressStr77(orderedEsm[0]!, orderedEsm[1]!));
    expect(data.browser[0]).toBe(compressStr77(orderedEsm[0]!, orderedBrowser[0]!));
    expect(data.browser[1]).toBe(compressStr77(orderedBrowser[0]!, orderedBrowser[1]!));
    expect(data.declaration[0]).toBe(compressStr77(orderedEsm[0]!, orderedDeclarations[0]!));
    expect(data.declaration[1]).toBe(compressStr77(orderedDeclarations[0]!, orderedDeclarations[1]!));
  });

  it('summarizes import names and byte sizes to two decimal places', () => {
    const entries = [{
      ...parseTag('v1.2.3', 0),
      moduleName: 'qre' as const,
      esm: 'a'.repeat(1024),
      browser: 'b'.repeat(1024),
      declaration: 'declare qre;',
    }];
    const summary = formatTagSummary(entries, buildImportData(entries));

    expect(summary).toContain('Tag summary (ESM + browser + declaration, UTF-8 sizes):');
    expect(summary).toMatch(/- v1\.2\.3 \| imports: .*qre@v1\.2\.3.* \| original: 2\.01 KB \| compressed: \d+\.\d{2} KB/);
  });

  it('formats the registry as a TypeScript module with the requested exports', () => {
    expect(formatVersionsModule({
      modules: { qre: 0 },
      esm: ['export const qre = true;'],
      browser: ['globalThis.qre = true;'],
      declaration: ['export declare const qre: true;'],
    })).toBe([
      'export const modules = {\n  "qre": 0\n} as const;',
      'export const esm = [\n  "export const qre = true;"\n] as const;',
      'export const browser = [\n  "globalThis.qre = true;"\n] as const;',
      'export const declaration = [\n  "export declare const qre: true;"\n] as const;',
      '',
    ].join('\n'));
  });
});
