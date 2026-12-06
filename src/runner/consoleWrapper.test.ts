import { afterEach, describe, expect, it, vi } from 'vitest';
import { createConsoleWrapper, renderErrorHTML } from './consoleWrapper.ts';

describe('console wrapper', () => {
  afterEach(() => vi.restoreAllMocks());

  it('calls the original console method before forwarding escaped HTML', () => {
    const calls: string[] = [];
    vi.spyOn(console, 'log').mockImplementation(() => calls.push('console'));
    const showHTML = vi.fn(async () => {
      calls.push('frame');
    });
    const fakeConsole = createConsoleWrapper(showHTML);

    fakeConsole.log('<img src=x onerror="alert(1)">');

    expect(calls).toEqual(['console', 'frame']);
    expect(showHTML).toHaveBeenCalledWith(
      '<div class="qre-console-entry qre-console-log"><span class="qre-console-method">log</span><pre>&lt;img src=x onerror=&quot;alert(1)&quot;&gt;</pre></div>',
    );
    expect(fakeConsole.error).toBeTypeOf('function');
    expect(fakeConsole.table).toBeTypeOf('function');
  });

  it('renders exception details safely, including the stack when available', () => {
    const error = new Error('<failure>');
    const html = renderErrorHTML(error);

    expect(html).toContain('&lt;failure&gt;');
    expect(html).toContain('at ');
    expect(html).toContain('qre-console-error');
  });
});
