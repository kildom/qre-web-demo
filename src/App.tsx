import { useState } from 'react';
import { Button, Card, H1, H5 } from '@blueprintjs/core';

export default function App() {
  const [runCount, setRunCount] = useState(0);

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#main" aria-label="QRE Playground home">
          <span className="brand-mark">Q</span>
          <span>QRE Playground</span>
        </a>
        <span className="topbar-note">QUICK REGULAR EXPRESSIONS</span>
      </header>

      <section className="welcome" id="main">
        <p className="eyebrow">A NEW PLAYGROUND IS TAKING SHAPE</p>
        <H1>Regular expressions, made readable.</H1>
        <p className="intro">
          Explore Quick Regular Expressions, a more expressive syntax for JavaScript regular
          expressions.
        </p>

        <Card className="example-card" elevation={0}>
          <div className="card-heading">
            <div>
              <p className="eyebrow">FIRST LOOK</p>
              <H5>Try the sample control</H5>
            </div>
            <span className="status-dot" aria-label="Ready" />
          </div>
          <p className="card-copy">
            This starter page is ready for the editor and sandbox to be added in later steps.
          </p>
          <Button
            intent="primary"
            icon="play"
            onClick={() => setRunCount((count) => count + 1)}
          >
            Run example
          </Button>
          {runCount > 0 && (
            <p className="run-result" role="status">
              Example run {runCount}
            </p>
          )}
        </Card>
      </section>
    </main>
  );
}
