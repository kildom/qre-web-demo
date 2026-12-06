export type ShowHTML = (htmlFragment: string) => Promise<void>;

type ConsoleMethod =
  | 'assert'
  | 'clear'
  | 'count'
  | 'countReset'
  | 'debug'
  | 'dir'
  | 'dirxml'
  | 'error'
  | 'group'
  | 'groupCollapsed'
  | 'groupEnd'
  | 'info'
  | 'log'
  | 'table'
  | 'time'
  | 'timeEnd'
  | 'timeLog'
  | 'trace'
  | 'warn';

export type FakeConsole = Pick<Console, ConsoleMethod>;

export function renderErrorHTML(error: unknown): string {
  const message = error instanceof Error
    ? error.stack ?? `${error.name}: ${error.message}`
    : formatArgument(error);
  return createConsoleEntry('error', [message]);
}

export function createConsoleWrapper(showHTML: ShowHTML, originalConsole: Console = console): FakeConsole {
  const wrap = (method: ConsoleMethod) => (...args: unknown[]): void => {
    Reflect.apply(originalConsole[method], originalConsole, args);
    const htmlFragment = createConsoleEntry(method, args);
    void showHTML(htmlFragment).catch((error: unknown) => {
      Reflect.apply(originalConsole.error, originalConsole, ['Failed to render console output in the sandbox frame.', error]);
    });
  };

  return {
    assert: wrap('assert'),
    clear: wrap('clear'),
    count: wrap('count'),
    countReset: wrap('countReset'),
    debug: wrap('debug'),
    dir: wrap('dir'),
    dirxml: wrap('dirxml'),
    error: wrap('error'),
    group: wrap('group'),
    groupCollapsed: wrap('groupCollapsed'),
    groupEnd: wrap('groupEnd'),
    info: wrap('info'),
    log: wrap('log'),
    table: wrap('table'),
    time: wrap('time'),
    timeEnd: wrap('timeEnd'),
    timeLog: wrap('timeLog'),
    trace: wrap('trace'),
    warn: wrap('warn'),
  };
}

function createConsoleEntry(method: ConsoleMethod, args: readonly unknown[]): string {
  const message = args.map(formatArgument).join(' ');
  return `<div class="qre-console-entry qre-console-${method}"><span class="qre-console-method">${method}</span><pre>${escapeHTML(message)}</pre></div>`;
}

function formatArgument(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.stack ?? value.message;

  try {
    return JSON.stringify(value, null, 2) ?? safeString(value);
  } catch {
    return safeString(value);
  }
}

function safeString(value: unknown): string {
  try {
    return String(value);
  } catch {
    return '[Unprintable value]';
  }
}

function escapeHTML(text: string): string {
  return text.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      case "'": return '&#39;';
      default: return character;
    }
  });
}
