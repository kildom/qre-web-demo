import { z } from 'zod';

const rpcInitMessageSchema = z.object({
  protocol: z.literal('qre-rpc'),
  type: z.literal('init'),
});

const rpcReadyMessageSchema = z.object({
  protocol: z.literal('qre-rpc'),
  type: z.literal('ready'),
});

const rpcCallMessageSchema = z.object({
  protocol: z.literal('qre-rpc'),
  type: z.literal('call'),
  id: z.number().int().positive().safe(),
  functionName: z.string(),
  args: z.array(z.unknown()),
});

const rpcSuccessMessageSchema = z.object({
  protocol: z.literal('qre-rpc'),
  type: z.literal('response'),
  id: z.number().int().positive().safe(),
  status: z.literal('success'),
  result: z.unknown(),
});

const rpcErrorMessageSchema = z.object({
  protocol: z.literal('qre-rpc'),
  type: z.literal('response'),
  id: z.number().int().positive().safe(),
  status: z.literal('error'),
  error: z.string(),
});

export const rpcMessageSchema = z.union([
  rpcInitMessageSchema,
  rpcReadyMessageSchema,
  rpcCallMessageSchema,
  rpcSuccessMessageSchema,
  rpcErrorMessageSchema,
]);

export type RpcMessage = z.infer<typeof rpcMessageSchema>;
export type RpcCallMessage = z.infer<typeof rpcCallMessageSchema>;
export type RpcResponseMessage = z.infer<
  typeof rpcSuccessMessageSchema | typeof rpcErrorMessageSchema
>;
