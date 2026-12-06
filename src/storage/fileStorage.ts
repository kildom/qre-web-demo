export type FileId = string | number;

export interface FileInfo {
  readonly id: FileId;
  readonly name: string;
  readonly order: number;
}

export interface WatchedFileContent {
  readonly id: FileId;
  readonly name: string | null;
  readonly order: number | null;
  readonly content: string | null;
}

export type FileListChangeCallback = (files: readonly FileInfo[]) => void;
export type FileContentChangeCallback = (file: WatchedFileContent) => void;

interface FileRecord {
  id: FileId;
  name: string;
  order: number;
  content: string;
}

interface StorageSnapshot {
  files: FileInfo[];
  watchedFile: WatchedFileContent | null;
}

interface WriteResult<T> {
  value: T;
  changed: boolean;
  error: Error | null;
}

const DATABASE_NAME = 'qre-web-demo-storage';
const DATABASE_VERSION = 18;
const FILES_STORE = 'files';
const CHANNEL_NAME = `${DATABASE_NAME}:changes`;
const CHANGE_MESSAGE = { type: 'files-changed' } as const;

let databasePromise: Promise<IDBDatabase> | undefined;
let initializationPromise: Promise<void> | undefined;
let channel: BroadcastChannel | undefined;
let filesSnapshot: readonly FileInfo[] = [];
let hasSnapshot = false;
let watchedFileId: FileId | null = null;
let watchedSnapshot: WatchedFileContent | null = null;
let fileListChangeCallback: FileListChangeCallback | undefined;
let fileContentChangeCallback: FileContentChangeCallback | undefined;
let refreshPromise: Promise<void> | undefined;
let refreshRequested = false;

export class FileNotFoundError extends Error {
  constructor(id: FileId) {
    super(`File ${JSON.stringify(id)} does not exist.`);
    this.name = 'FileNotFoundError';
  }
}

export function setFileListChangeCallback(callback: FileListChangeCallback): void {
  fileListChangeCallback = callback;
}

export function setFileContentChangeCallback(callback: FileContentChangeCallback): void {
  fileContentChangeCallback = callback;
  if (watchedSnapshot) {
    callback({ ...watchedSnapshot });
  }
}

export async function initializeFileStorage(): Promise<void> {
  await initialize();
}

export async function listFiles(): Promise<readonly FileInfo[]> {
  await initialize();
  return filesSnapshot.map((file) => ({ ...file }));
}

export async function getFileContent(id: FileId): Promise<string | undefined> {
  await initialize();
  const database = await getDatabase();
  const transaction = database.transaction(FILES_STORE, 'readonly');
  const completion = transactionComplete(transaction);
  const recordRequest = requestResult(transaction.objectStore(FILES_STORE).get(id));
  const [record] = await Promise.all([recordRequest, completion]);
  return isFileRecord(record) ? record.content : undefined;
}

function generateId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID !== 'undefined') {
    return crypto.randomUUID();
  } else {
    return (Date.now() - 1797004838322).toString(16) + Math.floor(Math.random() * 0xFFFFFFFF).toString(16);
  }
}

export async function createFile(name: string, order: number, content = ''): Promise<FileId> {
  assertValidOrder(order);
  const id = generateId();
  await writeFileStore(async (store) => {
    await requestResult(store.add({ id, name, order, content } satisfies FileRecord));
    return { value: id, changed: true, error: null };
  });
  return id;
}

export async function setFileContent(id: FileId, content: string): Promise<void> {
  await writeFileStore(async (store) => {
    const record = await requestResult(store.get(id));
    if (!isFileRecord(record)) {
      return { value: undefined, changed: false, error: new FileNotFoundError(id) };
    }
    if (record.content === content) {
      return { value: undefined, changed: false, error: null };
    }
    await requestResult(store.put({ ...record, content }));
    return { value: undefined, changed: true, error: null };
  });
}

