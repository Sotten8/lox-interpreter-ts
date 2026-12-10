import { describe, expect, it } from 'vitest';
import { BACKENDS } from '../../src/run';
import { runText } from '../support/run-text';

describe.each(BACKENDS)('%s: recursion past any real limit', (backend) => {
  it('ends an endless recursion with a Lox error', () => {
    const result = runText('fun f() {\n  f();\n}\nf();', {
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

describe('run: recursion with a tall body', () => {
  const source = `fun total(n) { if (n == 0) return 0; return total(n - 1)${' + n'.repeat(400)}; }\nprint total(60);`;

  it('runs out of stack on the tree-walker below the call limit', () => {
    expect(runText(source, { backend: 'tree' })).toEqual({
      output: [],
      errors: ['Stack overflow.\n[line 1]'],
      exitCode: 70,
    });
  });

  it('runs to the end on the VM', () => {
    expect(runText(source, { backend: 'vm' })).toEqual({
      output: ['732000'],
      errors: [],
      exitCode: 0,
    });
  });
});

describe('run: size of the VM stack', () => {
  const locals = Array.from({ length: 200 }, (_, i) => `var v${i};`).join('');
  const descend = (depth: number) =>
    runText(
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

  it('lets the stack hold exactly a million cells', () => {
    const params = 'a, b, c, d, e, f, g, h, i';
    const args = '1, 2, 3, 4, 5, 6, 7, 8, 9';
    const source = `
      var calls = 0;
      fun down(${params}) {
        calls = calls + 1;
        if (calls > 99998) print calls;
        down(${args});
      }
      down(${args});`;

    expect(runText(source, { backend: 'vm', maxCallDepth: 2_000_000 })).toEqual(
      {
        output: ['99999', '100000'],
        errors: ['Stack overflow.\n[line 6]'],
        exitCode: 70,
      },
    );
  });
});
