import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@blueprintjs/core/lib/css/blueprint.css';
import './styles.css';
import App from './App.tsx';

const rootElement = document.getElementById('app-root');

if (!rootElement) {
  throw new Error('Could not find the app root element.');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
