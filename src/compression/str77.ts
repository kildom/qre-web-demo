const WINDOW_SIZE = 6;
const HASH_BITS = 18;
const HASH_MASK = (1 << HASH_BITS) - 1;
const HASH_BASE = 31;
const LONG_OFFSET_BITS = 18;
const SHORT_OFFSET_BITS = 15;
const LONG_SIZE_BITS = 5;
const SHORT_SIZE_BITS = 8;
const MIN_REFERENCE_SIZE = 6;
const MAX_LONG_REFERENCE_SIZE = (1 << LONG_SIZE_BITS) - 1 + MIN_REFERENCE_SIZE;
const MAX_SHORT_REFERENCE_SIZE = (1 << SHORT_SIZE_BITS) - 1 + MIN_REFERENCE_SIZE;
const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const FIXED_LITERAL_PREFIXES = Array.from("#$%&'()*,-.:;<=>?[]^");
const FIXED_LITERAL_LENGTHS = new Map(FIXED_LITERAL_PREFIXES.map((prefix, index) => [prefix, index + 1]));
const OUTGOING_HASH_FACTOR = HASH_BASE ** (WINDOW_SIZE - 1) & HASH_MASK;
const BASE64_VALUES = new Map(Array.from(BASE64_ALPHABET, (character, index) => [character, index]));

interface Backreference {
  offset: number;
  length: number;
}

interface DecodedBackreference extends Backreference {
  nextIndex: number;
}

function characterCode(characters: readonly string[], index: number): number {
  const character = characters[index];
  if (character === undefined) throw new Error(`Missing character at offset ${index}`);
  const codePoint = character.codePointAt(0);
  if (codePoint === undefined) throw new Error(`Missing code point at offset ${index}`);
  return codePoint;
}

function rollingHashes(characters: readonly string[]): number[] {
  const hashCount = characters.length - WINDOW_SIZE + 1;
  if (hashCount <= 0) return [];

  const hashes: number[] = [];
  let hash = 0;
  for (let index = 0; index < WINDOW_SIZE; index += 1) {
    hash = (hash * HASH_BASE + characterCode(characters, index)) & HASH_MASK;
  }
  hashes.push(hash);

  for (let start = 1; start < hashCount; start += 1) {
    const outgoing = characterCode(characters, start - 1);
    const incoming = characterCode(characters, start + WINDOW_SIZE - 1);
    hash = ((hash - outgoing * OUTGOING_HASH_FACTOR) * HASH_BASE + incoming) & HASH_MASK;
    hashes.push(hash);
  }
  return hashes;
}

function matchesWindow(
  characters: readonly string[],
  firstOffset: number,
  secondOffset: number,
  length: number,
): boolean {
  for (let index = 0; index < length; index += 1) {
    if (characters[firstOffset + index] !== characters[secondOffset + index]) return false;
  }
  return true;
}

function fitsSigned(value: number, bitCount: number): boolean {
  const limit = 1 << (bitCount - 1);
  return value >= -limit && value < limit;
}

function maximumReferenceSize(relativeOffset: number): number {
  if (fitsSigned(relativeOffset, SHORT_OFFSET_BITS)) return MAX_SHORT_REFERENCE_SIZE;
  if (fitsSigned(relativeOffset, LONG_OFFSET_BITS)) return MAX_LONG_REFERENCE_SIZE;
  return 0;
}

function encodeBase64Value(value: number): string {
  let encoded = '';
  for (let shift = 18; shift >= 0; shift -= 6) {
    encoded += BASE64_ALPHABET.charAt((value >>> shift) & 0x3f);
  }
  return encoded;
}

function encodeBackreference(relativeOffset: number, length: number): string {
  const size = length - MIN_REFERENCE_SIZE;
  if (fitsSigned(relativeOffset, SHORT_OFFSET_BITS) && size < 1 << SHORT_SIZE_BITS) {
    const offsetBits = relativeOffset & ((1 << SHORT_OFFSET_BITS) - 1);
    return encodeBase64Value(0x800000 | (offsetBits << SHORT_SIZE_BITS) | size);
  }
  if (fitsSigned(relativeOffset, LONG_OFFSET_BITS) && size < 1 << LONG_SIZE_BITS) {
    const offsetBits = relativeOffset & ((1 << LONG_OFFSET_BITS) - 1);
    return encodeBase64Value((offsetBits << LONG_SIZE_BITS) | size);
  }
  throw new Error(`Backreference cannot encode offset ${relativeOffset} and length ${length}`);
}

