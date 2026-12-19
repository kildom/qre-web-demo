import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FileId } from '../storage/fileStorage.ts';
import { initializeSandbox, reloadSandbox, run, terminateSandbox } from './sandboxClient.ts';

const RUN_DEBOUNCE_MS = 200;
const RUN_TIMEOUT_MS = 5_000;

interface PendingCode {
  source: string;
  revision: number;
  fileId: FileId;
  fileName: string;
}

interface SandboxOutputProps {
  code: string;
  enabled: boolean;
  fileId: FileId | null;
  fileName: string;
}

export default function SandboxOutput({ code, enabled, fileId, fileName }: SandboxOutputProps) {
  const frameHostRef = useRef<HTMLDivElement>(null);
  const latestCodeRef = useRef(code);
  const latestRevisionRef = useRef(0);
  const latestFileIdRef = useRef(fileId);
  const enabledRef = useRef(enabled);
  const pendingCodeRef = useRef<PendingCode | null>(null);
  const sandboxTerminatedRef = useRef(false);
  const sandboxFileIdRef = useRef<FileId | null>(null);
  const isRunningRef = useRef(false);
  const isMountedRef = useRef(false);
  const processPendingRef = useRef<() => void>(() => {});
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (latestCodeRef.current !== code) latestRevisionRef.current++;
    latestCodeRef.current = code;
    latestFileIdRef.current = fileId;
    enabledRef.current = enabled;
  }, [code, enabled, fileId]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      pendingCodeRef.current = null;
    };
  }, []);

  useEffect(() => {
    const frameHost = frameHostRef.current;
    if (!frameHost) {
      throw new Error('Could not find the sandbox iframe host element.');
    }

    let active = true;
    void initializeSandbox(frameHost)
      .then(() => {
        if (active) setReady(true);
      })
      .catch((initializationError: unknown) => {
        if (active) setError(errorToString(initializationError));
      });

    return () => {
      active = false;
    };
  }, []);

  const reloadSandboxAndResetFile = async (): Promise<void> => {
    sandboxTerminatedRef.current = true;
    sandboxFileIdRef.current = null;
    await reloadSandbox();
    sandboxTerminatedRef.current = false;
  };

  const execute = async (
    source: string,
    revision: number,
    runFileId: FileId,
    runFileName: string,
  ): Promise<void> => {
    let timeoutId: number | undefined;
    let recoveryFailed = false;
    try {
      if (sandboxTerminatedRef.current) {
        await reloadSandboxAndResetFile();
      }
      if (
        !enabledRef.current
        || revision !== latestRevisionRef.current
        || runFileId !== latestFileIdRef.current
      ) return;

      if (sandboxFileIdRef.current !== null && sandboxFileIdRef.current !== runFileId) {
        await reloadSandboxAndResetFile();
      }
      if (
        !enabledRef.current
        || revision !== latestRevisionRef.current
        || runFileId !== latestFileIdRef.current
      ) return;

      const timeout = new Promise<'timeout'>((resolve) => {
        timeoutId = window.setTimeout(() => resolve('timeout'), RUN_TIMEOUT_MS);
      });
      sandboxFileIdRef.current = runFileId;
      const result = await Promise.race([run(source, runFileName).then(() => 'complete' as const), timeout]);

      if (result === 'timeout') {
        const newCodeWaiting = enabledRef.current
          && (latestRevisionRef.current !== revision || pendingCodeRef.current !== null);
        if (newCodeWaiting) {
          await reloadSandboxAndResetFile();
        } else {
          await terminateSandbox();
          sandboxTerminatedRef.current = true;
        }
      } else if (isMountedRef.current) {
        setError(null);
      }
    } catch (executionError: unknown) {
      recoveryFailed = true;
      if (isMountedRef.current) setError(errorToString(executionError));
    } finally {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      isRunningRef.current = false;
      if (isMountedRef.current && !recoveryFailed) processPendingRef.current();
    }
  };

  processPendingRef.current = () => {
    if (isRunningRef.current || pendingCodeRef.current === null || !isMountedRef.current) return;
    const pendingCode = pendingCodeRef.current;
    pendingCodeRef.current = null;
    if (
      !enabledRef.current
      || pendingCode.fileId !== latestFileIdRef.current
      || pendingCode.revision !== latestRevisionRef.current
      || pendingCode.source !== latestCodeRef.current
    ) return;
    isRunningRef.current = true;
    void execute(pendingCode.source, pendingCode.revision, pendingCode.fileId, pendingCode.fileName);
  };

  useEffect(() => {
    if (!ready || !enabled || fileId === null) return;
    const timeout = window.setTimeout(() => {
      pendingCodeRef.current = { source: code, revision: latestRevisionRef.current, fileId, fileName };
      processPendingRef.current();
    }, RUN_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timeout);
      pendingCodeRef.current = null;
    };
  }, [code, enabled, fileId, fileName, ready]);

  return (
    <div className="sandbox-output-host">
      <div className="sandbox-output-frame" ref={frameHostRef} />
      {error && <p className="sandbox-output-error" role="alert">{error}</p>}
    </div>
  );
}

function errorToString(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
