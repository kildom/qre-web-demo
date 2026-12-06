import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const compression = vi.hoisted(() => ({
  compress: vi.fn(async (value: string) => `compressed:${value}`),
  decompress: vi.fn(async (value: string) => value),
}));

vi.mock('../worker/helperWorkerClient.ts', () => compression);

import { initialize, share, update, type SharedFileResult } from './fileSharing.ts';

describe('file sharing', () => {
  let stopSharing: (() => void) | undefined;

  beforeEach(() => {
    compression.compress.mockReset();
    compression.compress.mockImplementation(async (value) => `compressed:${value}`);
    compression.decompress.mockReset();
    compression.decompress.mockImplementation(async (value) => value);
    window.history.replaceState(null, '', '/');
  });

  afterEach(() => {
    stopSharing?.();
    stopSharing = undefined;
    vi.restoreAllMocks();
  });

  it('compresses name and content into a versioned fragment and replaces history', async () => {
    const replaceState = vi.spyOn(window.history, 'replaceState');
    compression.compress.mockResolvedValue('YWJjZA==');
    stopSharing = initialize(vi.fn());

    update('example.js', 'const value = 1;');

    await vi.waitFor(() => expect(window.location.hash).toBe('#3YWJjZA=='));
    expect(compression.compress).toHaveBeenCalledWith('example.js\0const value = 1;');
    expect(replaceState).toHaveBeenCalledOnce();
  });

  it('replaces null-containing names with an empty name', async () => {
    stopSharing = initialize(vi.fn());

    update('invalid\0name.js', 'content');

    await vi.waitFor(() => expect(compression.compress).toHaveBeenCalledWith('\0content'));
  });

  it('keeps only the last update made during compression', async () => {
    const resolveFirst = deferred<string>();
    compression.compress
      .mockReturnValueOnce(resolveFirst.promise)
      .mockImplementationOnce(async (value) => `compressed:${value}`);
    stopSharing = initialize(vi.fn());

    update('first.js', 'first');
    update('second.js', 'second');
    update('last.js', 'last');
    resolveFirst.resolve('first-compressed');

    await vi.waitFor(() => expect(window.location.hash).toBe('#3compressed:last.js%00last'));
    expect(compression.compress.mock.calls.map(([value]) => value)).toEqual([
      'first.js\0first',
      'last.js\0last',
    ]);
  });

  it('discards compression after an address-bar change and loads the shared file', async () => {
    const resolveCompression = deferred<string>();
    compression.compress.mockReturnValue(resolveCompression.promise);
    compression.decompress.mockResolvedValue('shared.js\0shared content');
    const onSharedFile = vi.fn<(result: SharedFileResult) => void>();
    stopSharing = initialize(onSharedFile);
    update('local.js', 'local');

    setHashWithoutEvent('#3shared-payload');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await vi.waitFor(() => expect(onSharedFile).toHaveBeenCalledWith({
      status: 'success', name: 'shared.js', content: 'shared content',
    }));

    resolveCompression.resolve('stale-compression');
    await Promise.resolve();
    expect(window.location.hash).toBe('#3shared-payload');
  });

  it('queues address changes while decompressing and ignores updates in that state', async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    compression.decompress.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const onSharedFile = vi.fn<(result: SharedFileResult) => void>();
    stopSharing = initialize(onSharedFile);

    setHashWithoutEvent('#3first');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    update('ignored.js', 'ignored');
    setHashWithoutEvent('#3second');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(compression.decompress).toHaveBeenCalledTimes(1);

    first.resolve('first.js\0first content');
    await vi.waitFor(() => expect(compression.decompress).toHaveBeenCalledTimes(2));
    second.resolve('second.js\0second content');

    await vi.waitFor(() => expect(onSharedFile.mock.calls.map(([result]) => result)).toEqual([
      { status: 'success', name: 'first.js', content: 'first content' },
      { status: 'success', name: 'second.js', content: 'second content' },
    ]));
    expect(compression.compress).not.toHaveBeenCalled();
  });

  it('reports unsupported versions and malformed payloads through the callback', async () => {
    const onSharedFile = vi.fn<(result: SharedFileResult) => void>();
    stopSharing = initialize(onSharedFile);

    setHashWithoutEvent('#1payload');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await vi.waitFor(() => expect(onSharedFile).toHaveBeenLastCalledWith({
      status: 'failed', message: 'Unsupported version of shared link was provided.',
    }));
    expect(compression.decompress).not.toHaveBeenCalled();

    setHashWithoutEvent('#3payload');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await vi.waitFor(() => expect(onSharedFile).toHaveBeenLastCalledWith({
      status: 'failed', message: 'The shared file data is invalid.',
    }));
  });

  it('decodes version 2 links with the legacy dictionary', async () => {
    const onSharedFile = vi.fn<(result: SharedFileResult) => void>();
    compression.decompress.mockResolvedValue('legacy.js\0const value = true;');
    stopSharing = initialize(onSharedFile);

    setHashWithoutEvent('#2legacy-v2');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await vi.waitFor(() => expect(onSharedFile).toHaveBeenLastCalledWith({
      status: 'success', name: 'legacy.js', content: 'const value = true;',
    }));
    expect(compression.decompress).toHaveBeenLastCalledWith('legacy-v2', 2);
  });

  it('copies the current URL to the clipboard', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });

    await share();

    expect(writeText).toHaveBeenCalledWith(window.location.href);
  });
});

function setHashWithoutEvent(hash: string): void {
  const url = new URL(window.location.href);
  url.hash = hash;
  window.history.replaceState(window.history.state, '', url);
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}
