import { afterEach, describe, expect, it, vi } from 'vitest';
import { BACKENDS, printAst, run } from '../../src/run';
import { MAX_NESTING, MAX_TREE_HEIGHT } from '../../src/syntax/parser';

describe.each(BACKENDS)('run on %s', (backend) => {
  it('prints the output of the program and exits with 0', () => {
    expect(run('print 1 + 2 * 3;', { backend })).toEqual({
      output: ['7'],
      errors: [],
      exitCode: 0,
    });
    expect(run('', { backend })).toEqual({
      output: [],
      errors: [],
      exitCode: 0,
    });
  });

  it('reports a syntax error and exits with 65', () => {
    expect(run('print 1 +;', { backend })).toEqual({
      output: [],
      errors: ["[line 1] Error at ';': Expect expression."],
      exitCode: 65,
    });
  });

  it('lists scanner errors before parser errors', () => {
    expect(run('print @;', { backend }).errors).toEqual([
      '[line 1] Error: Unexpected character.',
      "[line 1] Error at ';': Expect expression.",
    ]);
  });

  it('reports a static error and exits with 65', () => {
    expect(run('return 1;', { backend })).toEqual({
      output: [],
      errors: ["[line 1] Error at 'return': Can't return from top-level code."],
      exitCode: 65,
    });
  });

  it('does not run anything when there is a static error', () => {
    const result = run('print 1;\nreturn 2;', { backend });

    expect(result.output).toEqual([]);
    expect(result.exitCode).toBe(65);
  });

  it('lists every static error', () => {
    expect(run('{ var a; var a; }\nreturn 1;', { backend }).errors).toEqual([
      "[line 1] Error at 'a': Already a variable with this name in this scope.",
      "[line 2] Error at 'return': Can't return from top-level code.",
    ]);
  });

  it('reports only syntax errors when there are both kinds', () => {
    expect(run('var = 1;\nreturn 2;', { backend }).errors).toEqual([
      "[line 1] Error at '=': Expect variable name.",
    ]);
  });

  it('does not run anything when there is a compile error', () => {
    const result = run('print 1;\nprint ;', { backend });

    expect(result.output).toEqual([]);
    expect(result.exitCode).toBe(65);
  });

  it('reports a runtime error, exits with 70 and keeps earlier output', () => {
    expect(run('print 1;\nprint -"a";', { backend })).toEqual({
      output: ['1'],
      errors: ['Operand must be a number.\n[line 2]'],
      exitCode: 70,
    });
  });
});

describe.each(BACKENDS)('run: output option on %s', (backend) => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const runWithOutput = (source: string) => {
    const received: string[] = [];
    const result = run(source, {
      backend,
      output: (text) => received.push(text),
    });
    return { received, result };
  };

  it('passes every printed value to the function and collects nothing', () => {
    expect(runWithOutput('print "a\nb"; print 2 * 3;')).toEqual({
      received: ['a\nb', '6'],
      result: { output: [], errors: [], exitCode: 0 },
    });
  });

  it('calls the function before the program goes on', () => {
    vi.useFakeTimers({ now: 0 });
    const received: string[] = [];

    run('print clock(); print clock();', {
      backend,
      output: (text) => {
        received.push(text);
        vi.advanceTimersByTime(2000);
      },
    });

    expect(received).toEqual(['0', '2']);
  });

  it('passes the values printed before a runtime error', () => {
    expect(runWithOutput('print "once";\nprint missing;')).toEqual({
      received: ['once'],
      result: {
        output: [],
        errors: ["Undefined variable 'missing'.\n[line 2]"],
        exitCode: 70,
      },
    });
  });

  it('does not call the function after a compile error', () => {
    expect(runWithOutput('print "never";\nreturn;').received).toEqual([]);
  });
});

describe.each(BACKENDS)('run: backend %s', (backend) => {
  it('returns the output of a program', () => {
    expect(run('print "oak" + "en";', { backend })).toEqual({
      output: ['oaken'],
      errors: [],
      exitCode: 0,
    });
  });

  it('returns the runtime error of a program', () => {
    expect(run('print "up";\nprint -nil;', { backend })).toEqual({
      output: ['up'],
      errors: ['Operand must be a number.\n[line 2]'],
      exitCode: 70,
    });
  });

  it('applies the call depth limit', () => {
    const source = 'fun dig(n) { if (n > 0) dig(n - 1); }\ndig(2);';

    expect(run(source, { backend, maxCallDepth: 2 })).toEqual({
      output: [],
      errors: ['Stack overflow.\n[line 1]'],
      exitCode: 70,
    });
  });

  it('writes to the output function', () => {
    const received: string[] = [];

    run('print 6 / 4;', { backend, output: (text) => received.push(text) });

    expect(received).toEqual(['1.5']);
  });

  it('keeps a printed string with line breaks as one output entry', () => {
    const source = 'var poem = "dawn\ndusk";\nprint poem;';

    expect(run(source, { backend }).output).toEqual(['dawn\ndusk']);
  });

  it('passes a printed string with line breaks in one call', () => {
    const received: string[] = [];

    run('print "dawn\ndusk";', {
      backend,
      output: (text) => received.push(text),
    });

    expect(received).toEqual(['dawn\ndusk']);
  });
});

