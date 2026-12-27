import { isApiError } from '@/lib/errors';

/**
 * A creation that found the name taken. Nothing was written, unless `written` says that the object
 * appeared between the check and the write.
 */
export class AlreadyExistsError extends Error {
  constructor(
    what: string,
    readonly written = false,
  ) {
    super(
      written
        ? `${what} was created by somebody else at the same moment, and IRIS may have changed it to the values of this form. Open it and compare before anyone relies on it.`
        : `${what} already exists. Nothing was changed: choose another name, or open it to edit it.`,
    );
    this.name = 'AlreadyExistsError';
  }
}

/** Whether the read finds the object: a 404 is the only answer that says it does not exist. */
export async function exists(read: () => Promise<unknown>): Promise<boolean> {
  try {
    await read();
    return true;
  } catch (e) {
    if (isApiError(e) && e.isNotFound) return false;
    throw e;
  }
}

/**
 * Create, and never overwrite. PUT of the SysAdmin API creates an object or modifies the one that
 * has the name, and the API has no way to ask for the first only. So the object is looked for just
 * before the write, by the server's own rules for names (`Read` by name; it folds case where IRIS
 * does), and nothing is sent when it is there. What remains is another person creating the same name
 * in the instant between. IRIS then either refuses the later one (500, `ERROR #5805: ID key not unique`) and
 * keeps the first, or answers 200 instead of 201, having modified it; the error says which.
 */
export async function createOnly<T extends { response: Response }>(
  what: string,
  present: () => Promise<unknown>,
  write: () => Promise<T>,
): Promise<T> {
  if (await exists(present)) throw new AlreadyExistsError(what);
  const answer = await write().catch((e: unknown) => {
    if (isApiError(e) && [e.summary, ...e.errors].some((text) => text.includes('#5805')))
      throw new AlreadyExistsError(what);
    throw e;
  });
  if (answer.response.status === 200) throw new AlreadyExistsError(what, true);
  return answer;
}
