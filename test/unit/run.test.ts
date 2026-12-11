import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EXIT_COMPILE_ERROR,
  EXIT_NO_INPUT,
  EXIT_OK,
  EXIT_RUNTIME_ERROR,
  EXIT_USAGE,
} from '../../src/common/exit-codes';
import { BACKENDS, printAst, run, type RunResult } from '../../src/run';
import { runText } from '../support/run-text';
import { MAX_NESTING, MAX_TREE_HEIGHT } from '../../src/syntax/parser';

describe.each(BACKENDS)('run on %s', (backend) => {
  it('prints the output of the program and exits with 0', () => {
    expect(runText('print 1 + 2 * 3;', { backend })).toEqual({
      output: ['7'],
      errors: [],
      exitCode: 0,
    });
    expect(runText('', { backend })).toEqual({
      output: [],
      errors: [],
      exitCode: 0,
    });
  });

  it('reports a syntax error and exits with 65', () => {
    expect(runText('print 1 +;', { backend })).toEqual({
      output: [],
      errors: ["[line 1] Error at ';': Expect expression."],
      exitCode: 65,
    });
  });

  it('lists scanner errors before parser errors', () => {
    expect(runText('print @;', { backend }).errors).toEqual([
      '[line 1] Error: Unexpected character.',
      "[line 1] Error at ';': Expect expression.",
    ]);
  });

  it('reports a static error and exits with 65', () => {
    expect(runText('return 1;', { backend })).toEqual({
      output: [],
      errors: ["[line 1] Error at 'return': Can't return from top-level code."],
      exitCode: 65,
    });
  });

  it('does not run anything when there is a static error', () => {
    const result = runText('print 1;\nreturn 2;', { backend });

    expect(result.output).toEqual([]);
    expect(result.exitCode).toBe(65);
  });

  it('lists every static error', () => {
    expect(runText('{ var a; var a; }\nreturn 1;', { backend }).errors).toEqual(
      [
        "[line 1] Error at 'a': Already a variable with this name in this scope.",
        "[line 2] Error at 'return': Can't return from top-level code.",
      ],
    );
  });

  it('reports only syntax errors when there are both kinds', () => {
    expect(runText('var = 1;\nreturn 2;', { backend }).errors).toEqual([
      "[line 1] Error at '=': Expect variable name.",
    ]);
  });

  it('does not run anything when there is a compile error', () => {
    const result = runText('print 1;\nprint ;', { backend });

    expect(result.output).toEqual([]);
    expect(result.exitCode).toBe(65);
  });

  it('reports a runtime error, exits with 70 and keeps earlier output', () => {
    expect(runText('print 1;\nprint -"a";', { backend })).toEqual({
      output: ['1'],
      errors: ['Operand must be a number.\n[line 2]'],
      exitCode: 70,
    });
  });
});

describe.each(BACKENDS)('run: structured errors on %s', (backend) => {
  it('returns a syntax error with its line, column and place', () => {
    expect(run('print 1 +;', { backend })).toEqual({
      output: [],
      errors: [
        { line: 1, column: 10, where: "at ';'", message: 'Expect expression.' },
      ],
      exitCode: 65,
    });
  });

  it('returns a static error with its line, column and place', () => {
    expect(run('\n  return 1;', { backend })).toEqual({
      output: [],
      errors: [
        {
          line: 2,
          column: 3,
          where: "at 'return'",
          message: "Can't return from top-level code.",
        },
      ],
      exitCode: 65,
    });
  });

  it('returns a runtime error as plain data with a line and a message', () => {
    const result = run('print 1;\nprint -"a";', { backend });

    expect(result).toEqual({
      output: ['1'],
      errors: [{ line: 2, message: 'Operand must be a number.' }],
      exitCode: 70,
    });
    expect(result.errors[0]).not.toBeInstanceOf(Error);
  });
});

describe('exit codes', () => {
  it('have the values of the BSD sysexits', () => {
    expect([
      EXIT_OK,
      EXIT_USAGE,
      EXIT_COMPILE_ERROR,
      EXIT_NO_INPUT,
      EXIT_RUNTIME_ERROR,
    ]).toEqual([0, 64, 65, 66, 70]);
  });
});

describe('run: type of the result', () => {
  const syntaxError = { line: 1, column: 1, where: '', message: 'Bad.' };
  const runtimeError = { line: 1, message: 'Bad.' };

  it('does not allow a combination that cannot happen', () => {
    const forbidden: RunResult[] = [
      // @ts-expect-error
      { output: [], errors: [syntaxError], exitCode: 0 },
      // @ts-expect-error
      { output: ['1'], errors: [syntaxError], exitCode: 65 },
      // @ts-expect-error
      { output: [], errors: [], exitCode: 70 },
      // @ts-expect-error
      { output: [], errors: [runtimeError, runtimeError], exitCode: 70 },
    ];

    expect(forbidden).toHaveLength(4);
  });
});

