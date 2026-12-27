import { describe, expect, it, vi } from 'vitest';
import { AlreadyExistsError, createOnly } from '../createOnly';
import { ApiError } from '@/lib/errors';

const failure = (status: number) => Promise.reject(new ApiError({ status, message: 'refused' } as never));
const written = (status: number) =>
  vi.fn(() => Promise.resolve({ response: new Response(null, { status }) }));

describe('createOnly: Create never overwrites', () => {
  it('writes when a 404 says the name is free', async () => {
    const write = written(201);
    await createOnly('Role "A"', () => failure(404), write);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('sends nothing when the object is there', async () => {
    const write = written(200);
    await expect(createOnly('Role "A"', () => Promise.resolve({}), write)).rejects.toThrow(
      'Role "A" already exists. Nothing was changed',
    );
    expect(write).not.toHaveBeenCalled();
  });

  it('sends nothing when the check itself fails: that is no proof the name is free', async () => {
    const write = written(201);
    await expect(createOnly('Role "A"', () => failure(403), write)).rejects.toThrow(ApiError);
    expect(write).not.toHaveBeenCalled();
  });

  it('says so when somebody created it between the check and the write', async () => {
    const error = await createOnly('Role "A"', () => failure(404), written(200)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AlreadyExistsError);
    expect((error as AlreadyExistsError).written).toBe(true);
    expect((error as Error).message).toMatch(/created by somebody else in the moment/);
  });
});
