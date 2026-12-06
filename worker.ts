import { compress, decompress } from './src/compression/stringCompression.ts';
import { MessageRpc } from './src/rpc/messageRpc.ts';
import { workerRpcSchemas } from './src/worker/workerRpcSchema.ts';

const rpc = new MessageRpc((message) => (self as any).postMessage(message));

self.addEventListener('message', (event) => {
  if (event instanceof MessageEvent) {
    rpc.message(event.data);
  }
});

rpc.init(['compress', 'decompress']);

rpc.registerFunction('compress', async (...args: unknown[]) => {
  const [value] = workerRpcSchemas.compress.args.parse(args);
  return compress(value);
});

rpc.registerFunction('decompress', async (...args: unknown[]) => {
  const [value] = workerRpcSchemas.decompress.args.parse(args);
  return decompress(value);
});
