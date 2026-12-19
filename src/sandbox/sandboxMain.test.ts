import { beforeEach, describe, expect, it, vi } from 'vitest';

const frame = vi.hoisted(() => ({
  clearOutput: vi.fn(),
  expectedFunctions: [] as string[],
  handlers: {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
  run: vi.fn(async (_code: string, _fileName: string) => {}),
  setStatus: vi.fn(),
  showHTML: vi.fn(async (_html: string) => {}),
  terminateWorker: vi.fn(),
}));

vi.mock('../rpc/messageRpc.ts', () => ({
  MessageRpc: class {
    constructor(_sendMessage: (message: unknown) => void) {}

    registerFunction(name: string, callback: (...args: unknown[]) => unknown): void {
      frame.handlers[name] = async (...args: unknown[]) => await callback(...args);
    }

    init(functions: string[]): void {
      frame.expectedFunctions = functions;
    }
  },
}));

vi.mock('../runner/consoleWrapper.ts', () => ({
  renderErrorHTML: vi.fn(() => '<pre>error</pre>'),
}));

vi.mock('./sandboxOutput.ts', () => ({
  clearOutput: frame.clearOutput,
  setStatus: frame.setStatus,
  showHTML: frame.showHTML,
}));

vi.mock('./sandboxWorkerClient.ts', () => ({
  run: frame.run,
  terminateWorker: frame.terminateWorker,
}));

describe('sandbox frame RPC', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    frame.handlers = {};
    frame.expectedFunctions = [];
  });

  it('reports run status and exposes worker termination over RPC', async () => {
    await import('./sandboxMain.ts');

    expect(frame.expectedFunctions).toEqual(['run', 'terminate']);
    await getFrameHandler('run')('console.log("hello");', 'hello.js');
    expect(frame.clearOutput).toHaveBeenCalledOnce();
    expect(frame.run).toHaveBeenCalledWith('console.log("hello");', 'hello.js');
    expect(frame.setStatus).toHaveBeenNthCalledWith(1, { state: 'running' });
    expect(frame.setStatus).toHaveBeenNthCalledWith(2, expect.objectContaining({
      state: 'done',
      durationMs: expect.any(Number),
    }));

    await getFrameHandler('terminate')();
    expect(frame.terminateWorker).toHaveBeenCalledOnce();
    expect(frame.setStatus).toHaveBeenLastCalledWith({ state: 'terminated' });
  });
});

function getFrameHandler(name: string): (...args: unknown[]) => Promise<unknown> {
  const handler = frame.handlers[name];
  if (!handler) throw new Error(`Missing frame RPC handler: ${name}`);
  return handler;
}
