import { MessageRpc } from '../rpc/messageRpc.ts';
import { workerRpcSchemas } from './workerRpcSchema.ts';
import type {
  WorkerRpcFunctionArguments,
  WorkerRpcFunctionResult,
} from './workerRpcSchema.ts';

let workerRpc: MessageRpc | undefined;

export async function compress(
  ...args: WorkerRpcFunctionArguments<'compress'>
): Promise<WorkerRpcFunctionResult<'compress'>> {
  const result = await getRpc().call('compress', ...args);
  return workerRpcSchemas.compress.result.parse(result);
}

export async function decompress(
  ...args: WorkerRpcFunctionArguments<'decompress'>
): Promise<WorkerRpcFunctionResult<'decompress'>> {
  const result = await getRpc().call('decompress', ...args);
  return workerRpcSchemas.decompress.result.parse(result);
}

export async function str77Decompress(
  ...args: WorkerRpcFunctionArguments<'str77Decompress'>
): Promise<WorkerRpcFunctionResult<'str77Decompress'>> {
  const result = await getRpc().call('str77Decompress', ...args);
  return workerRpcSchemas.str77Decompress.result.parse(result);
}

function getRpc(): MessageRpc {
  if (workerRpc) {
    return workerRpc;
  }

  const workerPath = `${import.meta.env.BASE_URL}${import.meta.env.DEV ? 'src/worker.ts' : 'worker.js'}`;
  const worker = new Worker(workerPath, { type: 'module', name: 'QRE worker' });
  const rpc = new MessageRpc((message) => worker.postMessage(message));

  worker.addEventListener('message', (event: MessageEvent<unknown>) => rpc.message(event.data));
  workerRpc = rpc;
  rpc.init([]);
  return rpc;
}
