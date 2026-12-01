import { afterEach, describe, expect, it, vi } from 'vitest';
import { Interpreter } from '../../src/interpreter/interpreter';
import { BACKENDS, run } from '../../src/run';
import { MAX_NESTING, MAX_TREE_HEIGHT } from '../../src/syntax/parser';
import { VM } from '../../src/vm/vm';
import { expectOutput, expectRuntimeError } from '../support/expect-run';

describe('run: selected backend', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const spies = () => ({
    tree: vi.spyOn(Interpreter.prototype, 'interpret'),
    vm: vi.spyOn(VM.prototype, 'interpret'),
  });

  it('runs on the tree-walker by default', () => {
    const { tree, vm } = spies();

    run('print 1;');

    expect(tree).toHaveBeenCalledOnce();
    expect(vm).not.toHaveBeenCalled();
  });

  it('runs on the tree-walker when asked', () => {
    const { tree, vm } = spies();

    run('print 1;', { backend: 'tree' });

    expect(tree).toHaveBeenCalledOnce();
    expect(vm).not.toHaveBeenCalled();
  });

  it('runs on the VM when asked', () => {
    const { tree, vm } = spies();

    run('print 1;', { backend: 'vm' });

    expect(vm).toHaveBeenCalledOnce();
    expect(tree).not.toHaveBeenCalled();
  });
});

describe.each(BACKENDS)('%s: values and operators', (backend) => {
  it.each([
    ['nil', 'nil'],
    ['true', 'true'],
    ['false', 'false'],
    ['12.5', '12.5'],
    ['-0', '-0'],
    ['"kyiv"', 'kyiv'],
    ['""', ''],
  ])('prints the literal %s', (expression, printed) => {
    expectOutput(backend, `print ${expression};`, [printed]);
  });

  it.each([
    ['7 - 10', '-3'],
    ['6 * 7', '42'],
    ['9 / 4', '2.25'],
    ['1 / 0', 'Infinity'],
    ['0 / 0', 'NaN'],
    ['"ab" + "cd"', 'abcd'],
    ['2 + 3 * 4', '14'],
    ['(2 + 3) * 4', '20'],
    ['20 - 5 - 3', '12'],
    ['64 / 4 / 2', '8'],
    ['- -5', '5'],
  ])('computes %s', (expression, printed) => {
    expectOutput(backend, `print ${expression};`, [printed]);
  });

  it.each([
    ['2 < 3', 'true'],
    ['3 < 3', 'false'],
    ['4 < 3', 'false'],
    ['2 <= 3', 'true'],
    ['3 <= 3', 'true'],
    ['4 <= 3', 'false'],
    ['2 > 3', 'false'],
    ['3 > 3', 'false'],
    ['4 > 3', 'true'],
    ['2 >= 3', 'false'],
    ['3 >= 3', 'true'],
    ['4 >= 3', 'true'],
  ])('compares %s', (expression, printed) => {
    expectOutput(backend, `print ${expression};`, [printed]);
  });

  it.each([
    ['0 / 0 < 1', 'false'],
    ['0 / 0 <= 1', 'false'],
    ['0 / 0 > 1', 'false'],
    ['0 / 0 >= 1', 'false'],
    ['0 / 0 == 0 / 0', 'false'],
    ['0 / 0 != 0 / 0', 'true'],
  ])('treats NaN as unordered in %s', (expression, printed) => {
    expectOutput(backend, `print ${expression};`, [printed]);
  });

  it.each([
    ['2 == 2', 'true'],
    ['2 != 2', 'false'],
    ['"a" == "a"', 'true'],
    ['"a" != "b"', 'true'],
    ['nil == nil', 'true'],
    ['-0 == 0', 'true'],
    ['1 == "1"', 'false'],
    ['0 == false', 'false'],
    ['nil == false', 'false'],
  ])('checks equality in %s', (expression, printed) => {
    expectOutput(backend, `print ${expression};`, [printed]);
  });

  it.each([
    ['!nil', 'true'],
    ['!false', 'true'],
    ['!true', 'false'],
    ['!0', 'false'],
    ['!""', 'false'],
    ['!!"x"', 'true'],
  ])('uses Lox truthiness in %s', (expression, printed) => {
    expectOutput(backend, `print ${expression};`, [printed]);
  });

  it('computes an expression as tall as the parser allows', () => {
    const chain = ' == true'.repeat(MAX_TREE_HEIGHT - 2);

    expectOutput(backend, `print true${chain};`, ['true']);
  });
});

