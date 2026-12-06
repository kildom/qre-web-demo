import { z } from 'zod';

export const sandboxRpcSchemas = {
  run: {
    args: z.tuple([z.string(), z.enum(['module', 'script'])]),
    result: z.void(),
  },
} as const;

export type SandboxCodeType = z.input<typeof sandboxRpcSchemas.run.args>[1];
