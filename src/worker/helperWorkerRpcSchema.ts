import { z } from 'zod';

export const helperWorkerRpcSchemas = {
  compress: {
    args: z.tuple([z.string()]),
    result: z.string(),
  },
  decompress: {
    args: z.tuple([z.string(), z.union([z.literal(2), z.literal(3)])]),
    result: z.string(),
  },
} as const;
