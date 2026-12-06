import { describe, expect, it, vi } from 'vitest';
import { BACKENDS, run } from '../../../src/run';

vi.mock('../../../src/runtime/natives', () => ({
  NATIVE_FUNCTIONS: [
    {
      name: 'join',
      arity: 2,
      implementation: (args: unknown[]) => args.join('+'),
    },
  ],
}));

describe.each(BACKENDS)('%s: a native function with arguments', (backend) => {
  it('receives exactly the arguments of the call', () => {
    const result = run('var before = 7; print join("a", "b");', { backend });

    expect(result.output).toEqual(['a+b']);
  });

  it('leaves the stack below the call untouched', () => {
    const result = run(
      '{ var x = "x"; var y = join(x, "z"); print x; print y; }',
      {
        backend,
      },
    );

    expect(result.output).toEqual(['x', 'x+z']);
  });
});
