import { run } from '../runner/runner.ts';
import { rpc } from './sandboxWorkerRpc.ts';
import { sandboxWorkerRpcSchemas } from './sandboxWorkerRpcSchema.ts';

rpc.init(['run']);

rpc.registerFunction('run', (...args: unknown[]) => {
  const [code, fileName] = sandboxWorkerRpcSchemas.run.args.parse(args);
  return run(code, fileName);
});
