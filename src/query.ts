import { QueryClient } from '@tanstack/react-query';
import { isApiError, NotSentError, RefusedError, SignedOutError } from '@/lib/errors';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        // The session it was read for has ended.
        if (error instanceof SignedOutError) return false;
        // Refused here: it would be refused again.
        if (error instanceof NotSentError) return false;
        if (isApiError(error)) {
          // One retry after a 401: the client middleware refreshes the JWT in between. A refusal
          // the client has already retried with a fresh token is final.
          if (error.isUnauthorized) return !(error instanceof RefusedError) && failureCount < 1;
          if (error.status >= 400 && error.status < 500) return false;
        }
        return failureCount < 2;
      },
    },
    mutations: { retry: false },
  },
});
