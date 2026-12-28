import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { MemoryRouter } from 'react-router';
import { DataTable, type ColumnDef } from '../DataTable';
import { downloadText } from '@/lib/download';

vi.mock('@/lib/download', () => ({ downloadText: vi.fn() }));

interface Row {
  name: string;
  n: number;
}
const rows: Row[] = [
  { name: 'alpha', n: 1 },
  { name: 'beta', n: 2 },
];
const columns: ColumnDef<Row, unknown>[] = [
  { accessorKey: 'name', header: 'Name' },
  { accessorKey: 'n', header: 'N' },
];

const mount = (ui: React.ReactNode, entries = ['/']) =>
  render(
    <MantineProvider>
      <MemoryRouter initialEntries={entries}>{ui}</MemoryRouter>
    </MantineProvider>,
  );

describe('DataTable', () => {
  it('tells "no rows at all" apart from "nothing matches the filter"', async () => {
    mount(<DataTable data={rows} columns={columns} emptyMessage="No locks held on this instance" />);
    expect(screen.getByText('alpha')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filter rows'), { target: { value: 'zzz' } });
    expect(await screen.findByText(/No rows match/)).toBeInTheDocument();
    expect(screen.queryByText('No locks held on this instance')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }));
    expect(await screen.findByText('alpha')).toBeInTheDocument();
  });

  it("shows the caller's empty message when the server returned nothing", () => {
    mount(<DataTable data={[]} columns={columns} emptyMessage="No locks held on this instance" />);
    expect(screen.getByText('No locks held on this instance')).toBeInTheDocument();
  });

  it('restores a shared view from the URL when keyed', () => {
    mount(<DataTable stateKey="t" data={rows} columns={columns} />, ['/?q=beta&sort=-n']);
    expect(screen.getByText('beta')).toBeInTheDocument();
    expect(screen.queryByText('alpha')).toBeNull();
    expect(screen.getByRole('columnheader', { name: 'N' })).toHaveAttribute('aria-sort', 'descending');
  });

  it('sorts from the keyboard: each sortable header is a button', () => {
    mount(<DataTable data={rows} columns={columns} />);
    const sortName = screen.getByRole('button', { name: 'Name' });
    sortName.focus();
    expect(sortName).toHaveFocus();
    // Enter or Space on a button is a click (text sorts ascending first, numbers descending first).
    fireEvent.click(sortName);
    expect(screen.getByRole('columnheader', { name: 'Name' })).toHaveAttribute('aria-sort', 'ascending');
    fireEvent.click(sortName);
    expect(screen.getByRole('columnheader', { name: 'Name' })).toHaveAttribute('aria-sort', 'descending');
  });

  it('exposes clickable rows as buttons named by their cells, with the short label kept for tooling', () => {
    mount(
      <DataTable data={rows} columns={columns} onRowClick={() => {}} getRowLabel={(r) => `Open ${r.name}`} />,
    );
    const row = screen.getByRole('button', { name: /^alpha\b/ });
    expect(row).toHaveAttribute('tabindex', '0');
    expect(row).not.toHaveAttribute('aria-label');
    expect(row).toHaveAttribute('data-row-label', 'Open alpha');
  });

  it('exports no secret: neither under a secret key, nor in a row named after one', () => {
    const settings = [
      { Name: 'ApiKey', Value: 'hunter2', DefaultValue: 'hunter1' },
      { Name: 'PoolSize', Value: '2', DefaultValue: '1' },
    ];
    mount(
      <DataTable
        data={settings}
        columns={[
          { accessorKey: 'Name', header: 'Setting' },
          { accessorKey: 'Value', header: 'Value' },
          { accessorKey: 'DefaultValue', header: 'Default' },
        ]}
        exportName="settings"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /CSV/ }));
    const text = vi.mocked(downloadText).mock.lastCall![1];
    expect(text).not.toContain('hunter');
    expect(text.slice(1).split('\r\n')).toEqual([
      'Setting,Value,Default',
      'ApiKey,••••••••,••••••••',
      'PoolSize,2,1',
      '',
    ]);
  });
});
