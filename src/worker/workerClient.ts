import { MessageRpc } from '../rpc/messageRpc.ts';
import { workerRpcSchemas } from './workerRpcSchema.ts';
import type {
  WorkerRpcFunctionArguments,
  WorkerRpcFunctionName,
  WorkerRpcFunctionResult,
  WorkerRpcFunctions,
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

export function registerFunction(
  functionName: 'compress',
  callback: WorkerRpcFunctions['compress'],
): void;
export function registerFunction(
  functionName: 'decompress',
  callback: WorkerRpcFunctions['decompress'],
): void;
export function registerFunction(
  functionName: WorkerRpcFunctionName,
  callback: WorkerRpcFunctions[WorkerRpcFunctionName],
): void {
  const schema = workerRpcSchemas[functionName];
  getRpc().registerFunction(functionName, async (...args: unknown[]) => {
    const parsedArguments = schema.args.parse(args);
    const result = await callback(...parsedArguments);
    return schema.result.parse(result);
  });
}

function getRpc(): MessageRpc {
  if (workerRpc) {
    return workerRpc;
  }

  const workerPath = `${import.meta.env.BASE_URL}${import.meta.env.DEV ? 'worker.ts' : 'worker.js'}`;
  const worker = new Worker(workerPath, { type: 'module', name: 'QRE worker' });
  const rpc = new MessageRpc(
    (message) => worker.postMessage(message),
    async (functionName) => {
      throw new Error(`Unknown RPC function requested from the page: ${functionName}`);
    },
  );

  worker.addEventListener('message', (event: MessageEvent<unknown>) => rpc.message(event.data));
  workerRpc = rpc;
  rpc.ready();
  return rpc;
}
