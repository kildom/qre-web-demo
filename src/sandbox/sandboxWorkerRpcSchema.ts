import { z } from 'zod';

export const sandboxWorkerRpcSchemas = {
  run: {
    args: z.tuple([z.string(), z.string()]),
    result: z.void(),
  },
} as const;

export const sandboxWorkerClientRpcSchemas = {
  showHTML: {
    args: z.tuple([z.string()]),
    result: z.void(),
  },
  clearOutput: {
    args: z.tuple([]),
    result: z.void(),
  },
} as const;
