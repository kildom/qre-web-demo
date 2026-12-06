import { describe, expect, it } from 'vitest';
import { compress, decompress } from './str77.ts';

describe('str77 compression', () => {
  it.each([
    ['', ''],
    ['', 'abcde'],
    ['', 'fixed literals: #$%&\'()*,-.:;<=>?[]^'],
    ['', 'Unicode characters: こんにちは 👋'],
    ['dictionary prefix', 'dictionary suffix'],
  ])('round-trips input %j with dictionary %j', (dictionary, input) => {
    expect(decompress(dictionary, compress(dictionary, input))).toBe(input);
  });

  it('uses a fixed-length literal for small blocks', () => {
    expect(compress('', 'abcde')).toBe("'abcde");
  });

  it('uses every fixed literal prefix for its specified length', () => {
    const prefixes = Array.from("#$%&'()*,-.:;<=>?[]^");
    for (let length = 1; length <= prefixes.length; length += 1) {
      const literal = Array.from({ length }, (_, index) => String.fromCodePoint(0x100 + index)).join('');
      expect(compress('', literal)).toBe(`${prefixes[length - 1]}${literal}`);
    }
  });

  it('uses a terminated variable-length literal for long null-free blocks', () => {
    const input = '0123456789abcdefghijk';
    expect(compress('', input)).toBe(`!${input}\f`);
  });

  it('allows null characters inside variable-length literals', () => {
    const input = '0123456789abc\0defghijk';
    expect(compress('', input)).toBe(`!${input}\f`);
    expect(decompress('', compress('', input))).toBe(input);
  });

  it('fragments long literals containing form feeds into fixed-size blocks', () => {
    const input = 'abcdefghijklmno\fqrstuv';
    expect(compress('', input)).toBe(`^${input.slice(0, 20)}$${input.slice(20)}`);
    expect(decompress('', compress('', input))).toBe(input);
  });

  it('encodes a six-character match from the initial dictionary as a short backreference', () => {
    expect(compress('abcdef', 'abcdef')).toBe('gAAA');
    expect(decompress('abcdef', 'gAAA')).toBe('abcdef');
  });

  it('uses a long-offset backreference when the relative offset exceeds the short range', () => {
    const dictionary = `${'x'.repeat(16_384)}uvwxyz`;
    const compressed = compress(dictionary, 'uvwxyz');

    expect(compressed[0]).toBe('C');
    expect(decompress(dictionary, compressed)).toBe('uvwxyz');
  });

  it('supports the maximum copy lengths of both backreference formats', () => {
    const shortDictionary = 'a'.repeat(261);
    const shortReference = compress(shortDictionary, shortDictionary);
    expect(shortReference).toHaveLength(4);
    expect(decompress(shortDictionary, shortReference)).toBe(shortDictionary);

    const longMatch = 'abcdefghijklmnopqrstuvwxyz12345678901';
    const longDictionary = `${'x'.repeat(16_384)}${longMatch}`;
    const longReference = compress(longDictionary, longMatch);
    expect(longReference).toHaveLength(4);
    expect(longReference[0]).toBe('C');
    expect(decompress(longDictionary, longReference)).toBe(longMatch);
  });

  it('decodes signed relative offsets when references move back in the dictionary', () => {
    const dictionary = `${'x'.repeat(10)}ghijkl${'x'.repeat(84)}abcdef`;
    expect(decompress(dictionary, 'gGQA/6YA')).toBe('abcdefghijkl');
    expect(decompress(dictionary, compress(dictionary, 'abcdefghijkl'))).toBe('abcdefghijkl');
  });

  it('does not emit overlapping references', () => {
    const input = 'a'.repeat(600);
    const compressed = compress('', input);

    expect(compressed.length).toBeLessThan(input.length);
    expect(decompress('', compressed)).toBe(input);
  });

  it('checks the six-character window when a hash collides', () => {
    const collidingCharacter = String.fromCodePoint('a'.codePointAt(0)! + (1 << 18));
    const dictionary = `abcde${collidingCharacter}`;
    expect(compress(dictionary, 'abcdef')).toBe('(abcdef');
  });

  it.each(['~AAA', 'gAA', '!unterminated'])('rejects malformed input %j', (input) => {
    expect(() => decompress('', input)).toThrow();
  });

  it('rejects backreferences that overlap or point outside available history', () => {
    expect(() => decompress('', "#agAAA")).toThrow(/outside prior dictionary data/);
    expect(() => decompress('', 'gAAA')).toThrow(/outside prior dictionary data/);
  });
});
