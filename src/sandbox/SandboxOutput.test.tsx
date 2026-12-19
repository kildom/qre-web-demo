import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SandboxOutput from './SandboxOutput.tsx';

const sandbox = vi.hoisted(() => ({
  initializeSandbox: vi.fn(async () => {}),
  reloadSandbox: vi.fn(async () => {}),
  terminateSandbox: vi.fn(async () => {}),
  run: vi.fn(async (_code: string, _fileName: string) => {}),
}));

vi.mock('./sandboxClient.ts', () => sandbox);

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('SandboxOutput', () => {
  it('initializes the iframe and runs enabled source after a short debounce', async () => {
    const { rerender } = render(<SandboxOutput code="const first = true;" enabled fileId="file-1" fileName="first.js" />);

    await waitFor(() => expect(sandbox.run).toHaveBeenCalledWith('const first = true;', 'first.js'));
    rerender(<SandboxOutput code="const second = true;" enabled fileId="file-1" fileName="first.js" />);
    await waitFor(() => expect(sandbox.run).toHaveBeenLastCalledWith('const second = true;', 'first.js'));
    expect(sandbox.reloadSandbox).not.toHaveBeenCalled();

    rerender(<SandboxOutput code="const second = true;" enabled fileId="file-1" fileName="renamed.js" />);
    await waitFor(() => expect(sandbox.run).toHaveBeenLastCalledWith('const second = true;', 'renamed.js'));
    expect(sandbox.reloadSandbox).not.toHaveBeenCalled();

    rerender(<SandboxOutput code="const second = true;" enabled fileId="file-2" fileName="renamed.js" />);
    await waitFor(() => expect(sandbox.run).toHaveBeenCalledTimes(4));
    expect(sandbox.reloadSandbox).toHaveBeenCalledOnce();
    expect(sandbox.reloadSandbox.mock.invocationCallOrder[0]).toBeLessThan(
      sandbox.run.mock.invocationCallOrder[3]!,
    );
    expect(sandbox.initializeSandbox).toHaveBeenCalledOnce();
  });

  it('does not run code until the file is ready', async () => {
    render(<SandboxOutput code="const value = 1;" enabled={false} fileId="value" fileName="value.js" />);
    await waitFor(() => expect(sandbox.initializeSandbox).toHaveBeenCalledOnce());
    expect(sandbox.run).not.toHaveBeenCalled();
  });

  it('reloads a timed-out run and executes only the latest queued code', async () => {
    vi.useFakeTimers();
    let finishLatestRun!: () => void;
    const latestRun = new Promise<void>((resolve) => {
      finishLatestRun = resolve;
    });
    sandbox.run
      .mockImplementationOnce(() => new Promise<void>(() => {}))
      .mockImplementationOnce(() => latestRun);

    const { rerender } = render(<SandboxOutput code="first version" enabled fileId="first" fileName="first.js" />);
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(sandbox.run).toHaveBeenCalledExactlyOnceWith('first version', 'first.js');

    rerender(<SandboxOutput code="intermediate version" enabled fileId="intermediate" fileName="intermediate.js" />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(150);
    });
    rerender(<SandboxOutput code="latest version" enabled fileId="latest" fileName="latest.js" />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(sandbox.run).toHaveBeenCalledExactlyOnceWith('first version', 'first.js');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_649);
    });
    expect(sandbox.reloadSandbox).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(sandbox.reloadSandbox).toHaveBeenCalledOnce();
    expect(sandbox.terminateSandbox).not.toHaveBeenCalled();
    expect(sandbox.run).toHaveBeenNthCalledWith(2, 'latest version', 'latest.js');
    expect(sandbox.run).toHaveBeenCalledTimes(2);
    expect(document.querySelector('[role="alert"]')).toBeNull();

    await act(async () => {
      finishLatestRun();
      await latestRun;
    });
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  it('terminates without reloading when no new source is queued, then reloads before a later run', async () => {
    vi.useFakeTimers();
    sandbox.run.mockImplementationOnce(() => new Promise<void>(() => {}));

    const { rerender } = render(<SandboxOutput code="stuck version" enabled fileId="stuck" fileName="stuck.js" />);
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });

    expect(sandbox.terminateSandbox).toHaveBeenCalledOnce();
    expect(sandbox.reloadSandbox).not.toHaveBeenCalled();
    expect(sandbox.run).toHaveBeenCalledOnce();

    rerender(<SandboxOutput code="later version" enabled fileId="later" fileName="later.js" />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });

    expect(sandbox.reloadSandbox).toHaveBeenCalledOnce();
    expect(sandbox.run).toHaveBeenNthCalledWith(2, 'later version', 'later.js');
    expect(sandbox.reloadSandbox.mock.invocationCallOrder[0]).toBeLessThan(
      sandbox.run.mock.invocationCallOrder[1]!,
    );
  });
});