describe('run: invalid call depth limit', () => {
  it.each([0, -1, 2.5, NaN, Infinity])('rejects %s', (maxCallDepth) => {
    expect(() => run('print 1;', { maxCallDepth })).toThrow(
      `maxCallDepth must be a positive integer, got ${maxCallDepth}.`,
    );
  });

  it('throws a RangeError', () => {
    expect(() => run('print 1;', { maxCallDepth: 0 })).toThrow(RangeError);
  });

  it('rejects the limit before it reads the program', () => {
    expect(() => run('print ;', { maxCallDepth: 0 })).toThrow(RangeError);
  });
});

describe.each(BACKENDS)('run: call depth on %s', (backend) => {
  const recursion = (depth: number): string =>
    `fun f(n) { if (n > 0) f(n - 1); } f(${depth});`;

  it('allows as many nested calls as the limit', () => {
    expect(run(recursion(2), { backend, maxCallDepth: 3 })).toEqual({
      output: [],
      errors: [],
      exitCode: 0,
    });
  });

  it('reports Stack overflow one call past the limit', () => {
    expect(run(recursion(3), { backend, maxCallDepth: 3 })).toEqual({
      output: [],
      errors: ['Stack overflow.\n[line 1]'],
      exitCode: 70,
    });
  });

  it('does not count calls that have already returned', () => {
    const calls =
      'fun f() { return 1; } for (var i = 0; i < 9; i = i + 1) f();';

    expect(run(calls, { backend, maxCallDepth: 2 })).toEqual({
      output: [],
      errors: [],
      exitCode: 0,
    });
  });

  it('stops endless recursion with the default limit', () => {
    expect(run('fun f() {\n  f();\n}\nf();', { backend })).toEqual({
      output: [],
      errors: ['Stack overflow.\n[line 2]'],
      exitCode: 70,
    });
  });

  it('stops a class whose init creates the class again', () => {
    expect(
      run('class Mirror {\n  init() { Mirror(); }\n}\nMirror();', { backend }),
    ).toEqual({
      output: [],
      errors: ['Stack overflow.\n[line 2]'],
      exitCode: 70,
    });
  });

  const PATHS: [string, (n: number) => string][] = [
    ['functions', recursion],
    [
      'methods',
      (n) =>
        `class A { m(n) { if (n > 0) this.m(n - 1); } } var a = A(); a.m(${n});`,
    ],
    [
      'initializers',
      (n) => `class A { init(n) { if (n > 0) A(n - 1); } } A(${n});`,
    ],
    [
      'inherited initializers',
      (n) =>
        `class A { init(n) { if (n > 0) B(n - 1); } } class B < A {} B(${n});`,
    ],
    [
      'init called as a method',
      (n) =>
        `class A { init(n) { if (n > 0) this.init(n - 1); } } A(0).init(${n});`,
    ],
  ];

  it.each(PATHS)('allows %s nested up to the limit', (_, program) => {
    expect(run(program(2), { backend, maxCallDepth: 3 })).toEqual({
      output: [],
      errors: [],
      exitCode: 0,
    });
  });

  it.each(PATHS)('limits the depth of %s', (_, program) => {
    expect(run(program(3), { backend, maxCallDepth: 3 })).toEqual({
      output: [],
      errors: ['Stack overflow.\n[line 1]'],
      exitCode: 70,
    });
  });

  it.each([
    [
      'a built-in function',
      'fun f() { return clock() > 0; } print f();',
      'true',
    ],
    [
      'a class without init',
      'class Box {} fun f() { return Box(); } print f();',
      'Box instance',
    ],
  ])('does not count %s as a nested call', (_, source, printed) => {
    expect(run(source, { backend, maxCallDepth: 1 })).toEqual({
      output: [printed],
      errors: [],
      exitCode: 0,
    });
  });
});

describe.each(BACKENDS)('run: edge cases on %s', (backend) => {
  const sum = (n: number): string =>
    `fun sum(n) {\n  if (n == 0) return 0;\n  return n + sum(n - 1);\n}\nprint sum(${n});`;

  it('allows 200 nested calls by default', () => {
    expect(run(sum(199), { backend })).toEqual({
      output: ['19900'],
      errors: [],
      exitCode: 0,
    });
  });

  it('reports Stack overflow at the 201st nested call by default', () => {
    expect(run(sum(200), { backend })).toEqual({
      output: [],
      errors: ['Stack overflow.\n[line 3]'],
      exitCode: 70,
    });
  });
});