describe.each(BACKENDS)('%s: statements', (backend) => {
  it('does nothing for an empty program', () => {
    expectOutput(backend, '', []);
  });

  it('prints in the order of the statements', () => {
    expectOutput(backend, 'print 3;\nprint 1;\nprint 2;', ['3', '1', '2']);
  });

  it('prints nothing for an expression statement', () => {
    expectOutput(backend, '1 + 2;\nprint "seen";\n"unseen";', ['seen']);
  });

  it('runs nothing when the program does not parse', () => {
    expect(run('print 1;\nprint ;', { backend })).toEqual({
      output: [],
      errors: ["[line 2] Error at ';': Expect expression."],
      exitCode: 65,
    });
  });
});

describe.each(BACKENDS)('%s: global variables', (backend) => {
  it.each([
    ['reads a defined value', 'var size = 4; print size;', ['4']],
    ['starts without a value as nil', 'var size; print size;', ['nil']],
    ['allows a second definition', 'var s = 1; var s = 2; print s;', ['2']],
    ['defines from itself again', 'var s = 1; var s = s + 1; print s;', ['2']],
    ['changes by assignment', 'var s = 1; s = 8; print s;', ['8']],
    ['gives the assigned value', 'var s; print s = "new";', ['new']],
    ['chains assignments', 'var a; var b; a = b = 6; print a + b;', ['12']],
  ])('%s', (_, source, output) => {
    expectOutput(backend, source, output);
  });

  it.each([
    ['a read', 'var known;\nprint ghost;'],
    ['an assignment', 'var known;\nghost = 1;'],
  ])('reports %s of an undefined name', (_, source) => {
    expectRuntimeError(backend, source, 2, "Undefined variable 'ghost'.");
  });

  it('reports the line of the assigned name', () => {
    expectRuntimeError(
      backend,
      'ghost\n=\n1;',
      1,
      "Undefined variable 'ghost'.",
    );
  });

  it('computes the value before it looks for the name', () => {
    expectRuntimeError(
      backend,
      'ghost = -nil;',
      1,
      'Operand must be a number.',
    );
  });
});

describe.each(BACKENDS)('%s: local variables', (backend) => {
  it.each([
    ['reads a local', '{ var a = 3; print a; }', ['3']],
    ['starts as nil', '{ var a; print a; }', ['nil']],
    ['keeps several apart', '{ var a = 1; var b = 2; print b - a; }', ['1']],
    [
      'assigns the right one',
      '{ var a = 1; var b = 2; a = 9; print a; print b; }',
      ['9', '2'],
    ],
    [
      'hides a global',
      'var a = "out"; { var a = "in"; print a; } print a;',
      ['in', 'out'],
    ],
    [
      'hides an outer local',
      '{ var a = 1; { var a = 2; print a; } print a; }',
      ['2', '1'],
    ],
    ['changes an outer local', '{ var a = 1; { a = 5; } print a; }', ['5']],
    ['changes a global from a block', 'var a = 1; { a = 5; } print a;', ['5']],
    [
      'reads outward before its own declaration',
      'var a = "out"; { var b = a; var a = "in"; print b; print a; }',
      ['out', 'in'],
    ],
    [
      'works in sibling blocks',
      '{ var a = 1; print a; } { var b = 2; print b; }',
      ['1', '2'],
    ],
    [
      'keeps temporary values apart',
      '{ var a = 2; var b = 3; print a * b + (a = 10) + a; print b; }',
      ['26', '3'],
    ],
  ])('%s', (_, source, output) => {
    expectOutput(backend, source, output);
  });

  it('ends with its block', () => {
    expectRuntimeError(
      backend,
      '{ var inside = 1; }\nprint inside;',
      2,
      "Undefined variable 'inside'.",
    );
  });

  it('keeps as many blocks inside each other as the parser allows', () => {
    const open = '{ var a = 1; '.repeat(MAX_NESTING - 1);
    const close = '}'.repeat(MAX_NESTING - 1);

    expectOutput(backend, `${open}print a;${close}`, ['1']);
  });
});

