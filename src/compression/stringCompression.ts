import { deflateSync, inflateSync } from 'fflate';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const BASE64_CHUNK_SIZE = 0x6000;

const dictVer2 = [
  'JSON.stringify(.parse( RegExp(.input(.lastMatch(.lastParen(.leftContext(.rightContext(.compile(.exec(.test(.toString(.replace(.match(.matchAll(;',
  '                                // `;', '', '    ', '', 'console.log(', '', 'const ', '', 'let undefined ', '', 'var ', '', 'if (', '', 'for (',
  '', 'while (', '', 'switch (    case of in instanceof new true false do {', '    this. break;', ' return    } else {', '        } or {',
  '        ) {', '        }', ');', '', '`;', '', "';", '', '";', '', '/* */', '', '// = + - * / || && += -= *= ++;', ' --;',
  ' == === !== != >= <= < > ?? & | ~ ^ << >> >>> ... ', "import qre from 'qre';", '', 'import qre from "qre";', '',
  ' = qre`.indices`.global`.ignoreCase`.legacy`.unicode`.sticky`.cache`optional begin-of-text; end-of-text; begin-of-line; end-of-line; word-boundary; repeat at-least-1 at-most-times -to- not new-line; line-feed; carriage-return; tabulation; null; space; any; digit; white-space; whitespace; word-character; line-terminator; prop< property< lookahead look-ahead lookbehind look-behind group "${}" \'${}\' ${ ',
];

// Keep the old worker's QRE dictionary so previously compressed strings remain readable.
const compressionDictionaries: Record<2 | 3, Uint8Array> = {
  2: encoder.encode(JSON.stringify(dictVer2.join('\n'))),
  3: encoder.encode([
    ...dictVer2,
    ' // = + - * / || && += -= *= ++;', ' == === !== != >= => <= < > ?? & | ~ ^ << >> >>> `{ ... " , ";', '', 'import qre from \'qre\';',
    '', '// Quick Regular Expression', '', 'import qre from "qre";', '.split(', '', ' = "Hello World!!!";', ' = qre.cached`', ' = qre.lazy`',
    ' = require(', '        const number = qre`', '            optional [];', '            } or {', '            }', '        `;',
    '            repeat digit;', '            repeat whitespace;', '            repeat ("");', '        console.log(\'\');', '        let text.match(',
    '        const text.replace(', '        for (let of .toString() {', '        while (.groups', '        @indices;', '        @global;',
    '        @ignore-case;', '        @legacy;', '        @unicode;', '        @sticky;', '        return;', '        [^0-9a-fA-F]',
    '        [^0-9a-zA-Z]', 'sampleText myRegExp Pattern', '        at-least-1', '        at-least-2', '        at-most-2', '        2-times',
    '        end-of-text;', '        end-of-line;', '        begin-of-text;', '        end-of-text;', '        word-char;',
    '        negative-lookbehind { negative-lookahead { negative-lookbehind ( negative-lookahead ( ',
    'text.split(', '    ', ' -to- Array JSON First Second result = input = await `.test(', '',
  ].join('\n')),
};

export async function compress(value: string): Promise<string> {
  const compressed = deflateSync(encoder.encode(value), {
    level: 9,
    dictionary: compressionDictionaries[3],
    mem: 7,
  });
  return encodeBase64(compressed);
}

export async function decompress(value: string, version: 2 | 3 = 3): Promise<string> {
  const compressed = decodeBase64(value);
  return decoder.decode(inflateSync(compressed, { dictionary: compressionDictionaries[version] }));
}

function encodeBase64(bytes: Uint8Array): string {
  if (typeof bytes.toBase64 === 'function') {
    return bytes.toBase64();
  }

  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += BASE64_CHUNK_SIZE) {
    const chunk = bytes.subarray(offset, offset + BASE64_CHUNK_SIZE);
    chunks.push(btoa(String.fromCharCode(...chunk)));
  }
  return chunks.join('');
}

function decodeBase64(value: string): Uint8Array {
  if (typeof Uint8Array.fromBase64 === 'function') {
    return Uint8Array.fromBase64(value);
  }

  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}
