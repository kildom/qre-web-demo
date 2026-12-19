import { afterEach, describe, expect, it, vi } from 'vitest';

const sandboxOutput = vi.hoisted(() => ({
  showHTML: vi.fn(async (_htmlFragment: string) => {}),
  clearOutput: vi.fn(async () => {}),
}));

vi.mock('./sandboxOutput.ts', () => sandboxOutput);

describe('sandbox worker client bootstrap', () => {
  let createdWorker: MockWorker | undefined;
  let createObjectURLDescriptor: PropertyDescriptor | undefined;
  let revokeObjectURLDescriptor: PropertyDescriptor | undefined;
  let revokeObjectURL: ReturnType<typeof vi.fn>;
  let createdBlobs: Blob[];

  class MockWorker extends EventTarget {
    readonly url: string;
    readonly options: WorkerOptions;
    readonly messages: unknown[] = [];
    terminated = false;

    constructor(url: string, options: WorkerOptions) {
      super();
      this.url = url;
      this.options = options;
      createdWorker = this;
    }

    postMessage(message: unknown): void {
      this.messages.push(message);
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

    terminate(): void {
      this.terminated = true;
    }
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
    Reflect.deleteProperty(globalThis, '__QRE_RUN_AS_SCRIPT__');
    restoreProperty(URL, 'createObjectURL', createObjectURLDescriptor);
    restoreProperty(URL, 'revokeObjectURL', revokeObjectURLDescriptor);
  });

  it('creates one persistent URL for the standalone classic worker', async () => {
    await setup();
    const { run } = await import('./sandboxWorkerClient.ts');
    const result = run('export const value = 1;', 'example.js');
    const worker = getCreatedWorker();

    expect(worker.options.type).toBe('classic');
    expect(URL.createObjectURL).toHaveBeenCalledOnce();

    worker.dispatchEvent(new MessageEvent('message', {
      data: { protocol: 'qre-rpc', type: 'init' },
    }));

    await expect(result).resolves.toBeUndefined();
    expect(worker.messages).toContainEqual(expect.objectContaining({
      functionName: 'run',
      args: ['export const value = 1;', 'example.js'],
    }));
    await expect(run('const nextRun = true;', 'next.js')).resolves.toBeUndefined();
    expect(getCreatedWorker()).toBe(worker);
    expect(URL.createObjectURL).toHaveBeenCalledOnce();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  });

  it('calls sandboxOutput.showHTML for worker console HTML', async () => {
    await setup();
    const { run } = await import('./sandboxWorkerClient.ts');
    sandboxOutput.showHTML.mockClear();
    const result = run('console.log("hello");', 'hello.js');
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

  it('calls sandboxOutput.clearOutput for virtual console clear events', async () => {
    await setup();
    const { run } = await import('./sandboxWorkerClient.ts');
    const result = run('console.clear();', 'clear.js');
    const worker = getCreatedWorker();

    worker.dispatchEvent(new MessageEvent('message', {
      data: {
        protocol: 'qre-rpc',
        type: 'call',
        id: 43,
        functionName: 'clearOutput',
        args: [],
      },
    }));
    worker.dispatchEvent(new MessageEvent('message', {
      data: { protocol: 'qre-rpc', type: 'init' },
    }));

    await expect(result).resolves.toBeUndefined();
    expect(sandboxOutput.clearOutput).toHaveBeenCalledOnce();
  });

  it('terminates the worker and rejects future runs until the frame is reloaded', async () => {
    await setup();
    const { run, terminateWorker } = await import('./sandboxWorkerClient.ts');
    const pendingRun = run('while (true) {}', 'infinite.js');
    const worker = getCreatedWorker();

    terminateWorker();

    await expect(pendingRun).rejects.toThrow('Sandbox worker was terminated.');
    expect(worker.terminated).toBe(true);
    await expect(run('const value = 1;', 'value.js')).rejects.toThrow('reload the sandbox');
    expect(URL.createObjectURL).toHaveBeenCalledOnce();
  });

  it('preserves script line numbers in the worker execution wrapper', async () => {
    await setup();
    const { run } = await import('./sandboxWorkerClient.ts');
    const pendingRun = run('', 'empty.js');
    const worker = getCreatedWorker();
    worker.dispatchEvent(new MessageEvent('message', {
      data: { protocol: 'qre-rpc', type: 'init' },
    }));
    await pendingRun;

    const wrapper = await readBlobText(createdBlobs[0]!);
    expect(wrapper).toContain('globalThis.__QRE_WORKER_SOURCE_URL__ = blobUrl;');
    const assignmentStart = wrapper.indexOf('globalThis.__QRE_RUN_AS_SCRIPT__ = ');
    const assignmentEnd = wrapper.indexOf('\n      let blobUrl', assignmentStart);
    if (assignmentStart < 0 || assignmentEnd < 0) throw new Error('Script runner was not embedded in the worker.');
    const assignment = wrapper.slice(assignmentStart, assignmentEnd).trim();
    const runAsScript = new Function(`${assignment}; return globalThis.__QRE_RUN_AS_SCRIPT__;`)() as (
      code: string,
      args: Record<string, unknown>,
    ) => unknown;
    let error: unknown;
    try {
      runAsScript('/* first line */\n\nthrow new Error("worker script line check");', {});
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).stack).toMatch(/<anonymous>:3:\d+/);
  });

  async function setup(): Promise<void> {
    createdWorker = undefined;
    createdBlobs = [];
    createObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    revokeObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    let nextObjectUrl = 0;
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn((blob: Blob | MediaSource) => {
        if (!(blob instanceof Blob)) throw new Error('Expected Blob URLs for worker resources.');
        createdBlobs.push(blob);
        return `blob:test/${++nextObjectUrl}`;
      }),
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

async function readBlobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(String(reader.result)));
    reader.addEventListener('error', () => reject(reader.error));
    reader.readAsText(blob);
  });
}

function restoreProperty(target: object, property: PropertyKey, descriptor: PropertyDescriptor | undefined): void {
  if (descriptor) {
    Object.defineProperty(target, property, descriptor);
  } else {
    Reflect.deleteProperty(target, property);
  }
}