describe.each(BACKENDS)('%s: if', (backend) => {
  it.each([
    ['runs the then branch', 'if (1 < 2) print "yes";', ['yes']],
    ['skips the then branch', 'if (1 > 2) print "yes"; print "on";', ['on']],
    ['runs the else branch', 'if (nil) print "a"; else print "b";', ['b']],
    ['skips the else branch', 'if (true) print "a"; else print "b";', ['a']],
    [
      'gives else to the near if',
      'if (true) if (false) 1; else print "n";',
      ['n'],
    ],
    [
      'chooses in a chain',
      'var n = 2; if (n == 1) print "one"; else if (n == 2) print "two"; else print "many";',
      ['two'],
    ],
    [
      'keeps locals in their places',
      '{ var a = 1; if (a) {} var b = 2; if (!a) {} else {} var c = 3; print a + b * 10 + c * 100; }',
      ['321'],
    ],
  ])('%s', (_, source, output) => {
    expectOutput(backend, source, output);
  });

  it('chooses the last branch of a long chain', () => {
    const chain = 'if (false) 1; else '.repeat(1000);

    expectOutput(backend, `${chain}print "last";`, ['last']);
  });

  it('reports an error in the condition', () => {
    expectRuntimeError(
      backend,
      'if (true)\nif (-nil) 1;',
      2,
      'Operand must be a number.',
    );
  });
});

describe.each(BACKENDS)('%s: loops', (backend) => {
  it.each([
    [
      'repeats while true',
      'var i = 0; while (i < 3) { print i; i = i + 1; }',
      ['0', '1', '2'],
    ],
    [
      'may run no time',
      'while (false) print "never"; print "after";',
      ['after'],
    ],
    [
      'runs a for loop',
      'for (var i = 5; i > 2; i = i - 1) print i;',
      ['5', '4', '3'],
    ],
    [
      'works without an initializer',
      'var i = 0; for (; i < 2; i = i + 1) print i;',
      ['0', '1'],
    ],
    [
      'works without an increment',
      'for (var i = 0; i < 2;) { print i; i = i + 1; }',
      ['0', '1'],
    ],
    [
      'nests',
      'for (var i = 1; i < 3; i = i + 1) for (var j = 1; j < 3; j = j + 1) print i * 10 + j;',
      ['11', '12', '21', '22'],
    ],
    [
      'makes new locals in every round',
      'var sum = 0; { var i = 0; while (i < 3) { var twice = i * 2; sum = sum + twice; i = i + 1; } print i; } print sum;',
      ['3', '6'],
    ],
  ])('%s', (_, source, output) => {
    expectOutput(backend, source, output);
  });

  it('keeps the loop variable inside the loop', () => {
    expectRuntimeError(
      backend,
      'for (var turn = 0; turn < 1; turn = turn + 1) {}\nprint turn;',
      2,
      "Undefined variable 'turn'.",
    );
  });

  it('runs a loop without a condition until an error', () => {
    const source =
      'for (var i = 0;; i = i + 1) {\nprint i;\nif (i == 2) -nil;\n}';

    expect(run(source, { backend })).toEqual({
      output: ['0', '1', '2'],
      errors: ['Operand must be a number.\n[line 3]'],
      exitCode: 70,
    });
  });
});

