import { useEffect, useRef, useState } from 'react';
import { initializeSandbox, run } from './sandboxClient.ts';

interface SandboxOutputProps {
  code: string;
  enabled: boolean;
}

export default function SandboxOutput({ code, enabled }: SandboxOutputProps) {
  const frameHostRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  useEffect(() => {
    if (!ready || !enabled) return;
    const timeout = window.setTimeout(() => {
      void run(code).then(() => setError(null)).catch((runError: unknown) => {
        setError(errorToString(runError));
      });
    }, 200);
    return () => window.clearTimeout(timeout);
  }, [code, enabled, ready]);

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
