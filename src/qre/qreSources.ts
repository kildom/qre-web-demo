import { decompress as decompressStr77 } from '../compression/str77.ts';
import { browser, declaration, esm, modules } from './versions.ts';

const moduleIndices = new Map<string, number>(Object.entries(modules));
const sourceCache = new Map<number, string>();
const browserCache = new Map<number, string>();
const declarationCache = new Map<number, string>();

export function getNames(): string[] {
  return Object.keys(modules);
}

export function getSource(moduleName: string): string | undefined {
  const index = moduleIndices.get(moduleName);
  if (index === undefined) return undefined;
  return decompressAtIndex(index, esm, sourceCache, 'source');
}

export function getBrowserSource(moduleName: string): string | undefined {
  const index = moduleIndices.get(moduleName);
  if (index === undefined) return undefined;
  const firstEsm = decompressAtIndex(0, esm, sourceCache, 'source');
  return decompressAtIndex(index, browser, browserCache, 'browser', firstEsm);
}

export function getDeclaration(moduleName: string): string | undefined {
  const index = moduleIndices.get(moduleName);
  if (index === undefined) return undefined;
  const firstEsm = decompressAtIndex(0, esm, sourceCache, 'source');
  return decompressAtIndex(index, declaration, declarationCache, 'declaration', firstEsm);
}

function decompressAtIndex(
  index: number,
  values: readonly string[],
  cache: Map<number, string>,
  kind: 'source' | 'browser' | 'declaration',
  initialDictionary = '',
): string {
  if (!Number.isInteger(index) || index < 0 || index >= values.length) {
    throw new Error(`Invalid QRE ${kind} index: ${index}`);
  }

  const cached = cache.get(index);
  if (cached !== undefined) return cached;

  let dictionary = cache.get(cache.size - 1) ?? initialDictionary;
  for (let currentIndex = cache.size; currentIndex <= index; currentIndex += 1) {
    const compressed = values[currentIndex];
    if (compressed === undefined) {
      throw new Error(`Missing compressed QRE ${kind} at index ${currentIndex}`);
    }
    dictionary = decompressStr77(dictionary, compressed);
    cache.set(currentIndex, dictionary);
  }

  return dictionary;
}
