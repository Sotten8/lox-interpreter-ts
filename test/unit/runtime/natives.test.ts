import { afterEach, describe, expect, it, vi } from 'vitest';
import { NATIVE_FUNCTIONS } from '../../../src/runtime/natives';

describe('natives', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lists only clock, without parameters', () => {
    expect(
      NATIVE_FUNCTIONS.map(({ name, arity }) => ({ name, arity })),
    ).toEqual([{ name: 'clock', arity: 0 }]);
  });

  it('counts the time of clock in seconds', () => {
    vi.spyOn(Date, 'now').mockReturnValue(2250);
    const clock = NATIVE_FUNCTIONS.find(({ name }) => name === 'clock');
    expect(clock?.implementation([])).toBe(2.25);
  });
});
