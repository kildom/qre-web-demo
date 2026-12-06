import { z } from 'zod';

export const helperWorkerRpcSchemas = {
  compress: {
    args: z.tuple([z.string()]),
    result: z.string(),
  },
  decompress: {
    args: z.tuple([z.string()]),
    result: z.string(),
  },
} as const;
