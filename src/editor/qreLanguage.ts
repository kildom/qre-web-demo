import type * as monaco from 'monaco-editor/editor/editor.api.js';

const tokenType = {
  class: 1,
  type: 6,
  method: 14,
  label: 16,
  comment: 17,
  string: 18,
  keyword: 19,
  operator: 22,
} as const;

const legend: monaco.languages.SemanticTokensLegend = {
  tokenTypes: [
    'namespace',
    'class',
    'enum',
    'interface',
    'struct',
    'typeParameter',
    'type',
    'parameter',
    'variable',
    'property',
    'enumMember',
    'decorator',
    'event',
    'function',
    'method',
    'macro',
    'label',
    'comment',
    'string',
    'keyword',
    'number',
    'regexp',
    'operator',
  ],
  tokenModifiers: [
    'declaration',
    'definition',
    'readonly',
    'static',
    'deprecated',
    'abstract',
    'async',
    'modification',
    'documentation',
    'defaultLibrary',
  ],
};

const quantifierPattern = /^(?:lazy-|non-greedy-)?(?:optional|repeat|(?:(?:repeat-)?(?:at-)?(?:least-|most-)\d+|(?:repeat-)?\d+(?:-to-\d+)?)(?:-times?)?)$/;
const assertionKeywords = new Set([
  'word-boundary',
  'word-bound',
  'begin-of-text',
  'start-of-text',
  'end-of-text',
  'begin-of-line',
  'start-of-line',
  'end-of-line',
  'look-ahead',
  'look-behind',
  'lookahead',
  'lookbehind',
]);
const characterClassKeywords = new Set([
  'any',
  'digit',
  'white-space',
  'whitespace',
  'word-character',
  'word-char',
  'line-terminator',
  'line-term',
  'terminator',
  'term',
  'property',
  'prop',
  'nl',
  'new-line',
  'lf',
  'line-feed',
  'cr',
  'carriage-return',
  'tab',
  'tabulation',
  'null',
  'nul',
  'sp',
  'space',
  'nbsp',
]);
const qreFlags = new Set([
  '@indices',
  '@global',
  '@ignore-case',
  '@legacy',
  '@unicode',
  '@sticky',
]);

interface SemanticToken {
  offset: number;
  length: number;
  type: number;
}

class SemanticTokensBuilder {
  private readonly tokens: SemanticToken[] = [];

  add(offset: number, length: number, type: number): void {
    if (length > 0) this.tokens.push({ offset, length, type });
  }

  toUint32Array(source: string): Uint32Array {
    const lineStarts = [0];
    for (let index = 0; index < source.length; index += 1) {
      if (source[index] === '\n') lineStarts.push(index + 1);
    }

    const data: number[] = [];
    let previousLine = 0;
    let previousColumn = 0;
    let lineIndex = 0;

    for (const token of this.tokens) {
      while (
        lineIndex + 1 < lineStarts.length
        && (lineStarts[lineIndex + 1] ?? Number.POSITIVE_INFINITY) <= token.offset
      ) {
        lineIndex += 1;
      }
      const line = lineIndex;
      const column = token.offset - (lineStarts[line] ?? 0);
      data.push(
        line - previousLine,
        line === previousLine ? column - previousColumn : column,
        token.length,
        token.type,
        0,
      );
      previousLine = line;
      previousColumn = column;
    }

    return new Uint32Array(data);
  }
}

export function tokenizeQreSource(source: string): Uint32Array {
  const builder = new SemanticTokensBuilder();
  let index = 0;

  while (index < source.length) {
    if (source.startsWith('//', index)) {
      index = skipLineComment(source, index + 2);
      continue;
    }
    if (source.startsWith('/*', index)) {
      index = skipBlockComment(source, index + 2);
      continue;
    }
    if (source[index] === '"' || source[index] === "'") {
      index = skipQuotedString(source, index, source[index] ?? '"');
      continue;
    }
    if (source[index] === '`') {
      index = skipTemplateString(source, index + 1);
      continue;
    }

    const templateStart = findQreTemplateStart(source, index);
    if (templateStart !== undefined) {
      index = tokenizeQreTemplate(source, templateStart, builder);
      continue;
    }
    index += 1;
  }

  return builder.toUint32Array(source);
}

export function setupQreSyntax(monacoModule: typeof monaco): { dispose(): void } {
  const provider = createSemanticTokensProvider();
  const registrations = ['javascript', 'typescript'].map((language) =>
    monacoModule.languages.registerDocumentSemanticTokensProvider(language, provider),
  );
  let disposed = false;

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      registrations.forEach((registration) => registration.dispose());
    },
  };
}

function createSemanticTokensProvider(): monaco.languages.DocumentSemanticTokensProvider {
  return {
    getLegend: () => legend,
    provideDocumentSemanticTokens(model) {
      return { data: tokenizeQreSource(model.getValue()) };
    },
    releaseDocumentSemanticTokens() {},
  };
}

function findQreTemplateStart(source: string, index: number): number | undefined {
  if (!source.startsWith('qre', index) || /[\w$]/.test(source[index - 1] ?? '')) {
    return undefined;
  }

  const tag = /^qre(?:\s*\.\s*[A-Za-z_$][\w$]*)*\s*/.exec(source.slice(index));
  if (!tag || source[index + tag[0].length] !== '`') return undefined;
  return index + tag[0].length + 1;
}

