import { describe, expect, it, vi } from 'vitest';
import { MessageRpc } from '../rpc/messageRpc.ts';

describe('helper worker RPC API', () => {
  it('compresses and decompresses strings', async () => {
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
      await import('./helperWorker.ts');
      rpc.init([]);

      const value = 'QRE helper worker compression';
      const compressed = await rpc.call('compress', value);
      expect(typeof compressed).toBe('string');
      await expect(rpc.call('decompress', compressed, 3)).resolves.toBe(value);

      const legacyFile = 'legacy.js\0import cre from "con-reg-exp";\nconst greeting = "Hello, QRE";';
      await expect(rpc.call(
        'decompress',
        'gwS4XlYxAzTukmFxpwTMKUCfpeumVhQoWXNB8k16UWpqCTCTAiNTySM1JydfRyEwyFXJGgA=',
        2,
      )).resolves.toBe(legacyFile);
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });
});
