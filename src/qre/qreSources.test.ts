import { describe, expect, it } from 'vitest';
import { parseSync } from 'vite';
import { modules } from './versions.ts';
import { getDeclaration, getSource } from './qreSources.ts';

describe('QRE source registry', () => {
  it('returns undefined for unknown module names', () => {
    expect(getSource('missing-module')).toBeUndefined();
    expect(getDeclaration('missing-module')).toBeUndefined();
  });

  it('returns source strings that parse as JavaScript modules', () => {
    for (const moduleName of Object.keys(modules)) {
      const source = getSource(moduleName);
      expect(source).toBeTypeOf('string');

      const parsed = parseSync('qre-source.js', source ?? '');
      expect(parsed.errors, moduleName).toEqual([]);
    }
  });

  it('returns declaration strings that parse as TypeScript modules', () => {
    for (const moduleName of Object.keys(modules)) {
      const declarationSource = getDeclaration(moduleName);
      expect(declarationSource).toBeTypeOf('string');

      const parsed = parseSync('qre-declaration.d.ts', declarationSource ?? '');
      expect(parsed.errors, moduleName).toEqual([]);
    }
  });
});