function tokenizeQreTemplate(
  source: string,
  start: number,
  builder: SemanticTokensBuilder,
): number {
  let index = start;
  let unicodeSets = false;
  let flagsAllowed = true;

  while (index < source.length) {
    const character = source[index] ?? '';
    if (character === '`' && !isEscaped(source, index)) return index + 1;
    if (/\s/.test(character)) {
      index += 1;
      continue;
    }
    if (source.startsWith('${', index)) {
      const interpolationEnd = skipInterpolation(source, index + 2);
      if (interpolationEnd === undefined) return source.length;
      builder.add(interpolationEnd, 1, tokenType.class);
      index = interpolationEnd + 1;
      continue;
    }
    if (source.startsWith('//', index)) {
      const end = skipLineComment(source, index + 2);
      builder.add(index, end - index, tokenType.comment);
      index = end;
      continue;
    }
    if (source.startsWith('/*', index)) {
      const end = skipBlockComment(source, index + 2);
      builder.add(index, end - index, tokenType.comment);
      index = end;
      continue;
    }
    if (character === '"' || character === "'") {
      const end = skipQreString(source, index, character);
      builder.add(index, end - index, tokenType.string);
      index = end;
      flagsAllowed = false;
      continue;
    }
    if (character === '[') {
      const end = findCharacterClassEnd(source, index, unicodeSets);
      builder.add(index, end - index, tokenType.method);
      index = end;
      flagsAllowed = false;
      continue;
    }

    const flag = /^@(?:indices|global|ignore-case|legacy|unicode|sticky)(?=[\s,;]|$)/.exec(
      source.slice(index),
    )?.[0];
    if (flag && qreFlags.has(flag)) {
      builder.add(index, flag.length, tokenType.type);
      if (flagsAllowed && flag === '@unicode') unicodeSets = true;
      index += flag.length;
      continue;
    }

    const reference = /^`[A-Z]{3,}\d+\}/.exec(source.slice(index))?.[0];
    if (reference) {
      builder.add(index, reference.length, tokenType.label);
      index += reference.length;
      flagsAllowed = false;
      continue;
    }

    const label = /^(?:[A-Za-z_]\w*|[1-9]\d*):/.exec(source.slice(index))?.[0];
    if (label) {
      builder.add(index, label.length, tokenType.label);
      index += label.length;
      flagsAllowed = false;
      continue;
    }

    if ('{}(),;'.includes(character)) {
      builder.add(index, 1, tokenType.operator);
      index += 1;
      if (character === ',' || character === ';') continue;
      flagsAllowed = false;
      continue;
    }

    const keyword = /^[A-Za-z0-9\u2011\\-]+/u.exec(source.slice(index))?.[0];
    if (keyword) {
      const normalized = keyword.toLowerCase().replace(/\u2011/g, '-');
      if (quantifierPattern.test(normalized) || ['or', 'not', 'match'].includes(normalized)) {
        builder.add(index, keyword.length, tokenType.keyword);
      } else if (characterClassKeywords.has(normalized)) {
        builder.add(index, keyword.length, tokenType.method);
      } else if (
        assertionKeywords.has(normalized)
        || /^(?:(?:negative|neg)-)?look-?(?:ahead|behind)$/.test(normalized)
      ) {
        builder.add(index, keyword.length, tokenType.type);
      } else {
        builder.add(index, keyword.length, tokenType.comment);
      }
      index += keyword.length;
      flagsAllowed = false;
      continue;
    }

    flagsAllowed = false;
    index += 1;
  }

  return source.length;
}

function skipLineComment(source: string, start: number): number {
  const newline = source.indexOf('\n', start);
  return newline < 0 ? source.length : newline;
}

function skipBlockComment(source: string, start: number): number {
  const end = source.indexOf('*/', start);
  return end < 0 ? source.length : end + 2;
}

function skipQuotedString(source: string, start: number, quote: string): number {
  let index = start + 1;
  while (index < source.length) {
    if (source[index] === '\\') {
      index += 2;
    } else if (source[index] === quote) {
      return index + 1;
    } else if (source[index] === '\n' || source[index] === '\r') {
      return index;
    } else {
      index += 1;
    }
  }
  return source.length;
}

function skipQreString(source: string, start: number, quote: string): number {
  let index = start + 1;
  while (index < source.length) {
    if (source[index] === '\\') {
      index += 2;
    } else if (source[index] === quote) {
      return index + 1;
    } else {
      index += 1;
    }
  }
  return source.length;
}

function skipTemplateString(source: string, start: number): number {
  let index = start;
  while (index < source.length) {
    if (source[index] === '\\') {
      index += 2;
    } else if (source[index] === '`') {
      return index + 1;
    } else {
      index += 1;
    }
  }
  return source.length;
}

function findCharacterClassEnd(source: string, start: number, unicodeSets: boolean): number {
  let depth = 1;
  let index = start + 1;

  while (index < source.length) {
    if (source[index] === '\\') {
      index += 2;
      continue;
    }
    if (unicodeSets && source[index] === '[') depth += 1;
    if (source[index] === ']') {
      depth -= 1;
      if (depth === 0) return index + 1;
    }
    index += 1;
  }

  return source.length;
}

function skipInterpolation(source: string, start: number): number | undefined {
  let depth = 1;
  let index = start;

  while (index < source.length) {
    if (source.startsWith('//', index)) {
      index = skipLineComment(source, index + 2);
    } else if (source.startsWith('/*', index)) {
      index = skipBlockComment(source, index + 2);
    } else if (source[index] === '"' || source[index] === "'") {
      index = skipQuotedString(source, index, source[index] ?? '"');
    } else if (source[index] === '`') {
      index = skipTemplateString(source, index + 1);
    } else if (source[index] === '{') {
      depth += 1;
      index += 1;
    } else if (source[index] === '}') {
      depth -= 1;
      if (depth === 0) return index;
      index += 1;
    } else {
      index += 1;
    }
  }

  return undefined;
}

function isEscaped(source: string, index: number): boolean {
  let backslashes = 0;
  for (let cursor = index - 1; cursor >= 0 && source[cursor] === '\\'; cursor -= 1) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
}
