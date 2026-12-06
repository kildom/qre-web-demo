import { z } from 'zod';

export const sandboxRpcSchemas = {
  run: {
    args: z.tuple([z.string()]),
    result: z.void(),
  },
} as const;
