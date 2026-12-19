import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerBlobUrlFileName } from './blobUrlFileName.ts';
import { createConsoleWrapper, renderErrorHTML } from './consoleWrapper.ts';

describe('console wrapper', () => {
  afterEach(() => vi.restoreAllMocks());

  it('renders escaped virtual-console entries without forwarding them to the browser console', () => {
    const nativeLog = vi.spyOn(console, 'log').mockImplementation(() => {});
    const showHTML = vi.fn(async (_htmlFragment: string) => {});
    const clearOutput = vi.fn(async () => {});
    const fakeConsole = createConsoleWrapper(showHTML, clearOutput);

    fakeConsole.log('<img src=x onerror="alert(1)">');

    expect(nativeLog).not.toHaveBeenCalled();
    expect(showHTML).toHaveBeenCalledOnce();
    expect(showHTML.mock.calls[0]?.[0]).not.toContain('qre-console-method');
    expect(showHTML.mock.calls[0]?.[0]).toContain('&lt;img');
    expect(showHTML.mock.calls[0]?.[0]).not.toContain('<img');
    expect(showHTML.mock.calls[0]?.[0]).not.toMatch(/qre-console-(?:warn|error)/);
    expect(fakeConsole.error).toBeTypeOf('function');
    expect(fakeConsole.table).toBeTypeOf('function');

    fakeConsole.table({ value: '<unsafe>' });
    expect(showHTML.mock.calls[1]?.[0]).toContain('&lt;unsafe&gt;');

    fakeConsole.warn('warning');
    expect(showHTML.mock.calls[2]?.[0]).toContain('qre-console-warn');
    expect(showHTML.mock.calls[2]?.[0]).toContain('warning');

    fakeConsole.error('failure');
    expect(showHTML.mock.calls[3]?.[0]).toContain('qre-console-error');
    expect(showHTML.mock.calls[3]?.[0]).toContain('failure');

    fakeConsole.assert(false, 'assertion failed');
    expect(showHTML.mock.calls[4]?.[0]).toContain('qre-console-error');

    fakeConsole.clear();
    expect(clearOutput).toHaveBeenCalledOnce();
  });

  it('renders exception details through the virtual console', () => {
    const error = new Error('<failure>');
    const html = renderErrorHTML(error);

    expect(html).toContain('&lt;failure&gt;');
    expect(html).toContain('qre-console-error');
  });

  it('replaces known blob URLs in console entries and exception stacks', () => {
    const blobUrl = 'blob:null/console-wrapper-test';
    registerBlobUrlFileName(blobUrl, 'example.js');
    const showHTML = vi.fn(async (_htmlFragment: string) => {});
    const fakeConsole = createConsoleWrapper(showHTML, vi.fn(async () => {}));

    fakeConsole.log(blobUrl);
    const logHTML = showHTML.mock.calls[0]?.[0];
    expect(logHTML).toContain('example.js');
    expect(logHTML).not.toContain(blobUrl);

    const error = new Error('execution failed');
    error.stack = `Error: execution failed\n    at ${blobUrl}:1:2`;
    const errorHTML = renderErrorHTML(error);
    expect(errorHTML).toContain('example.js');
    expect(errorHTML).not.toContain(blobUrl);
  });
});
