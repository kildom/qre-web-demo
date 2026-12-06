import { compress, decompress } from './compression/stringCompression.ts';
import { decompress as str77Decompress } from './compression/str77.ts';
import { MessageRpc } from './rpc/messageRpc.ts';
import { run } from './runner/runner.ts';
import { workerClientRpcSchemas, workerRpcSchemas } from './worker/workerRpcSchema.ts';

const rpc = new MessageRpc((message) => (self as any).postMessage(message));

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
  const [code] = workerRpcSchemas.run.args.parse(args);
  await run(code, async (htmlFragment) => {
    const [html] = workerClientRpcSchemas.showHTML.args.parse([htmlFragment]);
    const result = await rpc.call('showHTML', html);
    workerClientRpcSchemas.showHTML.result.parse(result);
  });
});

console.log("Worker initialized and ready to receive messages.");
