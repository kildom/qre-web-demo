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
const expectedFunctions: readonly WorkerRpcFunctionName[] = ['compress', 'decompress'];
const registeredFunctions = new Set<WorkerRpcFunctionName>();

function markFunctionRegistered(functionName: WorkerRpcFunctionName): void {
  registeredFunctions.add(functionName);
  if (expectedFunctions.every((name) => registeredFunctions.has(name))) {
    rpc.ready();
  }
}

rpc.registerFunction('compress', async (...args: unknown[]) => {
  const [value] = workerRpcSchemas.compress.args.parse(args);
  return workerRpcSchemas.compress.result.parse(await compressString(value));
});
markFunctionRegistered('compress');

rpc.registerFunction('decompress', async (...args: unknown[]) => {
  const [value] = workerRpcSchemas.decompress.args.parse(args);
  return workerRpcSchemas.decompress.result.parse(await decompressString(value));
});
markFunctionRegistered('decompress');

self.addEventListener('message', (event) => {
  if (event instanceof MessageEvent) {
    rpc.message(event.data);
  }
});
