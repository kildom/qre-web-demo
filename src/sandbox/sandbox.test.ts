import { waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MessageRpc } from '../rpc/messageRpc.ts';
import { initializeSandbox, reloadSandbox, run } from './sandbox.ts';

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
        ? '<style>/* CSS */</style><script type="module">/* JS */</script>'
        : url.endsWith('/frame.js')
          ? 'console.log(`$`, "$&", "$`");'
          : '.linked-style { color: blue; }';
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
    document.head.querySelectorAll('link[data-sandbox-test], style[data-sandbox-test]')
      .forEach((element) => element.remove());
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    restoreProperty(URL, 'createObjectURL', originalCreateObjectUrl);
    restoreProperty(URL, 'revokeObjectURL', originalRevokeObjectUrl);
    restoreProperty(HTMLIFrameElement.prototype, 'src', originalIframeSrc);
  });

  it('inlines frame assets, runs code through RPC, and reuses the blob on reload', async () => {
    const stylesheetLink = document.createElement('link');
    stylesheetLink.rel = 'stylesheet';
    stylesheetLink.href = '/sandbox-test.css';
    stylesheetLink.dataset.sandboxTest = 'true';
    document.head.append(stylesheetLink);
    const inlineStyle = document.createElement('style');
    inlineStyle.dataset.sandboxTest = 'true';
    inlineStyle.textContent = '.inline-style { color: red; }';
    document.head.append(inlineStyle);

    const host = document.createElement('div');
    document.body.append(host);
    const initializeRpcSpy = vi.spyOn(MessageRpc.prototype, 'init');
    const runRpcSpy = vi.spyOn(MessageRpc.prototype, 'call').mockResolvedValue(undefined);
    await initializeSandbox(host);
    const firstIframe = host.querySelector('iframe');
    const originalFrameUrl = firstIframe?.getAttribute('src');

    expect(firstIframe?.getAttribute('sandbox')).toBe('allow-scripts');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(await readBlobText(createdBlobs[0]!)).toContain('console.log(`$`, "$&", "$`");');
    expect(await readBlobText(createdBlobs[0]!)).toContain('.linked-style { color: blue; }');
    expect(await readBlobText(createdBlobs[0]!)).toContain('.inline-style { color: red; }');

    await run('const value = 1;', 'module');
    expect(runRpcSpy).toHaveBeenCalledWith('run', 'const value = 1;', 'module');
    await waitFor(() => expect(initializeRpcSpy).toHaveBeenCalledTimes(1));
    const firstRpc = initializeRpcSpy.mock.contexts[0];

    await reloadSandbox();

    await waitFor(() => expect(initializeRpcSpy).toHaveBeenCalledTimes(2));
    const reloadedIframe = host.querySelector('iframe');
    expect(reloadedIframe).not.toBe(firstIframe);
    expect(reloadedIframe?.getAttribute('src')).toBe(originalFrameUrl);
    expect(initializeRpcSpy.mock.contexts[1]).not.toBe(firstRpc);
    expect(createObjectUrlMock).toHaveBeenCalledTimes(2);
    expect(revokeObjectUrlMock).toHaveBeenCalledTimes(1);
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
