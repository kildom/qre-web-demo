import { defaultConsole, VirtualConsole, type LogEntry } from '@steve02081504/virtual-console/browser';
import { replaceKnownBlobUrlsInHTML } from './blobUrlFileName.ts';

// The browser entry installs a global proxy; this wrapper only needs instance APIs.
globalThis.console = defaultConsole.baseConsole;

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
  const virtualConsole = new VirtualConsole({ realConsoleOutput: false });
  virtualConsole.error(error);
  const entry = virtualConsole.outputEntries[0];
  if (!entry) throw new Error('Virtual console did not record the error.');
  return renderEntryHTML(entry);
}

export function createConsoleWrapper(showHTML: ShowHTML, clearOutput: () => Promise<void>): FakeConsole {
  const virtualConsole = new VirtualConsole({ realConsoleOutput: false });
  virtualConsole.addLogEntryListener((entry) => {
    void showHTML(renderEntryHTML(entry)).catch(reportOutputError);
  });
  virtualConsole.addClearListener(() => {
    void clearOutput().catch(reportOutputError);
  });

  virtualConsole.assert = (...args: Parameters<Console['assert']>) => recordPassthrough(virtualConsole, 'assert', args);
  virtualConsole.count = (...args: Parameters<Console['count']>) => recordPassthrough(virtualConsole, 'count', args);
  virtualConsole.countReset = (...args: Parameters<Console['countReset']>) => recordPassthrough(virtualConsole, 'countReset', args);
  virtualConsole.group = (...args: Parameters<Console['group']>) => recordPassthrough(virtualConsole, 'group', args);
  virtualConsole.groupCollapsed = (...args: Parameters<Console['groupCollapsed']>) => recordPassthrough(virtualConsole, 'groupCollapsed', args);
  virtualConsole.groupEnd = (...args: Parameters<Console['groupEnd']>) => recordPassthrough(virtualConsole, 'groupEnd', args);
  virtualConsole.table = (...args: Parameters<Console['table']>) => recordPassthrough(virtualConsole, 'table', args);
  virtualConsole.time = (...args: Parameters<Console['time']>) => recordPassthrough(virtualConsole, 'time', args);
  virtualConsole.timeEnd = (...args: Parameters<Console['timeEnd']>) => recordPassthrough(virtualConsole, 'timeEnd', args);
  virtualConsole.timeLog = (...args: Parameters<Console['timeLog']>) => recordPassthrough(virtualConsole, 'timeLog', args);

  return virtualConsole;
}

function renderEntryHTML(entry: LogEntry): string {
  const severityClass = entry.level === 'error' || entry.method === 'assert'
    ? ' qre-console-error'
    : entry.level === 'warn'
      ? ' qre-console-warn'
      : '';
  return replaceKnownBlobUrlsInHTML(
    `<div class="qre-console-entry${severityClass}"><pre>${entry.toHtml()}</pre></div>`,
  );
}

function reportOutputError(error: unknown): void {
  console.error('Failed to render console output in the sandbox frame.', error);
}

function recordPassthrough(virtualConsole: VirtualConsole, method: string, args: readonly unknown[]): void {
  virtualConsole.writeAs(method, ...args);
}
