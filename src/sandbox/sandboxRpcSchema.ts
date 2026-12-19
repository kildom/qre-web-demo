import { z } from 'zod';

export const sandboxRpcSchemas = {
  run: {
    args: z.tuple([z.string(), z.string()]),
    result: z.void(),
  },
  terminate: {
    args: z.tuple([]),
    result: z.void(),
  },
} as const;
