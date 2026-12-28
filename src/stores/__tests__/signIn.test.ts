import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { beginSignIn, confirmSignIn, currentSignIn, endSignIn, pause } from '../signIn';

const signIn = () => {
  const attempt = beginSignIn();
  confirmSignIn();
  return attempt;
};
/** Never settles: an instance that does not answer. */
const never = () => new Promise<never>(() => undefined);
const name = (p: Promise<unknown>) =>
  p.then(
    () => 'answered',
    (e: unknown) => (e as Error).name,
  );

describe('what belongs to a sign-in', () => {
  beforeEach(() => void signIn());
  afterEach(() => vi.unstubAllGlobals());

  it('waits like the work itself while the sign-in lasts', async () => {
    expect(await currentSignIn().wait(Promise.resolve(7))).toBe(7);
    await expect(currentSignIn().wait(Promise.reject(new Error('no')))).rejects.toThrow('no');
  });

  it('is told at once when it ends, with the reason, and not when the answer comes', async () => {
    const waiting = currentSignIn().wait(never());
    endSignIn('Your session expired.');
    await expect(waiting).rejects.toMatchObject({ name: 'SignedOutError', summary: 'Your session expired.' });
    // So is whatever asks afterwards, while nobody is signed in.
    expect(await name(currentSignIn().wait(Promise.resolve(7)))).toBe('SignedOutError');
    expect(() => currentSignIn().check()).toThrow('Your session expired.');
    expect(await name(pause(1))).toBe('SignedOutError');
  });

  it('stays over when the next sign-in is in force', async () => {
    const first = currentSignIn();
    const second = signIn();
    expect(currentSignIn()).toBe(second);
    expect([first.over, second.over]).toEqual([true, false]);
    expect(() => first.check()).toThrow('Signed out');
    expect(await currentSignIn().wait(Promise.resolve(7))).toBe(7);
  });

  it('lets nothing out between two sign-ins, until the instance has accepted the second', () => {
    const attempt = beginSignIn();
    expect(currentSignIn().over).toBe(true);
    confirmSignIn();
    expect(currentSignIn()).toBe(attempt);
    // An attempt that was ended meanwhile cannot come into force.
    const overtaken = beginSignIn();
    endSignIn();
    expect(overtaken.over).toBe(true);
    expect(() => confirmSignIn()).toThrow('Signed out');
    expect(currentSignIn().over).toBe(true);
  });

  it('breaks a read off, leaves a change to finish, and drops the answer of both', async () => {
    const signals: Record<string, AbortSignal | undefined> = {};
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      signals[url] = init?.signal ?? undefined;
      return never();
    });
    const { fetch } = currentSignIn();
    const all = [
      fetch('read'),
      fetch('search', { method: 'POST' }, true),
      fetch('change', { method: 'POST' }),
      fetch(new Request('http://a.test/remove', { method: 'DELETE' }), { headers: {} }),
    ].map(name);
    expect(signals.read?.aborted).toBe(false);
    expect(signals.search?.aborted).toBe(false);
    expect(signals.change).toBeUndefined();
    endSignIn();
    expect(signals.read?.aborted).toBe(true);
    expect(signals.search?.aborted).toBe(true);
    expect(await Promise.all(all)).toEqual(Array(4).fill('SignedOutError'));
    // And nothing new goes out.
    expect(await name(fetch('later'))).toBe('SignedOutError');
    expect('later' in signals).toBe(false);
  });
});
