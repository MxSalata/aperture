import { Container } from '@mantine/core';
import { modals } from '@mantine/modals';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { useSession } from '@/stores/session';
import { PageSkeleton } from '@/components/PageSkeleton';
import { ErrorAlert } from '@/components/ErrorAlert';
import { rejectsSession } from '@/lib/errors';
import { claimSession, DUPLICATE_TAB_REASON } from '@/stores/sessionLock';
import { currentSignIn } from '@/stores/signIn';

/** A restored JWT session that another live tab already holds (this tab is a copy of it). */
class CopiedTabError extends Error {}

/**
 * Gate for all authenticated routes. On a fresh page load with a persisted
 * session it re-validates the token by calling `GET /info`.
 */
export function RequireAuth() {
  const status = useSession((s) => s.status);
  const mode = useSession((s) => s.mode);
  const info = useSession((s) => s.info);
  const connectionId = useSession((s) => s.connectionId);
  const baseUrl = useSession((s) => s.baseUrl);
  const loadInfo = useSession((s) => s.loadInfo);
  const logout = useSession((s) => s.logout);
  const location = useLocation();

  const validation = useQuery({
    queryKey: ['session', 'validate', connectionId, baseUrl],
    enabled: status === 'authenticated',
    queryFn: async () => {
      const { mode, sessionKey } = useSession.getState();
      const signIn = currentSignIn();
      if (mode === 'jwt' && sessionKey && (await signIn.wait(claimSession(sessionKey))) === 'taken')
        throw new CopiedTabError(DUPLICATE_TAB_REASON);
      return loadInfo();
    },
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  });

  useEffect(() => {
    // A copy gives up its tokens here only: a remote logout would end the original tab's session.
    if (validation.error instanceof CopiedTabError)
      void logout({ reason: DUPLICATE_TAB_REASON, remote: false });
    else if (validation.isError && rejectsSession(validation.error)) {
      void logout({ reason: 'Your session is no longer valid. Please sign in again.', remote: false });
    }
  }, [validation.isError, validation.error, logout]);

  // A confirmation still open asks about the session that has ended: it is not left for the next one.
  useEffect(() => {
    if (status !== 'authenticated') modals.closeAll();
  }, [status]);

  if (status !== 'authenticated') {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
  // A restored JWT session is not used before this tab's claim on it is settled: a copied tab that
  // refreshed the token its original holds would get both sessions revoked. Basic has no such risk.
  const copied = validation.error instanceof CopiedTabError;
  if (copied || (validation.isPending && (!info || mode === 'jwt')))
    return <PageSkeleton label="Connecting…" />;
  // The instance is unreachable and nothing was restored to show: say so and keep the session.
  if (!info && validation.isError && !rejectsSession(validation.error))
    return (
      <Container size="sm" py={80}>
        <ErrorAlert
          title="Cannot reach the instance"
          error={validation.error}
          onRetry={() => void validation.refetch()}
        />
      </Container>
    );
  return <Outlet />;
}
