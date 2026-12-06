import { describe, expect, it } from 'vitest';
import { BACKENDS, run } from '../../src/run';

describe.each(BACKENDS)(
  'the format of large and small numbers on %s',
  (backend) => {
    it.each([
      ['700000000', '700000000'],
      ['400000000000000000000', '400000000000000000000'],
      ['5000000000000000000000000', '5e+24'],
      ['987654321098765432109876', '9.876543210987654e+23'],
      ['0.0000004', '4e-7'],
    ])('prints %s as %s', (number, printed) => {
      expect(run(`print ${number};`, { backend }).output).toEqual([printed]);
    });
  },
);
