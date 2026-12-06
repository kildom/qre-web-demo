import { MessageRpc } from '../rpc/messageRpc.ts';

const workerScope = self as unknown as {
  addEventListener(type: 'message', listener: (event: MessageEvent<unknown>) => void): void;
  postMessage(message: unknown): void;
};

export const rpc = new MessageRpc((message) => workerScope.postMessage(message));

workerScope.addEventListener('message', (event) => {
  rpc.message(event.data);
});
