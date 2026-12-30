import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { SystemHealthCard } from '../DashboardCards';

describe('the system health card', () => {
  it.each([
    [true, 'Running'],
    [false, 'Reported stopped'],
  ])('shows the system monitor as IRIS reports it: %s', (SystemMonitor, badge) => {
    render(
      <MantineProvider env="test">
        <MemoryRouter>
          <SystemHealthCard
            d={{ Status: { SystemMonitor } } as Parameters<typeof SystemHealthCard>[0]['d']}
          />
        </MemoryRouter>
      </MantineProvider>,
    );
    expect(screen.getByText('System monitor').parentElement).toHaveTextContent(`System monitor${badge}`);
  });
});
