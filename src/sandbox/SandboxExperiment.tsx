import { useEffect, useRef, useState } from 'react';
import { Button, Card, H5 } from '@blueprintjs/core';
import { initializeSandbox, reloadSandbox, run } from './sandboxClient.ts';

export default function SandboxExperiment() {
  const frameHostRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const frameHost = frameHostRef.current;
    if (!frameHost) {
      throw new Error('Could not find the sandbox iframe host element.');
    }

    let active = true;

    void initializeSandbox(frameHost)
      .then(async () => {
        if (!active) return;
        setReady(true);
        await run("import qre from 'qre@beta'; globalThis.console.log('start', typeof console); console.log('This is test!'); console.log(qre); console.log(qre`@ignore-case; 'Hello World!'`)", '[internal]/SandboxExperiment.js');
        console.log("aaa");
      })
      .catch((initializationError: unknown) => {
        if (active) {
          setError(errorToString(initializationError));
        }
      });

    return () => {
      active = false;
    };
  }, []);

  async function reloadSandboxFrame(): Promise<void> {
    if (!ready || reloading) {
      return;
    }

    setReloading(true);
    setError(null);
    try {
      await reloadSandbox();
    } catch (reloadError) {
      setError(errorToString(reloadError));
    } finally {
      setReloading(false);
    }
  }

  return (
    <Card className="sandbox-card" elevation={0}>
      <div className="sandbox-toolbar">
        <div>
          <p className="eyebrow">SANDBOX EXPERIMENT</p>
          <H5>Iframe sandbox</H5>
        </div>
        <Button
          icon="refresh"
          onClick={() => void reloadSandboxFrame()}
          disabled={!ready || reloading}
        >
          Reload
        </Button>
      </div>
      <div className="sandbox-frame-host" ref={frameHostRef} />
      {error && <p className="sandbox-error" role="alert">{error}</p>}
    </Card>
  );
}

function errorToString(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