describe('run: limits of the JavaScript engine', () => {
  const deepBody = (): string => {
    const body = `${'{'.repeat(90)} if (n > 0) f(n - 1); ${'}'.repeat(90)}`;
    return `fun f(n) { ${body} } f(199); print "unreachable";`;
  };

  it('reports an overflow of the JavaScript stack as Stack overflow', () => {
    expect(
      run('fun f(n) {\n  if (n > 0) f(n - 1);\n}\nf(1000000);', {
        maxCallDepth: 1_000_000,
      }),
    ).toEqual({
      output: [],
      errors: ['Stack overflow.\n[line 2]'],
      exitCode: 70,
    });
  });

  it('reports a JavaScript stack overflow inside init as Stack overflow', () => {
    expect(
      run(
        'class A {\n  init(n) {\n    if (n > 0) A(n - 1);\n  }\n}\nA(1000000);',
        { maxCallDepth: 1_000_000 },
      ),
    ).toEqual({
      output: [],
      errors: ['Stack overflow.\n[line 3]'],
      exitCode: 70,
    });
  });

  it('reports Stack overflow for a deep body before the call limit', () => {
    expect(run(deepBody())).toEqual({
      output: [],
      errors: ['Stack overflow.\n[line 1]'],
      exitCode: 70,
    });
  });

  it('runs such a body on the VM, which does not recurse', () => {
    expect(run(deepBody(), { backend: 'vm' })).toEqual({
      output: ['unreachable'],
      errors: [],
      exitCode: 0,
    });
  });
});

describe.each(BACKENDS)('run: strings that are too long on %s', (backend) => {
  it('reports a string that is too long', () => {
    expect(
      run('print "start";\nvar s = "ab";\nwhile (true) s = s + s;', {
        backend,
      }),
    ).toEqual({
      output: ['start'],
      errors: ['String is too long.\n[line 3]'],
      exitCode: 70,
    });
  });

  it('reports a string that is too long inside a function', () => {
    expect(
      run(
        'fun grow() {\n  var s = "ab";\n  while (true) s = s + s;\n}\ngrow();',
        {
          backend,
        },
      ),
    ).toEqual({
      output: [],
      errors: ['String is too long.\n[line 3]'],
      exitCode: 70,
    });
  });
});

describe('run: nesting limit', () => {
  it('allows 100 levels of nesting', () => {
    expect(run(`print ${'('.repeat(100)}7${')'.repeat(100)};`)).toEqual({
      output: ['7'],
      errors: [],
      exitCode: 0,
    });
  });

  it('rejects 101 levels of nesting', () => {
    expect(run(`print ${'('.repeat(101)}7${')'.repeat(101)};`)).toEqual({
      output: [],
      errors: ["[line 1] Error at '7': Too much nesting."],
      exitCode: 65,
    });
  });

  it('reports too much nesting as a compile error', () => {
    expect(run(`print ${'('.repeat(10_000)}1${')'.repeat(10_000)};`)).toEqual({
      output: [],
      errors: ["[line 1] Error at '(': Too much nesting."],
      exitCode: 65,
    });
  });

  const n = MAX_NESTING;

  it.each([
    ['parentheses', `print ${'('.repeat(n)}7${')'.repeat(n)};`],
    [
      'for loops whose increment adds two levels',
      `${'for (var i = 0; i < 1; i = i + 1) '.repeat(n - 1)}print 7;`,
    ],
    [
      'calls with arguments',
      `fun id(x) { return x; } print ${'id('.repeat(n)}7${')'.repeat(n)};`,
    ],
    [
      'methods in classes',
      `${'class C { m() {'.repeat(n)}${'} }'.repeat(n)} print 7;`,
    ],
  ])('runs %s nested up to the limit', (_, source) => {
    expect(run(source)).toEqual({ output: ['7'], errors: [], exitCode: 0 });
  });
});