export async function renameFile(id: FileId, name: string, order: number): Promise<void> {
  assertValidOrder(order);
  await writeFileStore(async (store) => {
    const record = await requestResult(store.get(id));
    if (!isFileRecord(record)) {
      return { value: undefined, changed: false, error: new FileNotFoundError(id) };
    }
    if (record.name === name && record.order === order) {
      return { value: undefined, changed: false, error: null };
    }
    await requestResult(store.put({ ...record, name, order }));
    return { value: undefined, changed: true, error: null };
  });
}

export async function reorderFiles(ids: readonly FileId[]): Promise<void> {
  const requestedIds = new Set(ids);
  if (requestedIds.size !== ids.length) {
    throw new RangeError('File IDs to reorder must be unique.');
  }

  await writeFileStore(async (store) => {
    const records = (await requestResult(store.getAll()))
      .filter(isFileRecord)
      .sort((left, right) => left.order - right.order);
    const recordsById = new Map(records.map((record) => [record.id, record]));
    const reorderedRecords: FileRecord[] = [];

    for (const id of ids) {
      const record = recordsById.get(id);
      if (!record) {
        return {
          value: undefined,
          changed: false,
          error: new FileNotFoundError(id),
        };
      }
      reorderedRecords.push(record);
    }

    for (const record of records) {
      if (!requestedIds.has(record.id)) {
        reorderedRecords.push(record);
      }
    }

    const changed = reorderedRecords.some((record, order) => record.order !== order);
    if (!changed) {
      return { value: undefined, changed: false, error: null };
    }

    for (const [order, record] of reorderedRecords.entries()) {
      await requestResult(store.put({ ...record, order }));
    }
    return { value: undefined, changed: true, error: null };
  });
}

export async function deleteFile(id: FileId): Promise<void> {
  await writeFileStore(async (store) => {
    const record = await requestResult(store.get(id));
    if (!isFileRecord(record)) {
      return { value: undefined, changed: false, error: null };
    }
    await requestResult(store.delete(id));
    return { value: undefined, changed: true, error: null };
  });
}

export async function setWatchedFile(id: FileId | null): Promise<void> {
  await initialize();
  watchedFileId = id;
  await refreshFromDatabase();
}

function initialize(): Promise<void> {
  if (!initializationPromise) {
    startBroadcastChannel();
    initializationPromise = (async () => {
      const database = await getDatabase();
      applySnapshot(await readSnapshot(database), true);
    })();
  }
  return initializationPromise;
}

function getDatabase(): Promise<IDBDatabase> {
  if (!databasePromise) {
    databasePromise = openDatabase();
  }
  return databasePromise;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(FILES_STORE)) {
        database.createObjectStore(FILES_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open file storage.'));
    request.onblocked = () => reject(new Error('Opening file storage is blocked by another tab.'));
  });
}

function startBroadcastChannel(): void {
  channel = new BroadcastChannel(CHANNEL_NAME);
  channel.onmessage = (event: MessageEvent<{ type?: string }>) => {
    if (event.data?.type === CHANGE_MESSAGE.type) {
      refreshAfterExternalChange();
    }
  };
  window.addEventListener('focus', refreshAfterExternalChange);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      refreshAfterExternalChange();
    }
  });
}

function refreshAfterExternalChange(): void {
  void refreshFromDatabase().catch((error: unknown) => {
    console.error('Could not refresh file storage after an external change.', error);
  });
}

async function refreshFromDatabase(): Promise<void> {
  await initialize();
  refreshRequested = true;
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    while (refreshRequested) {
      refreshRequested = false;
      applySnapshot(await readSnapshot(await getDatabase()), true);
    }
  })().finally(() => {
    refreshPromise = undefined;
    if (refreshRequested) {
      refreshAfterExternalChange();
    }
  });

  return refreshPromise;
}

