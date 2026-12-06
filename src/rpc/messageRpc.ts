import { rpcMessageSchema, type RpcCallMessage, type RpcMessage, type RpcResponseMessage } from './messageRpcSchema.ts';

export type RpcSendCallback = (message: RpcMessage) => void;
export type RpcRemoteCallCallback = (functionName: string, ...args: unknown[]) => Promise<unknown>;

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
}

type RegisteredFunction = (...args: unknown[]) => Promise<unknown>;

export class MessageRpc {
  private readonly sendMessage: RpcSendCallback;
  private readonly executeRemoteCall: RpcRemoteCallCallback;
  private nextCallId = 0;
  private readonly pendingCalls = new Map<number, PendingCall>();
  private readonly queuedCalls: RpcCallMessage[] = [];
  private readonly functions = new Map<string, RegisteredFunction>();
  private localReady = false;
  private remoteReady = false;
  private expectedFunctions: ReadonlySet<string> | undefined;

  constructor(
    sendMessage: RpcSendCallback,
    executeRemoteCall: RpcRemoteCallCallback,
  ) {
    this.sendMessage = sendMessage;
    this.executeRemoteCall = executeRemoteCall;
  }

  message(message: unknown): void {
    const parsedMessage = rpcMessageSchema.safeParse(message);
    if (!parsedMessage.success) {
      if (
        typeof message === 'object'
        && message !== null
        && 'protocol' in message
        && message.protocol === 'qre-rpc'
      ) {
        console.error('Invalid RPC message received.', parsedMessage.error);
      }
      return;
    }

    switch (parsedMessage.data.type) {
      case 'init':
        this.remoteReady = true;
        this.sendMessage({ protocol: 'qre-rpc', type: 'ready' });
        this.flushQueuedCalls();
        return;
      case 'ready':
        this.remoteReady = true;
        this.flushQueuedCalls();
        return;
      case 'call':
        void this.executeCall(parsedMessage.data);
        return;
      case 'response':
        this.resolveCall(parsedMessage.data);
        return;
    }
  }

  call(functionName: string, ...args: unknown[]): Promise<unknown> {
    const id = this.nextCallId + 1;
    this.nextCallId = id;
    const message: RpcCallMessage = {
      protocol: 'qre-rpc',
      type: 'call',
      id,
      functionName,
      args,
    };

    return new Promise((resolve, reject) => {
      this.pendingCalls.set(id, { resolve, reject });
      if (this.remoteReady) {
        this.sendCall(message);
      } else {
        this.queuedCalls.push(message);
      }
    });
  }

  registerFunction<TArguments extends unknown[], TResult>(
    functionName: string,
    callback: (...args: TArguments) => Promise<TResult>,
  ): void {
    this.functions.set(functionName, async (...args: unknown[]) => {
      return await Reflect.apply(callback, undefined, args);
    });
    this.maybeReady();
  }

  init(expectedFunctions: readonly string[]): void {
    if (this.expectedFunctions !== undefined) {
      throw new Error('RPC has already been initialized.');
    }
    this.expectedFunctions = new Set(expectedFunctions);
    this.maybeReady();
  }

  private maybeReady(): void {
    if (
      this.expectedFunctions !== undefined
      && [...this.expectedFunctions].every((functionName) => this.functions.has(functionName))
    ) {
      this.ready();
    }
  }

  private ready(): void {
    if (this.localReady) {
      return;
    }
    this.sendMessage({ protocol: 'qre-rpc', type: 'init' });
    this.localReady = true;
  }

  private flushQueuedCalls(): void {
    while (this.queuedCalls.length > 0) {
      const message = this.queuedCalls.shift();
      if (message) {
        this.sendCall(message);
      }
    }
  }

  private sendCall(message: RpcCallMessage): void {
    try {
      this.sendMessage(message);
    } catch (error) {
      const pendingCall = this.pendingCalls.get(message.id);
      if (pendingCall) {
        this.pendingCalls.delete(message.id);
        pendingCall.reject(toError(error));
      }
    }
  }

  private resolveCall(message: RpcResponseMessage): void {
    const pendingCall = this.pendingCalls.get(message.id);
    if (!pendingCall) {
      return;
    }

    this.pendingCalls.delete(message.id);
    if (message.status === 'success') {
      pendingCall.resolve(message.result);
    } else {
      pendingCall.reject(new Error(message.error));
    }
  }

  private async executeCall(message: RpcCallMessage): Promise<void> {
    let response: RpcResponseMessage;
    try {
      const registeredFunction = this.functions.get(message.functionName);
      const result = registeredFunction
        ? await registeredFunction(...message.args)
        : await this.executeRemoteCall(message.functionName, ...message.args);
      response = {
        protocol: 'qre-rpc',
        type: 'response',
        id: message.id,
        status: 'success',
        result,
      };
    } catch (error) {
      response = {
        protocol: 'qre-rpc',
        type: 'response',
        id: message.id,
        status: 'error',
        error: errorToString(error),
      };
    }
    this.sendMessage(response);
  }
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function errorToString(error: unknown): string {
  return error instanceof Error ? error.toString() : String(error);
}