describe('run: height of the tree', () => {
  const nestedChains = (levels: number, length: number): string => {
    let expression = '2';
    for (let level = 0; level < levels; level += 1) {
      const chains = ['/', '-', '>=', '!=', 'and', 'or']
        .map((operator) => ` ${operator} 2`.repeat(length))
        .join('');
      expression = `(${expression})${chains}`;
    }
    return `print ${expression};`;
  };

  it.each([
    ['run', run],
    ['printAst', printAst],
  ])('makes %s reject chains nested in one another', (_, entry) => {
    expect(entry(nestedChains(60, 40))).toEqual({
      output: [],
      errors: ["[line 1] Error at 'print': Too much nesting."],
      exitCode: 65,
    });
  });

  const n = MAX_TREE_HEIGHT - 2;
  const blocks = MAX_NESTING - 1;

  const TALLEST: [string, string, string][] = [
    ['a sum', `print 1${' + 1'.repeat(n)};`, String(n + 1)],
    ['a logical chain', `print nil${' or nil'.repeat(n - 1)} or 7;`, '7'],
    [
      'a chain of calls',
      `fun again() { return again; }\nagain${'()'.repeat(n)};\nprint 7;`,
      '7',
    ],
    [
      'a chain of properties',
      `class Node {} var node = Node(); node.next = node;\nnode${'.next'.repeat(n - 1)}.last = 7;\nprint node.last;`,
      '7',
    ],
    [
      'a chain of else if branches',
      `${'if (false) print 0; else '.repeat(n)}print 7;`,
      '7',
    ],
    [
      'a sum inside the deepest blocks',
      `${'{'.repeat(blocks)}print 1${' + 1'.repeat(n - blocks)};${'}'.repeat(blocks)}`,
      String(n - blocks + 1),
    ],
  ];

  it.each(TALLEST)('runs %s as tall as the limit', (_, source, printed) => {
    expect(run(source)).toEqual({
      output: [printed],
      errors: [],
      exitCode: 0,
    });
  });

  it.each(TALLEST)(
    'prints the tree of %s as tall as the limit',
    (_, source) => {
      expect(printAst(source).exitCode).toBe(0);
    },
  );
});

describe.each(BACKENDS)('run: tallest trees on %s', (backend) => {
  const n = MAX_TREE_HEIGHT - 2;
  const blocks = MAX_NESTING - 1;

  it.each([
    [
      'a sum of a local',
      `{ var a = 1; print a${' + a'.repeat(n - 1)}; }`,
      String(n),
    ],
    ['a logical chain', `print nil${' or nil'.repeat(n - 1)} or true;`, 'true'],
    [
      'a chain of calls',
      `fun again() { return again; }\nagain${'()'.repeat(n)};\nprint true;`,
      'true',
    ],
    [
      'a chain of else if branches',
      `${'if (false) nil; else '.repeat(n)}print true;`,
      'true',
    ],
    [
      'a sum inside the deepest blocks',
      `${'{'.repeat(blocks)}var a = 1; print a${' + a'.repeat(n - blocks)};${'}'.repeat(blocks)}`,
      String(n - blocks + 1),
    ],
  ])('runs %s as tall as the limit', (_, source, printed) => {
    expect(run(source, { backend })).toEqual({
      output: [printed],
      errors: [],
      exitCode: 0,
    });
  });
});

describe('run: tallest trees with too many constants for the VM', () => {
  const n = MAX_TREE_HEIGHT - 2;

  it.each([
    [
      'a sum of literals',
      `print 1${' + 1'.repeat(n)};`,
      "[line 1] Error at '1': Too many constants in one chunk.",
    ],
    [
      'a chain of properties',
      `var node;\nnode${'.next'.repeat(n)};`,
      "[line 2] Error at 'next': Too many constants in one chunk.",
    ],
  ])('gives a compile error for %s', (_, source, error) => {
    expect(run(source, { backend: 'vm' })).toEqual({
      output: [],
      errors: [error],
      exitCode: 65,
    });
  });
});

describe('printAst', () => {
  it('gives one tree for every statement and exits with 0', () => {
    expect(printAst('var speed = 3;\nprint speed * 2;')).toEqual({
      output: ['(var speed 3)', '(print (* speed 2))'],
      errors: [],
      exitCode: 0,
    });
  });

  it('does not run the program', () => {
    expect(printAst('print "a" < 1;')).toEqual({
      output: ['(print (< "a" 1))'],
      errors: [],
      exitCode: 0,
    });
  });

  it('does not look for static errors', () => {
    expect(printAst('return 5;')).toEqual({
      output: ['(return 5)'],
      errors: [],
      exitCode: 0,
    });
  });

  it('reports a syntax error and exits with 65', () => {
    expect(printAst('print 2 *;')).toEqual({
      output: [],
      errors: ["[line 1] Error at ';': Expect expression."],
      exitCode: 65,
    });
  });

  it('prints a number too large for a double as Infinity', () => {
    expect(printAst(`print ${'9'.repeat(400)};`).output).toEqual([
      '(print Infinity)',
    ]);
  });

  it('prints a tree nested up to the limit', () => {
    const n = MAX_NESTING;

    expect(printAst(`print ${'('.repeat(n)}7${')'.repeat(n)};`).output).toEqual(
      [`(print ${'(group '.repeat(n)}7${')'.repeat(n)})`],
    );
  });
});
