import { describe, expect, it } from 'vitest';
import { compress as compressStr77, decompress as decompressStr77 } from '../src/compression/str77.ts';
import { buildImportData, filterVersionTags, formatTagSummary, parseVersionTag } from './qre-update.ts';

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
    const entries = [
      { ...parseTag('v1.3.0-beta.2', 4), moduleName: 'qre' as const, code: 'beta 2', declaration: 'declare beta 2' },
      { ...parseTag('v0.3.0', 0), moduleName: 'con-reg-exp' as const, code: 'stable 0.3', declaration: 'declare 0.3' },
      { ...parseTag('v1.2.0', 2), moduleName: 'qre' as const, code: 'stable 1.2', declaration: 'declare 1.2' },
      { ...parseTag('v1.3.0-beta.1', 3), moduleName: 'qre' as const, code: 'beta 1', declaration: 'declare beta 1' },
      { ...parseTag('v1.0.0', 1), moduleName: 'qre' as const, code: 'stable 1.0', declaration: 'declare 1.0' },
    ];

    const data = buildImportData(entries);
    const orderedCodes = ['stable 0.3', 'stable 1.0', 'stable 1.2', 'beta 1', 'beta 2'];
    const orderedDeclarations = ['declare 0.3', 'declare 1.0', 'declare 1.2', 'declare beta 1', 'declare beta 2'];
    expect(data.imports).toMatchObject({
      qre: 2,
      'qre@latest': 2,
      'qre@v1': 2,
      'qre@1': 2,
      'qre@v1.0.0': 1,
      'qre@1.2': 2,
      'qre@beta': 4,
      'qre@v1-beta': 4,
      'qre@1.3.0-beta': 4,
      'con-reg-exp@0': 0,
      'con-reg-exp@v0.3.0': 0,
    });
    expect(data.imports).not.toHaveProperty('qre@v0.3.0');

    let previousCode = '';
    const decodedCode = data.code.map((compressed) => {
      const value = decompressStr77(previousCode, compressed);
      previousCode = value;
      return value;
    });
    let previousDeclaration = '';
    const decodedDeclarations = data.declaration.map((compressed) => {
      const value = decompressStr77(previousDeclaration, compressed);
      previousDeclaration = value;
      return value;
    });
    expect(decodedCode).toEqual(orderedCodes);
    expect(decodedDeclarations).toEqual(orderedDeclarations);
    expect(data.code[1]).toBe(compressStr77(orderedCodes[0]!, orderedCodes[1]!));
    expect(data.code[1]).not.toBe(compressStr77('', orderedCodes[1]!));
  });

  it('summarizes import names and byte sizes to two decimal places', () => {
    const entries = [{
      ...parseTag('v1.2.3', 0),
      moduleName: 'qre' as const,
      code: 'a'.repeat(1024),
      declaration: 'declare qre;',
    }];
    const summary = formatTagSummary(entries, buildImportData(entries));

    expect(summary).toContain('Tag summary (code + declaration, UTF-8 sizes):');
    expect(summary).toMatch(/- v1\.2\.3 \| imports: .*qre@v1\.2\.3.* \| original: 1\.01 KB \| compressed: \d+\.\d{2} KB/);
  });
});