describe.each(BACKENDS)('run: output option on %s', (backend) => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const runWithOutput = (source: string) => {
    const received: string[] = [];
    const result = runText(source, {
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

    runText('print clock(); print clock();', {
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
    expect(runText('print "oak" + "en";', { backend })).toEqual({
      output: ['oaken'],
      errors: [],
      exitCode: 0,
    });
  });

  it('returns the runtime error of a program', () => {
    expect(runText('print "up";\nprint -nil;', { backend })).toEqual({
      output: ['up'],
      errors: ['Operand must be a number.\n[line 2]'],
      exitCode: 70,
    });
  });

  it('applies the call depth limit', () => {
    const source = 'fun dig(n) { if (n > 0) dig(n - 1); }\ndig(2);';

    expect(runText(source, { backend, maxCallDepth: 2 })).toEqual({
      output: [],
      errors: ['Stack overflow.\n[line 1]'],
      exitCode: 70,
    });
  });

  it('writes to the output function', () => {
    const received: string[] = [];

    runText('print 6 / 4;', { backend, output: (text) => received.push(text) });

    expect(received).toEqual(['1.5']);
  });

  it('keeps a printed string with line breaks as one output entry', () => {
    const source = 'var poem = "dawn\ndusk";\nprint poem;';

    expect(runText(source, { backend }).output).toEqual(['dawn\ndusk']);
  });

  it('passes a printed string with line breaks in one call', () => {
    const received: string[] = [];

    runText('print "dawn\ndusk";', {
      backend,
      output: (text) => received.push(text),
    });

    expect(received).toEqual(['dawn\ndusk']);
  });
});

describe('run: invalid call depth limit', () => {
  it.each([0, -1, 2.5, NaN, Infinity])('rejects %s', (maxCallDepth) => {
    expect(() => runText('print 1;', { maxCallDepth })).toThrow(
      `maxCallDepth must be a positive integer, got ${maxCallDepth}.`,
    );
  });

  it('throws a RangeError', () => {
    expect(() => runText('print 1;', { maxCallDepth: 0 })).toThrow(RangeError);
  });

  it('rejects the limit before it reads the program', () => {
    expect(() => runText('print ;', { maxCallDepth: 0 })).toThrow(RangeError);
  });
});

describe('run: unknown backend', () => {
  it.each(['jit', 'VM', 'toString', 'constructor', ''])(
    'rejects %j',
    (name) => {
      expect(() => runText('print 1;', { backend: name as never })).toThrow(
        `backend must be 'tree' or 'vm', got '${name}'.`,
      );
    },
  );

  it('throws a RangeError', () => {
    expect(() => runText('print 1;', { backend: 'jit' as never })).toThrow(
      RangeError,
    );
  });

  it('rejects the backend before it reads the program', () => {
    expect(() => runText('print ;', { backend: 'jit' as never })).toThrow(
      RangeError,
    );
  });
});

describe.each(BACKENDS)('run: call depth on %s', (backend) => {
  const recursion = (depth: number): string =>
    `fun f(n) { if (n > 0) f(n - 1); } f(${depth});`;

  it('allows as many nested calls as the limit', () => {
    expect(runText(recursion(2), { backend, maxCallDepth: 3 })).toEqual({
      output: [],
      errors: [],
      exitCode: 0,
    });
  });

  it('reports Stack overflow one call past the limit', () => {
    expect(runText(recursion(3), { backend, maxCallDepth: 3 })).toEqual({
      output: [],
      errors: ['Stack overflow.\n[line 1]'],
      exitCode: 70,
    });
  });

  it('does not count calls that have already returned', () => {
    const calls =
      'fun f() { return 1; } for (var i = 0; i < 9; i = i + 1) f();';

    expect(runText(calls, { backend, maxCallDepth: 2 })).toEqual({
      output: [],
      errors: [],
      exitCode: 0,
    });
  });

  it('stops endless recursion with the default limit', () => {
    expect(runText('fun f() {\n  f();\n}\nf();', { backend })).toEqual({
      output: [],
      errors: ['Stack overflow.\n[line 2]'],
      exitCode: 70,
    });
  });

  it('stops a class whose init creates the class again', () => {
    expect(
      runText('class Mirror {\n  init() { Mirror(); }\n}\nMirror();', {
        backend,
      }),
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
    expect(runText(program(2), { backend, maxCallDepth: 3 })).toEqual({
      output: [],
      errors: [],
      exitCode: 0,
    });
  });

  it.each(PATHS)('limits the depth of %s', (_, program) => {
    expect(runText(program(3), { backend, maxCallDepth: 3 })).toEqual({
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
    expect(runText(source, { backend, maxCallDepth: 1 })).toEqual({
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
    expect(runText(sum(199), { backend })).toEqual({
      output: ['19900'],
      errors: [],
      exitCode: 0,
    });
  });

  it('reports Stack overflow at the 201st nested call by default', () => {
    expect(runText(sum(200), { backend })).toEqual({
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
      runText('fun f(n) {\n  if (n > 0) f(n - 1);\n}\nf(1000000);', {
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
      runText(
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
    expect(runText(deepBody())).toEqual({
      output: [],
      errors: ['Stack overflow.\n[line 1]'],
      exitCode: 70,
    });
  });

  it('runs such a body on the VM, which does not recurse', () => {
    expect(runText(deepBody(), { backend: 'vm' })).toEqual({
      output: ['unreachable'],
      errors: [],
      exitCode: 0,
    });
  });
});

describe.each(BACKENDS)('run: strings that are too long on %s', (backend) => {
  it('reports a string that is too long', () => {
    expect(
      runText('print "start";\nvar s = "ab";\nwhile (true) s = s + s;', {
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
      runText(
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
    expect(runText(`print ${'('.repeat(100)}7${')'.repeat(100)};`)).toEqual({
      output: ['7'],
      errors: [],
      exitCode: 0,
    });
  });

  it('rejects 101 levels of nesting', () => {
    expect(runText(`print ${'('.repeat(101)}7${')'.repeat(101)};`)).toEqual({
      output: [],
      errors: ["[line 1] Error at '7': Too much nesting."],
      exitCode: 65,
    });
  });

  it('reports too much nesting as a compile error', () => {
    expect(
      runText(`print ${'('.repeat(10_000)}1${')'.repeat(10_000)};`),
    ).toEqual({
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
    expect(runText(source)).toEqual({ output: ['7'], errors: [], exitCode: 0 });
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
    expect(entry(nestedChains(60, 40))).toMatchObject({
      errors: [{ line: 1, where: "at 'print'", message: 'Too much nesting.' }],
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
    expect(runText(source)).toEqual({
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
    expect(runText(source, { backend })).toEqual({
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
    expect(runText(source, { backend: 'vm' })).toEqual({
      output: [],
      errors: [error],
      exitCode: 65,
    });
  });
});

describe('printAst', () => {
  it('gives one tree for every statement and exits with 0', () => {
    expect(printAst('var speed = 3;\nprint speed * 2;')).toEqual({
      trees: ['(var speed 3)', '(print (* speed 2))'],
      errors: [],
      exitCode: 0,
    });
  });

  it('does not run the program', () => {
    expect(printAst('print "a" < 1;')).toEqual({
      trees: ['(print (< "a" 1))'],
      errors: [],
      exitCode: 0,
    });
  });

  it('does not look for static errors', () => {
    expect(printAst('return 5;')).toEqual({
      trees: ['(return 5)'],
      errors: [],
      exitCode: 0,
    });
  });

  it('reports a syntax error and exits with 65', () => {
    expect(printAst('print 2 *;')).toEqual({
      trees: [],
      errors: [
        { line: 1, column: 10, where: "at ';'", message: 'Expect expression.' },
      ],
      exitCode: 65,
    });
  });

  it('gives no trees when another statement has a syntax error', () => {
    expect(printAst('print 4;\nprint 2 *;\nprint 5;')).toEqual({
      trees: [],
      errors: [
        { line: 2, column: 10, where: "at ';'", message: 'Expect expression.' },
      ],
      exitCode: 65,
    });
  });

  it('keeps one line for a statement with a line break or a backslash', () => {
    expect(printAst('print "top\nbottom";\nprint "a\\b";').trees).toEqual([
      '(print "top\\nbottom")',
      '(print "a\\\\b")',
    ]);
  });

  it('prints a number too large for a double as Infinity', () => {
    expect(printAst(`print ${'9'.repeat(400)};`).trees).toEqual([
      '(print Infinity)',
    ]);
  });

  it('prints a tree nested up to the limit', () => {
    const n = MAX_NESTING;

    expect(printAst(`print ${'('.repeat(n)}7${')'.repeat(n)};`).trees).toEqual([
      `(print ${'(group '.repeat(n)}7${')'.repeat(n)})`,
    ]);
  });
});
