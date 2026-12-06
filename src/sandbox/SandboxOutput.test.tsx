import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SandboxOutput from './SandboxOutput.tsx';

const sandbox = vi.hoisted(() => ({
  initializeSandbox: vi.fn(async () => {}),
  run: vi.fn(async (_code: string) => {}),
}));

vi.mock('./sandboxClient.ts', () => sandbox);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('SandboxOutput', () => {
  it('initializes the iframe and runs enabled source after a short debounce', async () => {
    const { rerender } = render(<SandboxOutput code="const first = true;" enabled />);

    await waitFor(() => expect(sandbox.run).toHaveBeenCalledWith('const first = true;'));
    rerender(<SandboxOutput code="const second = true;" enabled />);
    await waitFor(() => expect(sandbox.run).toHaveBeenLastCalledWith('const second = true;'));
    expect(sandbox.initializeSandbox).toHaveBeenCalledOnce();
  });

  it('does not run code until the file is ready', async () => {
    render(<SandboxOutput code="const value = 1;" enabled={false} />);
    await waitFor(() => expect(sandbox.initializeSandbox).toHaveBeenCalledOnce());
    expect(sandbox.run).not.toHaveBeenCalled();
  });
});
