import { describe, expect, it } from 'vitest';
import type { RpcMessage } from './messageRpcSchema.ts';
import { MessageRpc } from './messageRpc.ts';

describe('MessageRpc', () => {
  it('queues calls until handshake and resolves successful calls', async () => {
    const { left, right } = createRpcPair();
    right.registerFunction('add', async (left: number, right: number) => left + right);
    const result = left.call('add', 2, 3);

    left.init([]);

    await expect(result).resolves.toBe(5);
  });

  it('rejects calls when the remote function throws', async () => {
    const { left, right } = createRpcPair();
    right.registerFunction('fail', async () => {
      throw new Error('remote failure');
    });
    const result = left.call('fail');
    left.init([]);

    await expect(result).rejects.toThrow('Error: remote failure');
  });

  it('rejects calls to unregistered functions', async () => {
    const { left } = createRpcPair();
    const response = left.call('missing');
    left.init([]);

    await expect(response).rejects.toThrow('Unknown RPC function: missing');
  });

  it('sends init after all expected functions are registered', () => {
    const sentMessages: RpcMessage[] = [];
    const rpc = new MessageRpc((message) => sentMessages.push(message));

    rpc.init(['compress', 'decompress']);
    expect(sentMessages).toHaveLength(0);

    rpc.registerFunction('compress', async (value: string) => value);
    expect(sentMessages).toHaveLength(0);

    rpc.registerFunction('decompress', async (value: string) => value);
    expect(sentMessages).toEqual([{ protocol: 'qre-rpc', type: 'init' }]);
  });

  it('sends init immediately when no functions are expected', () => {
    const sentMessages: RpcMessage[] = [];
    const rpc = new MessageRpc((message) => sentMessages.push(message));

    rpc.init([]);

    expect(sentMessages).toEqual([{ protocol: 'qre-rpc', type: 'init' }]);
  });

  it('rejects pending calls when disposed and rejects future calls', async () => {
    const rpc = new MessageRpc(() => {});
    const pendingCall = rpc.call('unanswered');

    rpc.dispose();

    await expect(pendingCall).rejects.toThrow('RPC has been disposed.');
    await expect(rpc.call('after-dispose')).rejects.toThrow('RPC has been disposed.');
  });

  it('rejects pending calls with the supplied disposal reason', async () => {
    const rpc = new MessageRpc(() => {});
    const pendingCall = rpc.call('unanswered');

    rpc.dispose(new Error('Worker failed to initialize: import failed'));

    await expect(pendingCall).rejects.toThrow('Worker failed to initialize: import failed');
    await expect(rpc.call('after-dispose')).rejects.toThrow('Worker failed to initialize: import failed');
  });
});

function createRpcPair(): { left: MessageRpc; right: MessageRpc } {
  let left!: MessageRpc;
  let right!: MessageRpc;
  left = new MessageRpc(
    (message) => right.message(message),
  );
  right = new MessageRpc(
    (message) => left.message(message),
  );
  return { left, right };
}
