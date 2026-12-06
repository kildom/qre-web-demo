import { compress, decompress } from './compression/stringCompression.ts';
import { decompress as str77Decompress } from './compression/str77.ts';
import { MessageRpc } from './rpc/messageRpc.ts';
import { workerRpcSchemas } from './worker/workerRpcSchema.ts';

const rpc = new MessageRpc((message) => (self as any).postMessage(message));

declare global {
  var __QRE_RUN_AS_SCRIPT__: (
    code: string,
    args: Record<string, unknown>,
  ) => unknown;
}

self.addEventListener('message', (event) => {
  if (event instanceof MessageEvent) {
    rpc.message(event.data);
  }
});

rpc.init(['compress', 'decompress', 'str77Decompress', 'run']);

rpc.registerFunction('compress', async (...args: unknown[]) => {
  const [value] = workerRpcSchemas.compress.args.parse(args);
  return compress(value);
});

rpc.registerFunction('decompress', async (...args: unknown[]) => {
  const [value] = workerRpcSchemas.decompress.args.parse(args);
  return decompress(value);
});

rpc.registerFunction('str77Decompress', async (...args: unknown[]) => {
  const [dictionary, value] = workerRpcSchemas.str77Decompress.args.parse(args);
  return str77Decompress(dictionary, value);
});

rpc.registerFunction('run', async (...args: unknown[]) => {
  const [code, type] = workerRpcSchemas.run.args.parse(args);
  console.log("From worker:", code, type);
  if (typeof globalThis.__QRE_RUN_AS_SCRIPT__ !== 'function') {
    throw new Error("Cannot execute code outside sandbox worker!");
  }
  if (type === 'script') {
    // TODO: pass correct qre
    globalThis.__QRE_RUN_AS_SCRIPT__(code, { qre: {} });
  } else {
    const blobUrl = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    try {
      await import(blobUrl);
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
  }
});

console.log("Worker initialized and ready to receive messages.");
