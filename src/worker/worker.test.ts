import { describe, expect, it, vi } from 'vitest';
import { compress as str77Compress } from '../compression/str77.ts';
import { MessageRpc } from '../rpc/messageRpc.ts';

describe('worker RPC API', () => {
  it('decompresses str77 data using the supplied dictionary', async () => {
    let workerMessageHandler: ((event: MessageEvent<unknown>) => void) | undefined;
    let callerRpc: MessageRpc | undefined;
    const workerScope = {
      addEventListener(_type: string, handler: (event: MessageEvent<unknown>) => void): void {
        workerMessageHandler = handler;
      },
      postMessage(message: unknown): void {
        if (!callerRpc) throw new Error('Caller RPC has not been initialized');
        callerRpc.message(message);
      },
    };
    const rpc = new MessageRpc((message) => {
      if (!workerMessageHandler) throw new Error('Worker message handler has not been registered');
      workerMessageHandler(new MessageEvent('message', { data: message }));
    });
    callerRpc = rpc;
    vi.resetModules();
    vi.stubGlobal('self', workerScope);

    try {
      await import('../worker.ts');
      rpc.init([]);

      const dictionary = 'previous QRE version';
      const value = 'previous QRE version plus new source';
      const compressed = str77Compress(dictionary, value);
      await expect(rpc.call('str77Decompress', dictionary, compressed)).resolves.toBe(value);
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });
});
