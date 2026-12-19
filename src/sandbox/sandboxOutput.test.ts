import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearOutput, setStatus, showHTML } from './sandboxOutput.ts';

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('sandbox output status', () => {
  it('renders the running animation and the required completion states', () => {
    setStatus({ state: 'running' });
    const status = document.querySelector<HTMLDivElement>('.qre-console-status');

    expect(status?.dataset.state).toBe('running');
    expect([...status!.querySelectorAll('.qre-console-status-pulse span')].map((frame) => frame.textContent))
      .toEqual(['◐', '◓', '◑', '◒']);
    expect(status?.textContent).toContain('Running...');

    setStatus({ state: 'done', durationMs: 3.24 });
    expect(status?.dataset.state).toBe('done');
    expect(status?.textContent).toBe('✔ Done in 3.2 ms');

    setStatus({ state: 'terminated' });
    expect(status?.dataset.state).toBe('terminated');
    expect(status?.textContent).toBe('⚠️ Terminated. The code takes to long to execute.');
  });

  it('keeps status below logs and preserves it when logs are cleared', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    setStatus({ state: 'running' });
    await showHTML('<div class="entry">log</div>');

    const output = document.querySelector('.qre-console-output');
    const status = document.querySelector('.qre-console-status');
    expect(output?.nextElementSibling).toBe(status);

    clearOutput();
    expect(document.querySelector('.qre-console-output')).toBeNull();
    expect(document.querySelector('.qre-console-status')).toBe(status);
  });
});
