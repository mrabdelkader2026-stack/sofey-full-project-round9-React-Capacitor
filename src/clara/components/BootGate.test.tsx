import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SofeyBootFallback, SofeyErrorBoundary } from './BootGate';

function Boom(): React.ReactNode {
  throw new Error('chunk failed to load');
}

describe('Sofey boot gate', () => {
  it('shows branded loading fallback, not an empty screen', () => {
    render(<SofeyBootFallback />);
    expect(screen.getByRole('status', { name: /Loading Sofey/ })).toBeTruthy();
    expect(screen.getByText('Sofey')).toBeTruthy();
  });

  it('renders children when nothing throws', () => {
    render(
      <SofeyErrorBoundary>
        <p>Living Stage</p>
      </SofeyErrorBoundary>,
    );
    expect(screen.getByText('Living Stage')).toBeTruthy();
  });

  it('shows error detail + Retry when the app fails to boot', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <SofeyErrorBoundary>
        <Boom />
      </SofeyErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText(/chunk failed to load/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    spy.mockRestore();
  });
});
