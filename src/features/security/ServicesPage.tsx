import {
  ActionIcon,
  Button,
  Checkbox,
  Group,
  Modal,
  Stack,
  Switch,
  TagsInput,
  TextInput,
  Tooltip,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { useForm } from '@mantine/form';
import { useQuery } from '@tanstack/react-query';
import { IconPencil } from '@tabler/icons-react';
import { useState } from 'react';
import { api, result, run, useApiMutation } from '@/api/hooks';
import { putBody, sendsOnlyChanges } from '@/api/partialPut';
import type { ServiceList } from '@/api/types';
import { PageHeader } from '@/components/PageHeader';
import { RefreshControl } from '@/components/RefreshControl';
import { DataTable, stop, type ColumnDef } from '@/components/DataTable';
import { renderValue } from '@/components/KeyValueList';
import { notifyError } from '@/lib/notify';
import { AUTHE_FLAGS, applyFlags, bitsToFlags, secKeys, serviceEnabled } from './keys';
import { reviewChanges } from '@/components/ReviewChanges';

type Row = ServiceList[number];

const readService = (name: string) =>
  result(api().GET('/v2/security/service', { params: { query: { name } } }));

export default function ServicesPage() {
  const list = useQuery({
    queryKey: secKeys.services,
    queryFn: () => result(api().GET('/v2/security/services')),
  });
  const [opened, { open, close }] = useDisclosure(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [before, setBefore] = useState<Record<string, unknown> | undefined>(undefined);
  const form = useForm({
    initialValues: { Description: '', Enabled: true, flags: [] as string[], ClientSystems: [] as string[] },
  });
  const toBody = (v: typeof form.values) => ({
    Enabled: v.Enabled,
    AutheEnabled: applyFlags(before?.AutheEnabled as number | undefined, v.flags.map(Number)),
    ClientSystems: v.ClientSystems,
  });
  const toggle = useApiMutation(
    (v: { name: string; enabled: boolean }) =>
      run(
        api().PUT('/v2/security/service', {
          params: { query: { name: v.name } },
          body: { Enabled: v.enabled },
        }),
        'PUT',
      ),
    { invalidate: [secKeys.services], success: (_d, v) => `${v.name} ${v.enabled ? 'enabled' : 'disabled'}` },
  );
  const save = useApiMutation(
    (body: Partial<ReturnType<typeof toBody>>) =>
      run(api().PUT('/v2/security/service', { params: { query: { name: editing ?? '' } }, body }), 'PUT'),
    { invalidate: [secKeys.services], onSuccess: close },
  );

  const columns: ColumnDef<Row, unknown>[] = [
    { accessorKey: 'Name', header: 'Service', cell: (c) => <b className="mono">{String(c.getValue())}</b> },
    {
      id: 'Enabled',
      accessorFn: (r) => serviceEnabled(r),
      header: 'Enabled',
      cell: ({ row }) => (
        <Switch
          size="xs"
          checked={serviceEnabled(row.original)}
          onClick={stop}
          onChange={(e) => toggle.mutate({ name: row.original.Name ?? '', enabled: e.currentTarget.checked })}
          aria-label="Toggle service"
        />
      ),
    },
    { accessorKey: 'Description', header: 'Description' },
    {
      accessorKey: 'AuthenticationMethods',
      header: 'Authentication',
      cell: (c) => renderValue(c.getValue()),
    },
    {
      accessorKey: 'AllowedConnections',
      header: 'Allowed connections',
      cell: (c) => renderValue(c.getValue()),
    },
    { accessorKey: 'Public', header: 'Public' },
    {
      id: 'actions',
      header: '',
      enableSorting: false,
      cell: ({ row }) => (
        <Tooltip label="Edit">
          <ActionIcon
            size="sm"
            variant="subtle"
            aria-label="Edit"
            onClick={async (e) => {
              stop(e);
              let d: Awaited<ReturnType<typeof readService>>;
              try {
                d = await readService(row.original.Name ?? '');
              } catch (err) {
                notifyError(err, 'Cannot open the service');
                return;
              }
              setEditing(row.original.Name ?? '');
              setBefore(d as Record<string, unknown>);
              form.setValues({
                Description: d.Description ?? '',
                Enabled: !!d.Enabled,
                flags: bitsToFlags(d.AutheEnabled).map(String),
                ClientSystems: d.ClientSystems ?? [],
              });
              open();
            }}
          >
            <IconPencil size={14} />
          </ActionIcon>
        </Tooltip>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Services"
        description="Entry points into the instance (%Service_Bindings, %Service_WebGateway, …), how they authenticate and which client IPs may use them."
        privileges={['%Admin_Secure:U']}
        actions={
          <RefreshControl screen="services" onRefresh={() => list.refetch()} loading={list.isFetching} />
        }
      />
      <DataTable
        stateKey="services"
        exportName="services"
        data={list.data}
        columns={columns}
        loading={list.isPending}
        error={list.error}
        getRowId={(r) => r.Name ?? ''}
        initialSorting={[{ id: 'Name', desc: false }]}
        dense
      />
      <Modal opened={opened} onClose={close} title={`Edit ${editing}`} centered>
        <form
          onSubmit={form.onSubmit((v) =>
            reviewChanges({
              title: `Review changes to ${editing}`,
              before,
              after: toBody(v) as Record<string, unknown>,
              refetch: () =>
                result(
                  api().GET('/v2/security/service', { params: { query: { name: editing ?? '' } } }),
                ) as Promise<Record<string, unknown>>,
              onlyChanges: sendsOnlyChanges('/v2/security/service'),
              onConfirm: (changed) =>
                save.mutateAsync(
                  putBody('/v2/security/service', toBody(v), changed as Partial<ReturnType<typeof toBody>>),
                ),
            }),
          )}
        >
          <Stack gap="sm">
            <TextInput
              label="Description"
              description="Fixed by IRIS, which answers 200 to a change of it and keeps the old one."
              readOnly
              {...form.getInputProps('Description')}
            />
            <Checkbox label="Enabled" {...form.getInputProps('Enabled', { type: 'checkbox' })} />
            <Checkbox.Group
              label="Allowed authentication methods (AutheEnabled bits)"
              {...form.getInputProps('flags')}
            >
              <Stack gap={4} mt={4}>
                {AUTHE_FLAGS.map((f) => (
                  <Checkbox
                    key={f.bit}
                    value={String(f.bit)}
                    label={`${f.label} (${f.bit})`}
                    description={f.hint}
                  />
                ))}
              </Stack>
            </Checkbox.Group>
            <TagsInput
              label="Allowed client IPs / CIDRs"
              placeholder="10.0.0.0/8"
              {...form.getInputProps('ClientSystems')}
            />
            <Group justify="flex-end">
              <Button variant="default" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" loading={save.isPending}>
                Save
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>
    </>
  );
}
