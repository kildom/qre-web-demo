import { describe, expect, it } from 'vitest';
import type { RpcMessage } from './messageRpcSchema.ts';
import { MessageRpc } from './messageRpc.ts';

describe('MessageRpc', () => {
  it('queues calls until handshake and resolves successful calls', async () => {
    const { left, right } = createRpcPair();
    right.registerFunction('add', async (left: number, right: number) => left + right);
    const result = left.call('add', 2, 3);

    left.ready();

    await expect(result).resolves.toBe(5);
  });

  it('rejects calls when the remote function throws', async () => {
    const { left, right } = createRpcPair();
    right.registerFunction('fail', async () => {
      throw new Error('remote failure');
    });
    const result = left.call('fail');
    left.ready();

    await expect(result).rejects.toThrow('Error: remote failure');
  });

  it('uses the constructor dispatcher for unregistered functions', async () => {
    const leftToRight: RpcMessage[] = [];
    const rightToLeft: RpcMessage[] = [];
    let left!: MessageRpc;
    let right!: MessageRpc;
    left = new MessageRpc((message) => {
      leftToRight.push(message);
      right.message(message);
    }, async () => undefined);
    right = new MessageRpc((message) => {
      rightToLeft.push(message);
      left.message(message);
    }, async (functionName, ...args) => `${functionName}:${String(args[0])}`);

    const response = left.call('describe', 'hello');
    left.ready();

    await expect(response).resolves.toBe('describe:hello');
    expect(leftToRight.some((message) => message.type === 'init')).toBe(true);
    expect(rightToLeft.some((message) => message.type === 'ready')).toBe(true);
  });
});

function createRpcPair(): { left: MessageRpc; right: MessageRpc } {
  let left!: MessageRpc;
  let right!: MessageRpc;
  left = new MessageRpc(
    (message) => right.message(message),
    async (functionName) => {
      throw new Error(`Unknown left RPC function: ${functionName}`);
    },
  );
  right = new MessageRpc(
    (message) => left.message(message),
    async (functionName) => {
      throw new Error(`Unknown right RPC function: ${functionName}`);
    },
  );
  return { left, right };
}
