import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SandboxExperiment from './SandboxExperiment.tsx';

const sandboxMock = vi.hoisted(() => ({
  reloadSandbox: vi.fn(async () => {}),
}));

vi.mock('./sandbox.ts', () => ({
  initializeSandbox: vi.fn(async () => {}),
  reloadSandbox: sandboxMock.reloadSandbox,
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('SandboxExperiment', () => {
  it('reloads the sandbox when its Reload button is clicked', async () => {
    render(<SandboxExperiment />);

    const reloadButton = await screen.findByRole('button', { name: 'Reload' });
    await waitFor(() => expect((reloadButton as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(reloadButton);

    await waitFor(() => expect(sandboxMock.reloadSandbox).toHaveBeenCalledOnce());
  });
});
