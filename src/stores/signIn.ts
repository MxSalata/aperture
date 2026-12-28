import { SignedOutError } from '@/lib/errors';

/**
 * The sign-in a piece of work belongs to. A tab holds one session after another, on one instance or
 * on several, and a request can outlast the session it was made in. So everything that waits for an
 * instance takes the sign-in it starts under and waits through it; when that ends, by a sign-out or
 * by the next sign-in, every such wait ends at once with a `SignedOutError`. Nothing is then sent
 * again with another account's token or password, no late answer reaches what the next session shows,
 * and a run of several changes stops where it is.
 *
 * What is already on its way depends on what it does: a read is aborted; a change is left to finish,
 * because breaking it off could leave it half done on the instance, and only its answer is dropped.
 *
 * Nothing is sent between two sessions: after a sign-out the ended sign-in stays the current one, and
 * the next takes its place only once the instance has said yes to it. That gap is what stops a run of
 * changes that forgives each step its failure: all its remaining steps fail in the gap.
 */
export interface SignIn {
  readonly over: boolean;
  /** Throws once it is over. Call it before sending or keeping anything, and first in a `catch`. */
  check(): void;
  /** Settles as `work` does, but is rejected the moment the sign-in ends. */
  wait<T>(work: Promise<T>): Promise<T>;
  /**
   * `fetch` for as long as the sign-in lasts. `read` says whether the request may be broken off when
   * it ends; a GET may, and a POST only when its caller knows that it changes nothing.
   */
  fetch(request: Request | string, init?: RequestInit, read?: boolean): Promise<Response>;
  /** Notes a change that is sent without `fetch`. Call what it returns once the answer is in. */
  sending(method: string, url: string): () => void;
  /** The changes on their way, as "POST /api/…": when it ends now, nobody learns what came of them. */
  readonly unanswered: string[];
  /** Aborted when it ends: for a read that is sent elsewhere. */
  readonly signal: AbortSignal;
}

function create(): SignIn & { end(reason?: string): void } {
  const ending = new AbortController();
  const changes = new Set<{ name: string }>();
  let why: string | undefined;
  const { signal } = ending;
  const check = () => {
    if (signal.aborted) throw new SignedOutError(why);
  };
  const wait = <T>(work: Promise<T>) =>
    new Promise<T>((resolve, reject) => {
      const ended = () => reject(new SignedOutError(why));
      const settle = (how: () => void) => {
        signal.removeEventListener('abort', ended);
        how();
      };
      if (signal.aborted) ended();
      else signal.addEventListener('abort', ended, { once: true });
      work.then(
        (value) => settle(() => resolve(value)),
        (error: unknown) => settle(() => reject(error as Error)),
      );
    });
  const sending = (method: string, url: string) => {
    const change = { name: `${method} ${new URL(url, 'http://placeholder.local').pathname}` };
    changes.add(change);
    return () => void changes.delete(change);
  };
  return {
    signal,
    get over() {
      return signal.aborted;
    },
    get unanswered() {
      return [...changes].map((c) => c.name);
    },
    sending,
    check,
    wait,
    fetch: async (request, init, read) => {
      check();
      const method = (init?.method ?? (request instanceof Request ? request.method : 'GET')).toUpperCase();
      if (read ?? (method === 'GET' || method === 'HEAD')) return wait(fetch(request, { ...init, signal }));
      const answered = sending(method, typeof request === 'string' ? request : request.url);
      return wait(fetch(request, init).finally(answered));
    },
    end: (reason) => {
      why ??= reason;
      ending.abort();
    },
  };
}

let current = create();
/** The sign-in the instance has not yet said yes to. */
let next: ReturnType<typeof create> | null = null;

/** The sign-in what starts now belongs to; over while nobody is signed in. */
export const currentSignIn = (): SignIn => current;

/** Ends the session, or the attempt to sign in, and all that runs for it; `reason` is what that is told. */
export function endSignIn(reason?: string): void {
  next?.end(reason);
  next = null;
  current.end(reason);
}

/** An attempt to sign in: it ends what came before, and requests go out under it once confirmed. */
export function beginSignIn(): SignIn {
  endSignIn();
  next = create();
  return next;
}

/** The instance has said yes to the attempt. */
export function confirmSignIn(): void {
  if (!next) throw new SignedOutError();
  current = next;
  next = null;
}

/** A wait between two polls: it ends with the sign-in, so the next poll is not sent in another session. */
export const pause = (ms: number): Promise<void> =>
  current.wait(new Promise<void>((resolve) => setTimeout(resolve, ms)));
