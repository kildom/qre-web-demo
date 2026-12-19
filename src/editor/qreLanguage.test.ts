import { describe, expect, it } from 'vitest';
import { tokenizeQreSource } from './qreLanguage.ts';

const tokenType = {
  class: 1,
  type: 6,
  method: 14,
  label: 16,
  comment: 17,
  string: 18,
  keyword: 19,
} as const;

describe('QRE Monaco syntax tokens', () => {
  it('highlights QRE 0.3.0 beta tags, flags, classes, quantifiers, assertions, and interpolation', () => {
    const source = [
      '// qre`digit`',
      'const plain = "qre`digit`";',
      'const template = `qre`;',
      'const pattern = qre.cached`@unicode; letters: [a&&[b]]; digit; at-least-2; word-boundary; ${getText({ value: 1 })}`;',
      'const lazy = qre.lazy`@global; "hello"; neg-lookahead any; word-bound;`;',
    ].join('\n');

    const tokens = readTokens(source, tokenizeQreSource(source));

    expect(tokens).toContainEqual({ text: '@unicode', type: tokenType.keyword });
    expect(tokens).toContainEqual({ text: 'letters:', type: tokenType.label });
    expect(tokens).toContainEqual({ text: '[a&&[b]]', type: tokenType.method });
    expect(tokens).toContainEqual({ text: 'digit', type: tokenType.method });
    expect(tokens).toContainEqual({ text: 'at-least-2', type: tokenType.keyword });
    expect(tokens).toContainEqual({ text: 'word-boundary', type: tokenType.type });
    expect(tokens).toContainEqual({ text: '}', type: tokenType.class });
    expect(tokens).toContainEqual({ text: '@global', type: tokenType.keyword });
    expect(tokens).toContainEqual({ text: '"hello"', type: tokenType.string });
    expect(tokens).toContainEqual({ text: 'neg-lookahead', type: tokenType.type });
    expect(tokens).toContainEqual({ text: 'word-bound', type: tokenType.type });
    expect(tokens.filter(({ text }) => text === 'digit')).toHaveLength(1);
    expect(tokens.some(({ text }) => text.includes('qre'))).toBe(false);
  });

  it('highlights QRE comments without applying semantic tokens to JavaScript comments', () => {
    const source = '/* qre`digit` */\nconst pattern = qre`/* qre comment */ // line comment\nany`;';

    const tokens = readTokens(source, tokenizeQreSource(source));

    expect(tokens).toContainEqual({ text: '/* qre comment */', type: tokenType.comment });
    expect(tokens).toContainEqual({ text: '// line comment', type: tokenType.comment });
    expect(tokens).toContainEqual({ text: 'any', type: tokenType.method });
    expect(tokens.some(({ text }) => text === 'digit')).toBe(false);
  });
});

function readTokens(source: string, data: Uint32Array): Array<{ text: string; type: number }> {
  const lines = source.split('\n');
  const result: Array<{ text: string; type: number }> = [];
  let line = 0;
  let column = 0;

  for (let index = 0; index < data.length; index += 5) {
    const lineDelta = data[index] ?? 0;
    line += lineDelta;
    column = lineDelta === 0 ? column + (data[index + 1] ?? 0) : data[index + 1] ?? 0;
    const length = data[index + 2] ?? 0;
    const text = lines[line]?.slice(column, column + length) ?? '';
    result.push({ text, type: data[index + 3] ?? -1 });
  }

  return result;
}
