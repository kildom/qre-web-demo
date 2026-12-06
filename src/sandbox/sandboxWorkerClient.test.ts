import { afterEach, describe, expect, it, vi } from 'vitest';

const sandboxOutput = vi.hoisted(() => ({
  showHTML: vi.fn(async (_htmlFragment: string) => {}),
}));

vi.mock('./sandboxOutput.ts', () => sandboxOutput);

describe('sandbox worker client bootstrap', () => {
  let createdWorker: MockWorker | undefined;
  let revokeObjectURL: ReturnType<typeof vi.fn>;
  let createObjectURLDescriptor: PropertyDescriptor | undefined;
  let revokeObjectURLDescriptor: PropertyDescriptor | undefined;

  class MockWorker extends EventTarget {
    readonly url: string;
    readonly options: WorkerOptions;

    constructor(url: string, options: WorkerOptions) {
      super();
      this.url = url;
      this.options = options;
      createdWorker = this;
    }

    postMessage(message: unknown): void {
      if (!isRpcCall(message)) return;
      queueMicrotask(() => {
        this.dispatchEvent(new MessageEvent('message', {
          data: {
            protocol: 'qre-rpc',
            type: 'response',
            id: message.id,
            status: 'success',
            result: undefined,
          },
        }));
      });
    }
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
    restoreProperty(URL, 'createObjectURL', createObjectURLDescriptor);
    restoreProperty(URL, 'revokeObjectURL', revokeObjectURLDescriptor);
  });

  it('uses the embedded source in a classic worker and retains its URL until the RPC handshake', async () => {
    await setup();
    const { run } = await import('./sandboxWorkerClient.ts');
    const result = run('export const value = 1;');
    const worker = getCreatedWorker();

    expect(worker.options.type).toBe('classic');
    expect(revokeObjectURL).not.toHaveBeenCalled();

    worker.dispatchEvent(new MessageEvent('message', {
      data: { protocol: 'qre-rpc', type: 'init' },
    }));

    await expect(result).resolves.toBeUndefined();
    expect(revokeObjectURL).toHaveBeenCalledWith(worker.url);
  });

  it('rejects pending calls and releases the bootstrap URL when module loading fails', async () => {
    await setup();
    const { run } = await import('./sandboxWorkerClient.ts');
    const result = run('export const value = 1;');
    const worker = getCreatedWorker();

    worker.dispatchEvent(new MessageEvent('message', {
      data: { type: 'qre-worker-bootstrap-error', message: 'import failed' },
    }));

    await expect(result).rejects.toThrow('Worker failed to initialize: import failed');
    expect(revokeObjectURL).toHaveBeenCalledWith(worker.url);
  });

  it('calls sandboxOutput.showHTML for worker console HTML', async () => {
    await setup();
    const { run } = await import('./sandboxWorkerClient.ts');
    sandboxOutput.showHTML.mockClear();
    const result = run('console.log("hello");');
    const worker = getCreatedWorker();

    worker.dispatchEvent(new MessageEvent('message', {
      data: {
        protocol: 'qre-rpc',
        type: 'call',
        id: 42,
        functionName: 'showHTML',
        args: ['<div>hello</div>'],
      },
    }));
    worker.dispatchEvent(new MessageEvent('message', {
      data: { protocol: 'qre-rpc', type: 'init' },
    }));

    await expect(result).resolves.toBeUndefined();
    expect(sandboxOutput.showHTML).toHaveBeenCalledWith('<div>hello</div>');
  });

  async function setup(): Promise<void> {
    createdWorker = undefined;
    createObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    revokeObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    let nextObjectUrl = 0;
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: () => `blob:test/${++nextObjectUrl}`,
    });
    revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL });
    vi.stubGlobal('Worker', MockWorker);
    vi.stubGlobal('__QRE_WORKER_SOURCE__', 'self.postMessage("worker source");');
    vi.resetModules();
  }

  function getCreatedWorker(): MockWorker {
    if (!createdWorker) throw new Error('Worker was not created');
    return createdWorker;
  }
});

function isRpcCall(message: unknown): message is { id: number; type: 'call' } {
  return (
    typeof message === 'object'
    && message !== null
    && 'type' in message
    && message.type === 'call'
    && 'id' in message
    && typeof message.id === 'number'
  );
}

function restoreProperty(target: object, property: PropertyKey, descriptor: PropertyDescriptor | undefined): void {
  if (descriptor) {
    Object.defineProperty(target, property, descriptor);
  } else {
    Reflect.deleteProperty(target, property);
  }
}
