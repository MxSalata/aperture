import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import LoginPage from '../LoginPage';
import { server } from '@/mocks/node';

describe('the sign-in page', () => {
  it('names the accounts as those of the demo, and says what a new IRIS needs when a password is refused', async () => {
    server.use(
      http.post('*/api/admin/login', () => new HttpResponse(null, { status: 401 })),
      http.get('*/api/admin/info', () => new HttpResponse(null, { status: 401 })),
    );
    render(
      <MantineProvider env="test">
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <LoginPage />
          </MemoryRouter>
        </QueryClientProvider>
      </MantineProvider>,
    );
    expect(screen.getByText(/^Accounts of the demo:/)).toBeInTheDocument();
    expect(screen.queryByText(/may have to be changed first/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/Username/), { target: { value: '_SYSTEM' } });
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: 'SYS' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText(/may have to be changed first/)).toHaveTextContent(
      '/csp/sys/UtilHome.csp',
    );
  });
});
