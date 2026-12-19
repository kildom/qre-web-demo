import { rpc } from './sandboxWorkerRpc.ts';
import { sandboxWorkerClientRpcSchemas } from './sandboxWorkerRpcSchema.ts';

export async function showHTML(htmlFragment: string): Promise<void> {
  const result = await rpc.call('showHTML', htmlFragment);
  return sandboxWorkerClientRpcSchemas.showHTML.result.parse(result);
}

export async function clearOutput(): Promise<void> {
  const result = await rpc.call('clearOutput');
  return sandboxWorkerClientRpcSchemas.clearOutput.result.parse(result);
}
