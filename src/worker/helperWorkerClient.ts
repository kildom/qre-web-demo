import { MessageRpc } from '../rpc/messageRpc.ts';
import { helperWorkerRpcSchemas } from './helperWorkerRpcSchema.ts';

let workerRpc: MessageRpc | undefined;

export async function compress(value: string): Promise<string> {
  const args = helperWorkerRpcSchemas.compress.args.parse([value]);
  const result = await getRpc().call('compress', ...args);
  return helperWorkerRpcSchemas.compress.result.parse(result);
}

export async function decompress(value: string, version: 2 | 3 = 3): Promise<string> {
  const args = helperWorkerRpcSchemas.decompress.args.parse([value, version]);
  const result = await getRpc().call('decompress', ...args);
  return helperWorkerRpcSchemas.decompress.result.parse(result);
}

function getRpc(): MessageRpc {
  if (workerRpc) return workerRpc;

  const worker = new Worker(new URL('./helperWorker.ts', import.meta.url), {
    type: 'module',
    name: 'QRE Helper Worker',
  });
  const rpc = new MessageRpc((message) => worker.postMessage(message));

  worker.addEventListener('message', (event: MessageEvent<unknown>) => {
    rpc.message(event.data);
  });
  worker.addEventListener('error', (event: ErrorEvent) => {
    rpc.dispose(new Error(event.message || 'Helper worker encountered an error.'));
  });
  worker.addEventListener('messageerror', () => {
    rpc.dispose(new Error('Unable to deserialize a message from the helper worker.'));
  });
  workerRpc = rpc;
  rpc.init([]);
  return rpc;
}
