import { describe, expect, it, vi } from 'vitest';
import { compress, decompress } from './stringCompression.ts';

describe('string compression', () => {
  it.each(['', 'QRE regex playground', 'Unicode: こんにちは 👋'])('round-trips %j', async (value) => {
    const compressed = await compress(value);

    expect(await decompress(compressed)).toBe(value);
  });

  it('reads data compressed by the old QRE worker', async () => {
    const oldCompressedValue = 'g2SH9KLU1BJg3gPGkZJHak5Ovo5CYJCrkjUA';
    const source = 'const greeting = "Hello, QRE";';

    expect(await decompress(oldCompressedValue)).toBe(source);
    expect(await compress(source)).toBe(oldCompressedValue);
  });

  it('reads data compressed with the old version 2 dictionary', async () => {
    const compressed = 'gwS4XlYxAzTukmFxpwTMKUCfpeumVhQoWXNB8k16UWpqCTCTAiNTySM1JydfRyEwyFXJGgA=';

    expect(await decompress(compressed, 2)).toBe(
      'legacy.js\0import cre from "con-reg-exp";\nconst greeting = "Hello, QRE";',
    );
  });

  it('uses native Uint8Array base64 methods when available', async () => {
    const prototypeDescriptor = Object.getOwnPropertyDescriptor(Uint8Array.prototype, 'toBase64');
    const constructorDescriptor = Object.getOwnPropertyDescriptor(Uint8Array, 'fromBase64');
    const nativeToBase64 = vi.fn(function (this: Uint8Array): string {
      return btoa(Array.from(this, (byte) => String.fromCharCode(byte)).join(''));
    });
    const nativeFromBase64 = vi.fn((value: string): Uint8Array => {
      const binary = atob(value);
      return Uint8Array.from(binary, (character) => character.charCodeAt(0));
    });

    Object.defineProperty(Uint8Array.prototype, 'toBase64', { configurable: true, value: nativeToBase64 });
    Object.defineProperty(Uint8Array, 'fromBase64', { configurable: true, value: nativeFromBase64 });
    try {
      const value = 'Native base64 methods: こんにちは';
      const compressed = await compress(value);

      expect(await decompress(compressed)).toBe(value);
      expect(nativeToBase64).toHaveBeenCalledOnce();
      expect(nativeFromBase64).toHaveBeenCalledOnce();
    } finally {
      restoreProperty(Uint8Array.prototype, 'toBase64', prototypeDescriptor);
      restoreProperty(Uint8Array, 'fromBase64', constructorDescriptor);
    }
  });

  it('round-trips strings whose base64 encoding spans multiple chunks', async () => {
    let seed = 1;
    const value = Array.from({ length: 40_000 }, () => {
      seed = (seed * 16_807) % 2_147_483_647;
      return String.fromCharCode(32 + (seed % 95));
    }).join('');

    expect(await decompress(await compress(value))).toBe(value);
  });
});

function restoreProperty(target: object, key: PropertyKey, descriptor: PropertyDescriptor | undefined): void {
  if (descriptor) {
    Object.defineProperty(target, key, descriptor);
  } else {
    Reflect.deleteProperty(target, key);
  }
}