describe.each(BACKENDS)('%s: and, or', (backend) => {
  it.each([
    ['"a" or "b"', 'a'],
    ['nil or "b"', 'b'],
    ['false or nil', 'nil'],
    ['nil and "b"', 'nil'],
    ['1 and 2', '2'],
    ['false and 1', 'false'],
    ['nil or false or 3', '3'],
    ['1 and 2 and 3', '3'],
    ['false and false or true', 'true'],
    ['false and -nil', 'false'],
    ['true or ghost', 'true'],
  ])('gives an operand of %s', (expression, printed) => {
    expectOutput(backend, `print ${expression};`, [printed]);
  });

  it.each([
    ['false and', 'false and (mark = "ran")', 'kept'],
    ['true and', 'true and (mark = "ran")', 'ran'],
    ['false or', 'false or (mark = "ran")', 'ran'],
    ['true or', 'true or (mark = "ran")', 'kept'],
  ])('runs the right side only if needed: %s', (_, expression, mark) => {
    const source = `var mark = "kept"; ${expression}; print mark;`;

    expectOutput(backend, source, [mark]);
  });
});

describe.each(BACKENDS)('%s: truthiness', (backend) => {
  const constructs: [string, (value: string) => string][] = [
    ['!', (value) => `if (!${value}) print "no"; else print "yes";`],
    ['if', (value) => `if (${value}) print "yes"; else print "no";`],
    [
      'while',
      (value) =>
        `var c = ${value}; var r = "no"; while (c) { r = "yes"; c = false; } print r;`,
    ],
    [
      'for',
      (value) =>
        `var r = "no"; for (var c = ${value}; c; c = false) r = "yes"; print r;`,
    ],
    ['and', (value) => `var r = "no"; ${value} and (r = "yes"); print r;`],
    ['or', (value) => `var r = "yes"; ${value} or (r = "no"); print r;`],
  ];
  const values: [string, string][] = [
    ['nil', 'no'],
    ['false', 'no'],
    ['true', 'yes'],
    ['0', 'yes'],
    ['""', 'yes'],
    ['"false"', 'yes'],
  ];

  describe.each(constructs)('in %s', (_, program) => {
    it.each(values)('treats %s as %s', (value, answer) => {
      expectOutput(backend, program(value), [answer]);
    });
  });
});

describe.each(BACKENDS)('%s: runtime errors', (backend) => {
  const numericOperators = ['-', '*', '/', '<', '<=', '>', '>='];
  const wrongOperands = [
    ['"a"', '"b"'],
    ['nil', '1'],
    ['1', 'true'],
  ];

  it.each(
    numericOperators.flatMap((operator) =>
      wrongOperands.map(([left, right]) => `${left} ${operator} ${right}`),
    ),
  )('requires numbers in %s', (expression) => {
    expectRuntimeError(
      backend,
      `print ${expression};`,
      1,
      'Operands must be numbers.',
    );
  });

  it.each(['1 + "a"', '"a" + 1', '"a" + nil', 'nil + nil', 'true + false'])(
    'requires two numbers or two strings in %s',
    (expression) => {
      expectRuntimeError(
        backend,
        `print ${expression};`,
        1,
        'Operands must be two numbers or two strings.',
      );
    },
  );

  it.each(['-"a"', '-nil', '-true'])(
    'requires a number in %s',
    (expression) => {
      expectRuntimeError(
        backend,
        `print ${expression};`,
        1,
        'Operand must be a number.',
      );
    },
  );

  it.each([
    ['a binary operator', 'print 1\n+ nil;', 2],
    ['a unary operator', 'print\n-\n"x";', 2],
  ])('reports the line of %s', (_, source, line) => {
    expect(run(source, { backend }).errors).toEqual([
      expect.stringContaining(`[line ${line}]`),
    ]);
  });

  it('evaluates the left operand first', () => {
    expectRuntimeError(
      backend,
      'print -nil ==\n-"x";',
      1,
      'Operand must be a number.',
    );
  });

  it('evaluates both operands before it checks their types', () => {
    expectRuntimeError(
      backend,
      'print nil <\n-"x";',
      2,
      'Operand must be a number.',
    );
  });

  it('keeps the earlier output and runs nothing after the error', () => {
    const source = 'print "one";\nprint 2 * nil;\nprint "three";';

    expect(run(source, { backend })).toEqual({
      output: ['one'],
      errors: ['Operands must be numbers.\n[line 2]'],
      exitCode: 70,
    });
  });
});
