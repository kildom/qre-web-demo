import { z } from 'zod';

export const workerRpcSchemas = {
  compress: {
    args: z.tuple([z.string()]),
    result: z.string(),
  },
  decompress: {
    args: z.tuple([z.string()]),
    result: z.string(),
  },
  str77Decompress: {
    args: z.tuple([z.string(), z.string()]),
    result: z.string(),
  },
  run: {
    args: z.tuple([z.string()]),
    result: z.void(),
  },
} as const;

export const workerClientRpcSchemas = {
  showHTML: {
    args: z.tuple([z.string()]),
    result: z.void(),
  },
} as const;

export type WorkerRpcFunctionName = keyof typeof workerRpcSchemas;

export type WorkerRpcFunctionArguments<Name extends WorkerRpcFunctionName> = z.input<
  (typeof workerRpcSchemas)[Name]['args']
>;

export type WorkerRpcFunctionResult<Name extends WorkerRpcFunctionName> = z.output<
  (typeof workerRpcSchemas)[Name]['result']
>;

export type WorkerRpcFunctions = {
  [Name in WorkerRpcFunctionName]: (
    ...args: WorkerRpcFunctionArguments<Name>
  ) => Promise<WorkerRpcFunctionResult<Name>>;
};
