import {
  Alert,
  Anchor,
  Box,
  Button,
  Center,
  Checkbox,
  Container,
  Divider,
  Group,
  Paper,
  PasswordInput,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
  Title,
  Tooltip,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconAlertCircle, IconFlask, IconInfoCircle, IconLogin, IconServer } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useSession } from '@/stores/session';
import { useReadOnly } from '@/stores/readOnly';
import {
  baseUrlProblem,
  crossOriginWarning,
  pagePolicy,
  normalizeBaseUrl,
  newProfileId,
  nextProfileColor,
  useConnections,
  SAME_ORIGIN_ID,
} from '@/stores/connections';
import { DemoBanner } from '@/features/shell/DemoBanner';
import { DEMO_BUILD, DEMO_PASSWORD, useDemo } from '@/stores/demo';
import { BrandMark } from '@/components/BrandMark';
import { describeError } from '@/lib/errors';
import { APP_NAME, APP_TAGLINE } from '@/theme';

const NEW_ID = '__new__';

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/';
  const login = useSession((s) => s.login);
  const status = useSession((s) => s.status);
  const endedReason = useSession((s) => s.endedReason);
  const profiles = useConnections((s) => s.profiles);
  const lastUsedId = useConnections((s) => s.lastUsedId);
  const upsert = useConnections((s) => s.upsert);
  const setLastUsed = useConnections((s) => s.setLastUsed);
  const demoEnabled = useDemo((s) => s.enabled);
  const enableDemo = useDemo((s) => s.enable);
  const disableDemo = useDemo((s) => s.disable);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const readOnly = useReadOnly((s) => s.readOnly);
  const setReadOnly = useReadOnly((s) => s.setReadOnly);
  // A retried sign-in to a new connection updates the profile the first attempt saved.
  const [pendingProfileId, setPendingProfileId] = useState<string | null>(null);

  const initial = profiles.find((p) => p.id === lastUsedId) ?? profiles[0];
  const form = useForm({
    initialValues: {
      connectionId: initial.id,
      newName: '',
      newBaseUrl: 'http://localhost:52773',
      username: initial.username ?? '_SYSTEM',
      password: '',
      role: '',
      auth: initial.auth as 'auto' | 'jwt' | 'basic',
      persist: true,
    },
    validate: {
      username: (v) => (v.trim() ? null : 'Username is required'),
      password: (v) => (v ? null : 'Password is required'),
      newBaseUrl: (v, values) => (values.connectionId === NEW_ID ? baseUrlProblem(v) : null),
    },
  });
  // Another origin fails in the browser, twice over on the builds with their own policy: say so.
  const newOriginWarning = crossOriginWarning(form.values.newBaseUrl, pagePolicy());

  useEffect(() => {
    if (status === 'authenticated') navigate(from, { replace: true });
  }, [status, navigate, from]);

  const submit = form.onSubmit(async (values) => {
    setError(null);
    setBusy(true);
    try {
      let profile = profiles.find((p) => p.id === values.connectionId);
      if (values.connectionId === NEW_ID) {
        const id = pendingProfileId ?? newProfileId();
        setPendingProfileId(id);
        profile = {
          id,
          name: values.newName.trim() || normalizeBaseUrl(values.newBaseUrl),
          baseUrl: normalizeBaseUrl(values.newBaseUrl),
          auth: values.auth,
          username: values.username,
          color: profiles.find((p) => p.id === id)?.color ?? nextProfileColor(profiles.length),
        };
        upsert(profile);
      } else if (profile) {
        upsert({ ...profile, username: values.username, auth: values.auth });
      }
      if (!profile) throw new Error('Choose a connection');
      // Outside the demo build, a sign-in to any real profile (including "This server") ends the demo
      // first, so the very first request is answered by IRIS and never by the mock.
      if (demoEnabled && !DEMO_BUILD) await disableDemo();
      setLastUsed(profile.id);
      await login({
        connectionId: profile.id,
        baseUrl: profile.baseUrl,
        username: values.username.trim(),
        password: values.password,
        role: values.role.trim() || undefined,
        auth: values.auth,
        persist: values.persist,
      });
      // The effect above navigates once `status` is authenticated; a second navigate() here
      // would interrupt the landing redirect for accounts that cannot use the Dashboard.
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  });

  const tryDemo = async () => {
    setError(null);
    setBusy(true);
    try {
      await enableDemo();
      setLastUsed(SAME_ORIGIN_ID);
      await login({
        connectionId: SAME_ORIGIN_ID,
        baseUrl: '',
        username: '_SYSTEM',
        password: DEMO_PASSWORD,
        auth: 'jwt',
      });
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const demoButton = (
    <Button
      variant={DEMO_BUILD ? 'filled' : 'light'}
      color="grape"
      size={DEMO_BUILD ? 'md' : 'sm'}
      leftSection={<IconFlask size={16} />}
      onClick={tryDemo}
      loading={busy}
      fullWidth
    >
      Try the demo (no IRIS needed)
    </Button>
  );
  const demoAccounts = (
    <Text size="xs" c="dimmed" ta="center">
      Accounts of the demo: <code>_SYSTEM</code>, <code>operator</code>, <code>auditor</code> - password{' '}
      <code>{DEMO_PASSWORD}</code>
    </Text>
  );

  const selectData = [
    ...profiles.map((p) => ({
      value: p.id,
      label: p.baseUrl ? `${p.name} · ${p.baseUrl}` : `${p.name} (same origin)`,
    })),
    { value: NEW_ID, label: '+ New connection…' },
  ];

  return (
    <Box
      mih="100vh"
      style={{
        background:
          'linear-gradient(160deg, var(--mantine-color-aperture-light) 0%, transparent 55%), var(--aperture-page)',
      }}
    >
      {DEMO_BUILD ? <DemoBanner /> : null}
      <Container size={460} py={60}>
        <Center mb="lg">
          <Stack gap={4} align="center">
            <Group gap={10}>
              <BrandMark size={40} />
              <Title order={1} style={{ letterSpacing: -0.5 }}>
                {APP_NAME}
              </Title>
            </Group>
            <Text c="dimmed" size="sm">
              {APP_TAGLINE}
            </Text>
          </Stack>
        </Center>

        <Paper p="lg" radius="lg" shadow="sm">
          <form onSubmit={submit}>
            <Stack gap="sm">
              {endedReason && !error ? (
                <Alert color="yellow" variant="light" icon={<IconInfoCircle size={16} />}>
                  {endedReason}
                </Alert>
              ) : null}
              {error ? (
                <Alert
                  color="red"
                  variant="light"
                  icon={<IconAlertCircle size={16} />}
                  title="Sign-in failed"
                >
                  {error}
                  {/* IRIS answers a password that must be changed first like a wrong one. */}
                  {/^Invalid username or password/.test(error) ? (
                    <Text size="xs" mt={4}>
                      Is this IRIS new, or was the password given by an administrator? Then it may have to be
                      changed first: sign in once to IRIS&rsquo;s own Management Portal
                      (/csp/sys/UtilHome.csp), which asks for a new one.
                    </Text>
                  ) : null}
                </Alert>
              ) : null}

              {DEMO_BUILD ? (
                <>
                  <Text size="sm">
                    This is the online demo: the whole SysAdmin API runs in your browser with a realistic
                    instance behind it, and nothing is sent anywhere.
                  </Text>
                  {demoButton}
                  {demoAccounts}
                  <Divider label="or sign in to an IRIS instance" labelPosition="center" my={4} />
                </>
              ) : null}
              <Select
                label="IRIS instance"
                leftSection={<IconServer size={16} />}
                data={selectData}
                allowDeselect={false}
                {...form.getInputProps('connectionId')}
                onChange={(v) => {
                  form.setFieldValue('connectionId', v ?? SAME_ORIGIN_ID);
                  const p = profiles.find((x) => x.id === v);
                  if (p) {
                    form.setFieldValue('username', p.username ?? form.values.username);
                    form.setFieldValue('auth', p.auth);
                  }
                }}
              />
              {form.values.connectionId === NEW_ID ? (
                <Group grow align="flex-start">
                  <TextInput label="Name" placeholder="Home server" {...form.getInputProps('newName')} />
                  <TextInput
                    label="Base URL"
                    placeholder="/iris-b"
                    {...form.getInputProps('newBaseUrl')}
                    description="What comes before /api/admin: a path prefix on this page's origin, or this origin"
                  />
                </Group>
              ) : null}
              {form.values.connectionId === NEW_ID && newOriginWarning ? (
                <Alert color="yellow" variant="light" p="xs">
                  <Text size="xs">{newOriginWarning}</Text>
                </Alert>
              ) : null}

              <TextInput
                label="Username"
                autoComplete="username"
                data-autofocus
                {...form.getInputProps('username')}
              />
              <PasswordInput
                label="Password"
                autoComplete="current-password"
                {...form.getInputProps('password')}
              />
              <TextInput
                label="Escalation role"
                placeholder="optional, e.g. %All"
                description="A role this account may take on for this session only (IRIS 2026.2 or later)"
                {...form.getInputProps('role')}
              />
              <Stack gap={4}>
                <Text size="sm" fw={500}>
                  Authentication
                </Text>
                <SegmentedControl
                  fullWidth
                  size="xs"
                  data={[
                    { value: 'auto', label: 'Auto' },
                    { value: 'jwt', label: 'JWT (2026.2+)' },
                    { value: 'basic', label: 'Basic' },
                  ]}
                  {...form.getInputProps('auth')}
                />
                <Text size="xs" c="dimmed">
                  Auto tries <code>POST /login</code> for a JWT and falls back to HTTP Basic on older
                  versions.
                </Text>
              </Stack>

              <Checkbox
                size="xs"
                label="Keep me signed in for this browser tab"
                description="A JWT session survives a reload of this tab; a Basic password is never stored, so a reload asks for it again"
                {...form.getInputProps('persist', { type: 'checkbox' })}
              />
              <Checkbox
                size="xs"
                label="Read-only tab"
                description="This tab sends nothing that changes the instance but Aperture's own index of log entries, until you turn it off in the account menu"
                checked={readOnly}
                onChange={(e) => setReadOnly(e.currentTarget.checked)}
              />

              <Button type="submit" leftSection={<IconLogin size={16} />} loading={busy} fullWidth mt="xs">
                Sign in
              </Button>

              {DEMO_BUILD ? null : (
                <>
                  <Divider label="or" labelPosition="center" />
                  <Tooltip
                    label="Runs the whole API in your browser with realistic fake data. Nothing is sent anywhere."
                    multiline
                    maw={300}
                  >
                    {demoButton}
                  </Tooltip>
                  {demoAccounts}
                </>
              )}
            </Stack>
          </form>
        </Paper>

        <Text size="xs" c="dimmed" ta="center" mt="lg">
          Built on the InterSystems IRIS SysAdmin REST API v2 ·{' '}
          <Anchor
            size="xs"
            href="https://github.com/intersystems-community/sysadmin-api-specification"
            target="_blank"
            rel="noreferrer"
          >
            specification
          </Anchor>
        </Text>
      </Container>
    </Box>
  );
}
