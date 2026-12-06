import { compress, decompress } from '../worker/helperWorkerClient.ts';

const VERSION = '3';

export type SharedFileResult =
  | { status: 'success'; name: string; content: string }
  | { status: 'failed'; message: string };

export type SharedFileCallback = (result: SharedFileResult) => void;

interface FileData {
  name: string;
  content: string;
  serialized: string;
}

type SharingState =
  | { type: 'idle' }
  | { type: 'compressing'; file: FileData }
  | { type: 'decompressing' };

const idleState: SharingState = { type: 'idle' };
let state: SharingState = idleState;
let callback: SharedFileCallback | undefined;
let hashChangeHandler: (() => void) | undefined;
let pendingUpdate: FileData | undefined;
let queuedFragments: string[] = [];
let lastCompletedData: string | undefined;
let initializationId = 0;

export function initialize(onSharedFile: SharedFileCallback): () => void {
  stopMonitoring();
  const currentInitializationId = ++initializationId;
  callback = onSharedFile;
  hashChangeHandler = () => handleFragment(window.location.hash.slice(1));
  window.addEventListener('hashchange', hashChangeHandler);

  const currentFragment = window.location.hash.slice(1);
  if (currentFragment) handleFragment(currentFragment);

  return () => {
    if (currentInitializationId !== initializationId) return;
    stopMonitoring();
  };
}

export function update(name: string, content: string): void {
  if (state.type === 'decompressing') return;

  const sanitizedName = name.includes('\0') ? '' : name;
  const file: FileData = {
    name: sanitizedName,
    content,
    serialized: `${sanitizedName}\0${content}`,
  };

  if (state.type === 'compressing') {
    pendingUpdate = file.serialized === state.file.serialized ? undefined : file;
    return;
  }
  if (file.serialized === lastCompletedData) return;

  startCompression(file);
}

export async function share(): Promise<void> {
  await navigator.clipboard.writeText(window.location.href);
}

function stopMonitoring(): void {
  if (hashChangeHandler) {
    window.removeEventListener('hashchange', hashChangeHandler);
  }
  hashChangeHandler = undefined;
  callback = undefined;
  state = idleState;
  pendingUpdate = undefined;
  queuedFragments = [];
  lastCompletedData = undefined;
}

function handleFragment(fragment: string): void {
  lastCompletedData = undefined;

  if (state.type === 'decompressing') {
    queuedFragments.push(fragment);
    return;
  }

  if (state.type === 'compressing') {
    pendingUpdate = undefined;
  }

  if (fragment) {
    startDecompression(fragment);
  } else {
    state = idleState;
  }
}

function startCompression(file: FileData): void {
  state = { type: 'compressing', file };
  void compress(file.serialized)
    .then((compressed) => {
      if (state.type !== 'compressing' || state.file !== file) return;
      try {
        const url = new URL(window.location.href);
        url.hash = `${VERSION}${compressed}`;
        window.history.replaceState(window.history.state, '', url);
        lastCompletedData = file.serialized;
      } catch (error) {
        notifyFailure(`Could not update the address bar: ${errorToString(error)}`);
      }
      finishCompression();
    })
    .catch((error: unknown) => {
      if (state.type !== 'compressing' || state.file !== file) return;
      notifyFailure(`Could not compress the shared file: ${errorToString(error)}`);
      finishCompression();
    });
}

function finishCompression(): void {
  state = idleState;
  const nextUpdate = pendingUpdate;
  pendingUpdate = undefined;
  if (nextUpdate) startCompression(nextUpdate);
}

function startDecompression(fragment: string): void {
  const operation = { type: 'decompressing' as const };
  state = operation;
  void decompressFragment(fragment).then((result) => {
    if (state !== operation) return;

    if (result?.status === 'success') {
      lastCompletedData = `${result.name}\0${result.content}`;
    }

    try {
      if (result) callback?.(result);
    } finally {
      state = idleState;
      const nextFragment = queuedFragments.shift();
      if (nextFragment !== undefined) startDecompression(nextFragment);
    }
  });
}

async function decompressFragment(fragment: string): Promise<SharedFileResult | undefined> {
  if (!fragment) return undefined;

  try {
    const version = fragment[0];
    if (version !== '2' && version !== VERSION) {
      throw new Error('Unsupported version of shared link was provided.');
    }

    const compressionVersion = version === '2' ? 2 : 3;
    const serialized = await decompress(fragment.slice(1), compressionVersion);
    const separatorIndex = serialized.indexOf('\0');
    if (separatorIndex < 0) {
      throw new Error('The shared file data is invalid.');
    }

    return {
      status: 'success',
      name: serialized.slice(0, separatorIndex),
      content: serialized.slice(separatorIndex + 1),
    };
  } catch (error) {
    return { status: 'failed', message: errorToString(error) };
  }
}

function notifyFailure(message: string): void {
  callback?.({ status: 'failed', message });
}

function errorToString(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
