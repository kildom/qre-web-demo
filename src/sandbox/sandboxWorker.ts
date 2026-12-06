import { MessageRpc } from '../rpc/messageRpc.ts';
import { run } from '../runner/runner.ts';
import { sandboxWorkerClientRpcSchemas, sandboxWorkerRpcSchemas } from './sandboxWorkerRpcSchema.ts';

const workerScope = self as unknown as {
  addEventListener(type: 'message', listener: (event: MessageEvent<unknown>) => void): void;
  postMessage(message: unknown): void;
};
const rpc = new MessageRpc((message) => workerScope.postMessage(message));

workerScope.addEventListener('message', (event) => {
  rpc.message(event.data);
});

rpc.init(['run']);

rpc.registerFunction('run', async (...args: unknown[]) => {
  const [code] = sandboxWorkerRpcSchemas.run.args.parse(args);
  await run(code, async (htmlFragment) => {
    const [html] = sandboxWorkerClientRpcSchemas.showHTML.args.parse([htmlFragment]);
    const result = await rpc.call('showHTML', html);
    sandboxWorkerClientRpcSchemas.showHTML.result.parse(result);
  });
});