function decodeBase64Value(characters: readonly string[], start: number): DecodedBackreference {
  if (characters.length - start < 4) throw new Error('Truncated backreference');

  let value = 0;
  for (let index = start; index < start + 4; index += 1) {
    const character = characters[index];
    const digit = character === undefined ? undefined : BASE64_VALUES.get(character);
    if (digit === undefined) throw new Error(`Invalid backreference character at offset ${index}`);
    value = value * 64 + digit;
  }

  const shortOffset = (value & 0x800000) !== 0;
  const offsetBits = shortOffset
    ? (value >>> SHORT_SIZE_BITS) & ((1 << SHORT_OFFSET_BITS) - 1)
    : (value >>> LONG_SIZE_BITS) & ((1 << LONG_OFFSET_BITS) - 1);
  const offsetBitCount = shortOffset ? SHORT_OFFSET_BITS : LONG_OFFSET_BITS;
  const sizeBits = shortOffset ? SHORT_SIZE_BITS : LONG_SIZE_BITS;
  const size = value & ((1 << sizeBits) - 1);
  const signBit = 1 << (offsetBitCount - 1);
  const relativeOffset = (offsetBits & signBit) === 0 ? offsetBits : offsetBits - (1 << offsetBitCount);

  return {
    offset: relativeOffset,
    length: size + MIN_REFERENCE_SIZE,
    nextIndex: start + 4,
  };
}

function encodeLiteralBlock(literal: readonly string[]): string {
  if (literal.length === 0) return '';

  const hasFormFeed = literal.includes('\f');
  if (!hasFormFeed && literal.length > FIXED_LITERAL_PREFIXES.length) {
    return `!${literal.join('')}\f`;
  }

  const blocks: string[] = [];
  for (let offset = 0; offset < literal.length; offset += FIXED_LITERAL_PREFIXES.length) {
    const fragment = literal.slice(offset, offset + FIXED_LITERAL_PREFIXES.length);
    const prefix = FIXED_LITERAL_PREFIXES[fragment.length - 1];
    if (prefix === undefined) throw new Error('Unable to encode an empty literal fragment');
    blocks.push(`${prefix}${fragment.join('')}`);
  }
  return blocks.join('');
}

function findBestBackreference(
  inputIndex: number,
  inputLength: number,
  currentOffset: number,
  currentHash: number,
  previousBackreferenceOffset: number,
  combined: readonly string[],
  offsetsByHash: ReadonlyMap<number, readonly number[]>,
): Backreference | null {
  const candidates = offsetsByHash.get(currentHash);
  if (!candidates) return null;

  const remainingInput = inputLength - inputIndex;
  const absoluteMaximum = Math.min(MAX_SHORT_REFERENCE_SIZE, remainingInput);
  let best: Backreference | null = null;

  for (const candidateOffset of candidates) {
    if (candidateOffset > currentOffset - WINDOW_SIZE) break;
    if (!matchesWindow(combined, candidateOffset, currentOffset, WINDOW_SIZE)) continue;

    const relativeOffset = candidateOffset - previousBackreferenceOffset;
    const maximumSize = maximumReferenceSize(relativeOffset);
    if (maximumSize < WINDOW_SIZE) continue;

    const maxLength = Math.min(maximumSize, currentOffset - candidateOffset, remainingInput);
    let length = WINDOW_SIZE;
    while (
      length < maxLength &&
      combined[candidateOffset + length] === combined[currentOffset + length]
    ) {
      length += 1;
    }

    if (!best || length > best.length) best = { offset: candidateOffset, length };
    if (length === absoluteMaximum) break;
  }

  return best;
}

