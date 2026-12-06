import { compress, decompress } from '../compression/stringCompression.ts';
import { MessageRpc } from '../rpc/messageRpc.ts';
import { helperWorkerRpcSchemas } from './helperWorkerRpcSchema.ts';

const workerScope = self as unknown as {
  addEventListener(type: 'message', listener: (event: MessageEvent<unknown>) => void): void;
  postMessage(message: unknown): void;
};
const rpc = new MessageRpc((message) => workerScope.postMessage(message));

workerScope.addEventListener('message', (event) => {
  rpc.message(event.data);
});

rpc.init(['compress', 'decompress']);

rpc.registerFunction('compress', async (...args: unknown[]) => {
  const [value] = helperWorkerRpcSchemas.compress.args.parse(args);
  return compress(value);
});

rpc.registerFunction('decompress', async (...args: unknown[]) => {
  const [value, version] = helperWorkerRpcSchemas.decompress.args.parse(args);
  return decompress(value, version);
});
