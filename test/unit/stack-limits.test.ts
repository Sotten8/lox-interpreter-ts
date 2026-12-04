import { describe, expect, it } from 'vitest';
import { BACKENDS, run } from '../../src/run';

describe.each(BACKENDS)('%s: recursion past any real limit', (backend) => {
  it('ends an endless recursion with a Lox error', () => {
    const result = run('fun f() {\n  f();\n}\nf();', {
      backend,
      maxCallDepth: Number.MAX_SAFE_INTEGER,
    });

    expect(result).toEqual({
      output: [],
      errors: ['Stack overflow.\n[line 2]'],
      exitCode: 70,
    });
  });
});

describe('run: size of the VM stack', () => {
  const locals = Array.from({ length: 200 }, (_, i) => `var v${i};`).join('');
  const descend = (depth: number) =>
    run(
      `fun down(n) { ${locals} if (n > 0) down(n - 1); }\ndown(${depth}); print "back";`,
      { backend: 'vm', maxCallDepth: 100_000 },
    );

  it('allows a deep recursion that fits', () => {
    expect(descend(4000)).toEqual({
      output: ['back'],
      errors: [],
      exitCode: 0,
    });
  });

  it('stops a recursion that fills the stack before the call limit', () => {
    expect(descend(6000)).toEqual({
      output: [],
      errors: ['Stack overflow.\n[line 1]'],
      exitCode: 70,
    });
  });
});