export function compress(dictionary: string, input: string): string {
  const dictionaryCharacters = Array.from(dictionary);
  const inputCharacters = Array.from(input);
  const combined = dictionaryCharacters.concat(inputCharacters);
  const offsetsByHash = new Map<number, number[]>();

  for (const [offset, hash] of rollingHashes(combined).entries()) {
    const offsets = offsetsByHash.get(hash);
    if (offsets) offsets.push(offset);
    else offsetsByHash.set(hash, [offset]);
  }

  const inputHashes = rollingHashes(inputCharacters);
  const encoded: string[] = [];
  let literal: string[] = [];
  let previousBackreferenceOffset = 0;

  for (let inputIndex = 0; inputIndex < inputCharacters.length;) {
    const currentCharacter = inputCharacters[inputIndex];
    if (currentCharacter === undefined) throw new Error(`Missing input at offset ${inputIndex}`);

    const currentHash = inputHashes[inputIndex];
    const backreference = currentHash === undefined
      ? null
      : findBestBackreference(
          inputIndex,
          inputCharacters.length,
          dictionaryCharacters.length + inputIndex,
          currentHash,
          previousBackreferenceOffset,
          combined,
          offsetsByHash,
        );

    if (!backreference) {
      literal.push(currentCharacter);
      inputIndex += 1;
      continue;
    }

    if (literal.length > 0) {
      encoded.push(encodeLiteralBlock(literal));
      literal = [];
    }

    const relativeOffset = backreference.offset - previousBackreferenceOffset;
    encoded.push(encodeBackreference(relativeOffset, backreference.length));
    previousBackreferenceOffset = backreference.offset;
    inputIndex += backreference.length;
  }

  if (literal.length > 0) encoded.push(encodeLiteralBlock(literal));
  return encoded.join('');
}

export function decompress(dictionary: string, input: string): string {
  const encoded = Array.from(input);
  const history = Array.from(dictionary);
  const output: string[] = [];
  let previousBackreferenceOffset = 0;

  for (let index = 0; index < encoded.length;) {
    const prefix = encoded[index];
    if (prefix === undefined) throw new Error(`Missing compressed character at offset ${index}`);

    const fixedLength = FIXED_LITERAL_LENGTHS.get(prefix);
    if (fixedLength !== undefined) {
      const literalStart = index + 1;
      const literalEnd = literalStart + fixedLength;
      if (literalEnd > encoded.length) throw new Error(`Truncated fixed literal at offset ${index}`);
      for (let literalIndex = literalStart; literalIndex < literalEnd; literalIndex += 1) {
        const character = encoded[literalIndex];
        if (character === undefined) throw new Error(`Missing literal character at offset ${literalIndex}`);
        history.push(character);
        output.push(character);
      }
      index = literalEnd;
      continue;
    }

    if (prefix === '!') {
      const literalStart = index + 1;
      let literalEnd = literalStart;
      while (literalEnd < encoded.length && encoded[literalEnd] !== '\f') literalEnd += 1;
      if (literalEnd === encoded.length) throw new Error(`Unterminated variable literal at offset ${index}`);
      for (let literalIndex = literalStart; literalIndex < literalEnd; literalIndex += 1) {
        const character = encoded[literalIndex];
        if (character === undefined) throw new Error(`Missing literal character at offset ${literalIndex}`);
        history.push(character);
        output.push(character);
      }
      index = literalEnd + 1;
      continue;
    }

    const backreference = decodeBase64Value(encoded, index);
    const sourceOffset = previousBackreferenceOffset + backreference.offset;
    const currentOffset = history.length;
    if (sourceOffset < 0 || sourceOffset + backreference.length > currentOffset) {
      throw new Error(`Backreference at offset ${index} points outside prior dictionary data`);
    }

    for (let copied = 0; copied < backreference.length; copied += 1) {
      const character = history[sourceOffset + copied];
      if (character === undefined) throw new Error(`Missing backreference data at offset ${sourceOffset + copied}`);
      history.push(character);
      output.push(character);
    }

    previousBackreferenceOffset = sourceOffset;
    index = backreference.nextIndex;
  }

  return output.join('');
}
