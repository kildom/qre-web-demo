import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import App from './App.tsx';

afterEach(() => cleanup());

describe('QRE playground starter page', () => {
  it('renders a Blueprint button and updates after a click', () => {
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: 'Run example' }));

    expect(screen.getByRole('status').textContent).toBe('Example run 1');
  });

  it('mounts the test editor and allows switching its language', async () => {
    render(<App />);

    expect(await screen.findByLabelText('Code editor')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'TypeScript' }));

    expect(screen.getByText(/typescript$/)).toBeTruthy();
  });
});
