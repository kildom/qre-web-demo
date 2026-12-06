import { compress as compressString, decompress as decompressString } from './src/compression/stringCompression.ts';
import { MessageRpc } from './src/rpc/messageRpc.ts';
import {
  workerRpcSchemas,
  type WorkerRpcFunctionName,
} from './src/worker/workerRpcSchema.ts';

const rpc = new MessageRpc(
  (message) => Reflect.apply(self.postMessage, self, [message]),
  async (functionName) => {
    throw new Error(`Unknown RPC function requested from the worker: ${functionName}`);
  },
);

self.addEventListener('message', (event) => {
  if (event instanceof MessageEvent) {
    rpc.message(event.data);
  }
});

rpc.init(['compress', 'decompress']);

rpc.registerFunction('compress', async (...args: unknown[]) => {
  const [value] = workerRpcSchemas.compress.args.parse(args);
  return compressString(value);
});

rpc.registerFunction('decompress', async (...args: unknown[]) => {
  const [value] = workerRpcSchemas.decompress.args.parse(args);
  return decompressString(value);
});