async function readSnapshot(database: IDBDatabase): Promise<StorageSnapshot> {
  const watchId = watchedFileId;
  const transaction = database.transaction(FILES_STORE, 'readonly');
  const store = transaction.objectStore(FILES_STORE);
  const completion = transactionComplete(transaction);
  const files = cursorFileList(store);
  const watchedRecord = watchId === null
    ? Promise.resolve(undefined)
    : requestResult(store.get(watchId));
  const [fileList, watched] = await Promise.all([files, watchedRecord]);
  await completion;

  if (watchId !== watchedFileId) {
    return readSnapshot(database);
  }

  return {
    files: fileList,
    watchedFile: watchId === null
      ? null
      : toWatchedFile(watchId, watched),
  };
}

function cursorFileList(store: IDBObjectStore): Promise<FileInfo[]> {
  return new Promise((resolve, reject) => {
    const files: FileInfo[] = [];
    const request = store.openCursor();
    request.onerror = () => reject(request.error ?? new Error('Could not read the file list.'));
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) {
        files.sort((left, right) => left.order - right.order);
        resolve(files);
        return;
      }

      if (isFileRecord(cursor.value)) {
        files.push({
          id: cursor.value.id,
          name: cursor.value.name,
          order: cursor.value.order,
        });
      }
      cursor.continue();
    };
  });
}

function applySnapshot(snapshot: StorageSnapshot, notify: boolean): void {
  const listChanged = hasSnapshot && !sameFileList(filesSnapshot, snapshot.files);
  const contentChanged = hasSnapshot && !sameWatchedContent(watchedSnapshot, snapshot.watchedFile);

  filesSnapshot = snapshot.files;
  watchedSnapshot = snapshot.watchedFile;
  hasSnapshot = true;

  if (notify && listChanged) {
    fileListChangeCallback?.(filesSnapshot.map((file) => ({ ...file })));
  }
  if (notify && snapshot.watchedFile && contentChanged) {
    fileContentChangeCallback?.({ ...snapshot.watchedFile });
  }
}

function sameFileList(left: readonly FileInfo[], right: readonly FileInfo[]): boolean {
  if (left.length !== right.length) {
    return false;
  }
  const previous = new Map(left.map((file) => [file.id, file]));
  return right.every((file) => {
    const oldFile = previous.get(file.id);
    return oldFile?.name === file.name && oldFile.order === file.order;
  });
}

function sameWatchedContent(
  left: WatchedFileContent | null,
  right: WatchedFileContent | null,
): boolean {
  return left?.id === right?.id && left?.content === right?.content;
}

function toWatchedFile(
  id: FileId,
  value: unknown,
): WatchedFileContent {
  return isFileRecord(value)
    ? {
      id,
      name: value.name,
      order: value.order,
      content: value.content,
    }
    : { id, name: null, order: null, content: null };
}

function isFileRecord(value: unknown): value is FileRecord {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Partial<FileRecord>;
  return (typeof record.id === 'string' || typeof record.id === 'number')
    && typeof record.name === 'string'
    && typeof record.order === 'number'
    && Number.isFinite(record.order)
    && typeof record.content === 'string';
}

function assertValidOrder(order: number): void {
  if (!Number.isFinite(order)) {
    throw new RangeError('File order must be a finite number.');
  }
}

async function writeFileStore<T>(
  operation: (store: IDBObjectStore) => Promise<WriteResult<T>>,
): Promise<T> {
  await initialize();
  const database = await getDatabase();
  const transaction = database.transaction(FILES_STORE, 'readwrite');
  const completion = transactionComplete(transaction);
  const operationResult = operation(transaction.objectStore(FILES_STORE));
  const [result] = await Promise.all([operationResult, completion]);

  if (result.error) {
    throw result.error;
  }
  if (result.changed) {
    channel?.postMessage(CHANGE_MESSAGE);
    await refreshFromDatabase();
  }
  return result.value;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed.'));
  });
}

function transactionComplete(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB transaction failed.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB transaction aborted.'));
  });
}
