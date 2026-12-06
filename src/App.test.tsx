import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from './App.tsx';

describe('QRE playground starter page', () => {
  it('renders a Blueprint button and updates after a click', () => {
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: 'Run example' }));

    expect(screen.getByRole('status').textContent).toBe('Example run 1');
  });
});
