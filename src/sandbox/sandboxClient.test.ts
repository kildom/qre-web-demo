import { waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MessageRpc } from '../rpc/messageRpc.ts';
import { initializeSandbox, reloadSandbox, run, terminateSandbox } from './sandboxClient.ts';

describe('sandbox iframe lifecycle', () => {
  let createdBlobs: Blob[];
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
  let createObjectUrlMock: ReturnType<typeof vi.fn<typeof URL.createObjectURL>>;
  let revokeObjectUrlMock: ReturnType<typeof vi.fn<typeof URL.revokeObjectURL>>;
  let originalCreateObjectUrl: PropertyDescriptor | undefined;
  let originalRevokeObjectUrl: PropertyDescriptor | undefined;
  let originalIframeSrc: PropertyDescriptor | undefined;

  beforeEach(() => {
    createdBlobs = [];
    originalCreateObjectUrl = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    originalRevokeObjectUrl = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    originalIframeSrc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'src');

    createObjectUrlMock = vi.fn((blob: Blob | MediaSource) => {
      if (blob instanceof Blob) {
        createdBlobs.push(blob);
      }
      return `blob:sandbox/${createdBlobs.length}`;
    });
    revokeObjectUrlMock = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectUrlMock });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectUrlMock });
    Object.defineProperty(HTMLIFrameElement.prototype, 'src', {
      configurable: true,
      get(this: HTMLIFrameElement) {
        return this.getAttribute('src') ?? '';
      },
      set(this: HTMLIFrameElement, value: string) {
        this.setAttribute('src', value);
        queueMicrotask(() => this.dispatchEvent(new Event('load')));
      },
    });

    fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const content = url.endsWith('/frame.html')
        ? '<!doctype html><html><head><style>.frame-style { color: blue; }</style></head><body><script type="module">console.log(`$`, "$&", "$`");</script></body></html>'
        : '';
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        text: async () => content,
      } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    restoreProperty(URL, 'createObjectURL', originalCreateObjectUrl);
    restoreProperty(URL, 'revokeObjectURL', originalRevokeObjectUrl);
    restoreProperty(HTMLIFrameElement.prototype, 'src', originalIframeSrc);
  });

  it('loads one standalone frame document and reuses its blob while reloading RPC', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const initializeRpcSpy = vi.spyOn(MessageRpc.prototype, 'init');
    const runRpcSpy = vi.spyOn(MessageRpc.prototype, 'call').mockResolvedValue(undefined);
    await initializeSandbox(host);
    const firstIframe = host.querySelector('iframe');
    const originalFrameUrl = firstIframe?.getAttribute('src');

    expect(firstIframe?.getAttribute('sandbox')).toBe('allow-scripts');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await readBlobText(createdBlobs[0]!)).toContain('console.log(`$`, "$&", "$`");');
    expect(await readBlobText(createdBlobs[0]!)).toContain('.frame-style { color: blue; }');

    await run('const value = 1;', 'value.js');
    expect(runRpcSpy).toHaveBeenCalledWith('run', 'const value = 1;', 'value.js');
    await terminateSandbox();
    expect(runRpcSpy).toHaveBeenCalledWith('terminate');
    await waitFor(() => expect(initializeRpcSpy).toHaveBeenCalledTimes(1));
    const firstRpc = initializeRpcSpy.mock.contexts[0];

    await reloadSandbox();

    await waitFor(() => expect(initializeRpcSpy).toHaveBeenCalledTimes(2));
    expect(await readBlobText(createdBlobs[1]!)).toContain('background:#1e1e1e');
    const reloadedIframe = host.querySelector('iframe');
    expect(reloadedIframe).not.toBe(firstIframe);
    expect(reloadedIframe?.getAttribute('src')).toBe(originalFrameUrl);
    expect(initializeRpcSpy.mock.contexts[1]).not.toBe(firstRpc);

    await reloadSandbox();

    await waitFor(() => expect(initializeRpcSpy).toHaveBeenCalledTimes(3));
    const reloadedAgainIframe = host.querySelector('iframe');
    expect(reloadedAgainIframe).not.toBe(reloadedIframe);
    expect(reloadedAgainIframe?.getAttribute('src')).toBe(originalFrameUrl);
    expect(createObjectUrlMock).toHaveBeenCalledTimes(2);
    expect(revokeObjectUrlMock).not.toHaveBeenCalled();

    const stableIframe = host.querySelector('iframe');
    for (let execution = 0; execution < 200; execution++) {
      await run(`const execution = ${execution};`, 'counter.js');
    }
    expect(host.querySelector('iframe')).toBe(stableIframe);
    expect(initializeRpcSpy).toHaveBeenCalledTimes(3);

    const rpcBeforeAutomaticReload = runRpcSpy.mock.contexts.at(-1);
    await run('const nextExecution = true;', 'counter.js');
    await waitFor(() => expect(initializeRpcSpy).toHaveBeenCalledTimes(4));

    expect(host.querySelector('iframe')).not.toBe(stableIframe);
    expect(runRpcSpy).toHaveBeenLastCalledWith('run', 'const nextExecution = true;', 'counter.js');
    expect(runRpcSpy.mock.contexts.at(-1)).not.toBe(rpcBeforeAutomaticReload);
  });
});

async function readBlobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(String(reader.result)));
    reader.addEventListener('error', () => reject(reader.error));
    reader.readAsText(blob);
  });
}

function restoreProperty(
  target: object,
  property: PropertyKey,
  descriptor: PropertyDescriptor | undefined,
): void {
  if (descriptor) {
    Object.defineProperty(target, property, descriptor);
  } else {
    Reflect.deleteProperty(target, property);
  }
}
