import { afterEach, describe, expect, it, vi } from 'vitest';
import { Interpreter } from '../../src/interpreter/interpreter';
import { BACKENDS, run } from '../../src/run';
import { runText } from '../support/run-text';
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

    runText('print 1;');

    expect(tree).toHaveBeenCalledOnce();
    expect(vm).not.toHaveBeenCalled();
  });

  it('runs on the tree-walker when asked', () => {
    const { tree, vm } = spies();

    runText('print 1;', { backend: 'tree' });

    expect(tree).toHaveBeenCalledOnce();
    expect(vm).not.toHaveBeenCalled();
  });

  it('runs on the VM when asked', () => {
    const { tree, vm } = spies();

    runText('print 1;', { backend: 'vm' });

    expect(vm).toHaveBeenCalledOnce();
    expect(tree).not.toHaveBeenCalled();
  });
});

describe('run: limits of the bytecode', () => {
  const sum = Array.from({ length: 300 }, (_, index) => index + 1).join(' + ');
  const source = `print "first";\nprint ${sum};`;

  it('has no limit of constants on the tree-walker', () => {
    expect(runText(source, { backend: 'tree' })).toEqual({
      output: ['first', '45150'],
      errors: [],
      exitCode: 0,
    });
  });

  it('is a compile error on the VM', () => {
    expect(runText(source, { backend: 'vm' })).toEqual({
      output: [],
      errors: ["[line 2] Error at '256': Too many constants in one chunk."],
      exitCode: 65,
    });
  });

  it('does not call the output function before a VM compile error', () => {
    const output = vi.fn();

    runText(source, { backend: 'vm', output });

    expect(output).not.toHaveBeenCalled();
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
    expect(runText('print 1;\nprint ;', { backend })).toEqual({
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
      'chooses a middle branch of a chain',
      'var n = 3; if (n == 1) print "one"; else if (n == 2) print "two"; else if (n == 3) print "three"; else if (n == 4) print "four"; else print "many";',
      ['three'],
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
    const chain = 'if (false) nil; else '.repeat(1000);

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

    expect(runText(source, { backend })).toEqual({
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

describe.each(BACKENDS)('%s: functions', (backend) => {
  it.each([
    ['calls a function', 'fun hello() { print "hi"; } hello();', ['hi']],
    ['passes arguments', 'fun sum(a, b) { print a + b; } sum(3, 4);', ['7']],
    ['returns a value', 'fun sq(n) { return n * n; } print sq(6);', ['36']],
    ['returns nil by default', 'fun f() {} print f();', ['nil']],
    [
      'returns nil from a bare return',
      'fun f() { return; } print f();',
      ['nil'],
    ],
    [
      'stops at return',
      'fun f() { print "a"; return; print "b"; } f();',
      ['a'],
    ],
    [
      'returns from inside a loop',
      'fun first(limit) { var i = 0; while (true) { if (i * i > limit) return i; i = i + 1; } } print first(50);',
      ['8'],
    ],
    [
      'returns from nested blocks with locals',
      'fun f() { var a = 1; { var b = 2; { var c = 3; return a + b + c; } } } print f() + 10;',
      ['16'],
    ],
    [
      'keeps the stack balanced when a result is dropped',
      'fun one() { return 1; } { var a = 1; one(); var b = 2; print a + b; }',
      ['3'],
    ],
    [
      'keeps the stack balanced in a loop',
      'fun id(x) { return x; } var s = 0; for (var i = 0; i < 5; i = i + 1) { s = s + id(i); } print s;',
      ['10'],
    ],
    [
      'recurs',
      'fun fib(n) { if (n < 2) return n; return fib(n - 1) + fib(n - 2); } print fib(15);',
      ['610'],
    ],
    [
      'keeps the locals of each call apart',
      'fun down(n) { var mine = n; if (n > 0) down(n - 1); print mine; } down(2);',
      ['0', '1', '2'],
    ],
    [
      'calls a function that is declared later',
      'fun even(n) { if (n == 0) return true; return odd(n - 1); } fun odd(n) { if (n == 0) return false; return even(n - 1); } print even(10);',
      ['true'],
    ],
    [
      'lets a parameter hide a global',
      'var a = "global"; fun f(a) { print a; } f("param"); print a;',
      ['param', 'global'],
    ],
    [
      'assigns to a parameter without touching the argument',
      'fun f(a) { a = a + 1; return a; } var x = 1; print f(x); print x;',
      ['2', '1'],
    ],
    [
      'assigns to a global from a function',
      'var g = 0; fun bump() { g = g + 1; } bump(); bump(); print g;',
      ['2'],
    ],
  ])('%s', (_, source, output) => {
    expectOutput(backend, source, output);
  });

  it.each([
    [
      'keeps a function in a variable',
      'fun f() { return 1; } var g = f; print g();',
      ['1'],
    ],
    [
      'passes a function as an argument',
      'fun twice(f, x) { return f(f(x)); } fun inc(n) { return n + 1; } print twice(inc, 5);',
      ['7'],
    ],
    ['prints a function', 'fun f() {} print f;', ['<fn f>']],
    ['prints a built-in function', 'print clock;', ['<native fn>']],
    ['gives clock a number', 'print clock() > 0;', ['true']],
    [
      'compares functions by identity',
      'fun f() {} fun g() {} var h = f; print f == h; print f == g;',
      ['true', 'false'],
    ],
  ])('%s', (_, source, output) => {
    expectOutput(backend, source, output);
  });

  it.each([
    [
      'declares a function in a block',
      '{ fun f() { print "in"; } f(); }',
      ['in'],
    ],
    [
      'lets a local function read a global',
      'var base = 10; { fun add(n) { return base + n; } print add(5); }',
      ['15'],
    ],
    [
      'keeps slots in order around a local function',
      '{ var a = 1; fun f(x) { return x * 2; } var b = f(a + 3); print b; }',
      ['8'],
    ],
    [
      'declares a function in a function',
      'fun outer() { fun inner() { return "in"; } return inner(); } print outer();',
      ['in'],
    ],
  ])('%s', (_, source, output) => {
    expectOutput(backend, source, output);
  });
});

describe.each(BACKENDS)('%s: closures', (backend) => {
  const makeCounter =
    'fun makeCounter() { var n = 0; fun next() { n = n + 1; return n; } return next; } ';

  it.each([
    [
      'counts with a captured variable',
      `${makeCounter}var c = makeCounter(); print c(); print c(); print c();`,
      ['1', '2', '3'],
    ],
    [
      'keeps the variables of two counters apart',
      `${makeCounter}var a = makeCounter(); var b = makeCounter(); print a(); print a(); print b();`,
      ['1', '2', '1'],
    ],
    [
      'shares one variable between two closures',
      'var getIt; var setIt; fun make() { var v = 1; fun g() { return v; } fun s(x) { v = x; } getIt = g; setIt = s; } make(); setIt(7); print getIt();',
      ['7'],
    ],
    [
      'captures a parameter',
      'fun adder(n) { fun add(m) { return n + m; } return add; } print adder(10)(5);',
      ['15'],
    ],
    [
      'reaches a variable two functions out',
      'fun a() { var x = "deep"; fun b() { fun c() { return x; } return c; } return b; } print a()()();',
      ['deep'],
    ],
    [
      'assigns a variable two functions out',
      'fun outer() { var x = 0; fun mid() { fun inner() { x = x + 5; } inner(); } mid(); return x; } print outer();',
      ['5'],
    ],
    [
      'sees an assignment made after the closure was created',
      'fun f() { var x = 1; fun g() { return x; } x = 2; return g; } print f()();',
      ['2'],
    ],
    [
      'keeps two variables of one call apart',
      'fun f() { var a = "A"; var b = "B"; fun ga() { return a; } fun gb() { return b; } return ga() + gb(); } print f();',
      ['AB'],
    ],
    [
      'lets a parameter of the inner function hide the outer one',
      'fun f(x) { fun g(x) { return x; } return g(2) + x; } print f(1);',
      ['3'],
    ],
    [
      'adds up in a captured variable over a loop',
      'fun makeSum() { var total = 0; fun add(n) { total = total + n; return total; } return add; } var add = makeSum(); var i = 0; while (i < 4) { add(i); i = i + 1; } print add(0);',
      ['6'],
    ],
    [
      'reads its own variable after calling another closure',
      'fun outer() { var a = "A"; fun first() { fun second() { return "S"; } second(); return a; } return first; } print outer()();',
      ['A'],
    ],
    [
      'passes a closure as an argument',
      'fun apply(f) { return f(); } fun make(s) { fun say() { return s; } return say; } print apply(make("hi"));',
      ['hi'],
    ],
  ])('%s', (_, source, output) => {
    expectOutput(backend, source, output);
  });

  it.each([
    [
      'keeps a block variable after the block ended',
      'var show; { var local = "inside"; fun f() { print local; } show = f; } show();',
      ['inside'],
    ],
    [
      'captures a lower variable after a higher one',
      'var ga; var gb; { var a = "a"; var b = "b"; fun fb() { return b; } fun fa() { return a; } gb = fb; ga = fa; } print ga(); print gb();',
      ['a', 'b'],
    ],
    [
      'shares a variable after a higher one was captured first',
      'var change; var show; { var low = "old"; var high = "other"; fun useHigh() { return high; } fun write() { low = "new"; } fun read() { print low; } change = write; show = read; } change(); show();',
      ['new'],
    ],
    [
      'keeps a variable open when another function returns',
      'var peek; fun idle() {} { var door = "shut"; { fun look() { print door; } peek = look; } idle(); door = "open"; peek(); }',
      ['open'],
    ],
    [
      'keeps a variable when return leaves a block',
      'fun f() { { var x = "blk"; fun g() { return x; } return g; } } print f()();',
      ['blk'],
    ],
    [
      'makes a new variable in every round of a loop body',
      'var first; var second; for (var i = 0; i < 2; i = i + 1) { var keep = i * 10; fun f() { return keep; } if (i == 0) first = f; else second = f; } print first(); print second();',
      ['0', '10'],
    ],
    [
      'shares the variable of a for loop between rounds',
      'var f1; var f2; for (var i = 0; i < 2; i = i + 1) { fun g() { return i; } if (i == 0) f1 = g; else f2 = g; } print f1(); print f2();',
      ['2', '2'],
    ],
    [
      'keeps both captured variables after the function returned',
      'fun make() { var a = "left"; var b = "right"; fun both() { print a; print b; } return both; } make()();',
      ['left', 'right'],
    ],
    [
      'keeps a local apart from an outer variable with the same number',
      'fun a() { var p = "p"; var x = "x"; fun b() { var y = "y"; fun c() { return p + x + y; } return c(); } return b(); } print a();',
      ['pxy'],
    ],
  ])('%s', (_, source, output) => {
    expectOutput(backend, source, output);
  });

  it.each([
    [
      'calls a local function recursively',
      '{ fun count(n) { if (n == 0) return 0; return 1 + count(n - 1); } print count(5); }',
      ['5'],
    ],
    [
      'calls a returned function recursively',
      'fun make() { fun fact(n) { if (n < 2) return 1; return n * fact(n - 1); } return fact; } print make()(5);',
      ['120'],
    ],
    [
      'makes a new function object on every call',
      'fun make() { fun f() {} return f; } var a = make(); var b = a; print a == b; print a == make();',
      ['true', 'false'],
    ],
    [
      'prints a closure as a function',
      'fun make() { var x; fun inner() { return x; } return inner; } print make();',
      ['<fn inner>'],
    ],
  ])('%s', (_, source, output) => {
    expectOutput(backend, source, output);
  });

  it('reads a variable that is declared after the function as a global', () => {
    expectRuntimeError(
      backend,
      '{\nfun f() { return later; }\nvar later = 1;\nprint f();\n}',
      2,
      "Undefined variable 'later'.",
    );
  });

  it('reports an error inside a closure on its own line', () => {
    expectRuntimeError(
      backend,
      'fun make() {\nvar x = nil;\nfun f() {\nreturn -x;\n}\nreturn f;\n}\nmake()();',
      4,
      'Operand must be a number.',
    );
  });
});

describe.each(BACKENDS)('%s: call errors', (backend) => {
  it.each([
    ['a number', 'var n = 3;\nn();'],
    ['a string', 'var s = "text";\ns();'],
    ['nil', 'var n;\nn();'],
    ['a boolean', 'var b = true;\nb();'],
  ])('rejects a call of %s', (_, source) => {
    expectRuntimeError(
      backend,
      source,
      2,
      'Can only call functions and classes.',
    );
  });

  it.each([
    ['too few', 'fun f(a) {}\nf();', 2, 'Expected 1 arguments but got 0.'],
    ['too many', 'fun f(a) {}\nf(1, 2);', 2, 'Expected 1 arguments but got 2.'],
    ['to clock', 'clock(1);', 1, 'Expected 0 arguments but got 1.'],
  ])('rejects %s arguments', (_, source, line, message) => {
    expectRuntimeError(backend, source, line, message);
  });

  it('gives a call the line of its closing parenthesis', () => {
    expectRuntimeError(
      backend,
      'fun f(a) {}\nf(\n1,\n2\n);',
      5,
      'Expected 1 arguments but got 2.',
    );
  });

  it('evaluates the arguments before it checks the callee', () => {
    expectRuntimeError(
      backend,
      'var n = 1;\nn(-nil);',
      2,
      'Operand must be a number.',
    );
  });

  it('reports an error inside a function on its own line', () => {
    expectRuntimeError(
      backend,
      'fun f() {\nreturn -nil;\n}\nf();',
      2,
      'Operand must be a number.',
    );
  });

  it('keeps the output made before an error in a function', () => {
    const source = 'fun f() { print "before"; return -nil; }\nf();';

    expect(runText(source, { backend })).toEqual({
      output: ['before'],
      errors: ['Operand must be a number.\n[line 1]'],
      exitCode: 70,
    });
  });
});

describe.each(BACKENDS)('%s: errors of the output function', (backend) => {
  const places = [
    ['at the top level', 'print "total";'],
    ['in a function', 'fun report() { print "total"; } report();'],
    [
      'in a method',
      'class Report { show() { print "total"; } } Report().show();',
    ],
  ];
  const failures: [string, Error][] = [
    ['an Error', new Error('disk is full')],
    ['a RangeError', new RangeError('too many lines')],
    ['a TypeError', new TypeError('stream is closed')],
  ];

  describe.each(places)('thrown %s', (_, source) => {
    it.each(failures)('reaches the caller: %s', (_, failure) => {
      const output = () => {
        throw failure;
      };
      let thrown: unknown;

      try {
        run(source, { backend, output });
      } catch (error) {
        thrown = error;
      }

      expect(thrown).toBe(failure);
    });
  });

  it('does not report its RangeError in a call as a stack overflow', () => {
    const failure = new RangeError('printer is out of paper');
    const output = () => {
      throw failure;
    };

    expect(() =>
      run('fun report() { print "total"; }\nreport();', { backend, output }),
    ).toThrow(failure);
  });
});

describe.each(BACKENDS)('%s: call depth', (backend) => {
  const dive = (depth: number): string =>
    `fun dive(n) {\nif (n > 0) dive(n - 1);\n}\ndive(${depth});`;

  it('allows 200 nested calls', () => {
    expectOutput(backend, dive(199), []);
  });

  it('stops the 201st nested call with Stack overflow', () => {
    expectRuntimeError(backend, dive(200), 2, 'Stack overflow.');
  });

  it('stops endless recursion with Stack overflow', () => {
    expectRuntimeError(
      backend,
      'fun loop() { loop(); }\nloop();',
      1,
      'Stack overflow.',
    );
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

  const objects = ['task', 'Crate', 'Crate()'];
  const bothSides = (operator: string, message: string) =>
    objects.flatMap((object) => [
      [`${object} ${operator} 4`, message],
      [`4 ${operator} ${object}`, message],
    ]);

  it.each([
    ...numericOperators.flatMap((operator) =>
      bothSides(operator, 'Operands must be numbers.'),
    ),
    ...bothSides('+', 'Operands must be two numbers or two strings.'),
    ...objects.map((object) => [`-${object}`, 'Operand must be a number.']),
  ])('rejects an object in %s', (expression, message) => {
    expectRuntimeError(
      backend,
      `fun task() {} class Crate {}\nprint ${expression};`,
      2,
      message,
    );
  });

  it.each([
    ['a binary operator', 'print 1\n+ nil;', 2],
    ['a unary operator', 'print\n-\n"x";', 2],
  ])('reports the line of %s', (_, source, line) => {
    expect(runText(source, { backend }).errors).toEqual([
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

    expect(runText(source, { backend })).toEqual({
      output: ['one'],
      errors: ['Operands must be numbers.\n[line 2]'],
      exitCode: 70,
    });
  });
});

describe.each(BACKENDS)('%s: classes', (backend) => {
  it.each([
    ['prints a class as its name', 'class Teapot {} print Teapot;', ['Teapot']],
    [
      'prints an instance with the class name',
      'class Teapot {} print Teapot();',
      ['Teapot instance'],
    ],
    [
      'creates a new instance on every call',
      'class Cup {} print Cup() == Cup();',
      ['false'],
    ],
    [
      'keeps the identity of an instance',
      'class Cup {} var a = Cup(); var b = a; print a == b;',
      ['true'],
    ],
    [
      'keeps a class equal to itself',
      'class Cup {} print Cup == Cup;',
      ['true'],
    ],
    [
      'declares a class in a block',
      '{ class Jar {} print Jar(); }',
      ['Jar instance'],
    ],
    [
      'returns a class declared in a function',
      'fun make() { class Pot {} return Pot; } print make();',
      ['Pot'],
    ],
    [
      'captures a local class in a function',
      '{ class Mug {} fun f() { return Mug(); } print f(); }',
      ['Mug instance'],
    ],
    [
      'treats an instance as true',
      'class Cup {} if (Cup()) print "yes";',
      ['yes'],
    ],
  ])('%s', (_, source, output) => {
    expectOutput(backend, source, output);
  });

  it('forgets a class declared in a block', () => {
    expectRuntimeError(
      backend,
      '{ class Jar {} }\nprint Jar;',
      2,
      "Undefined variable 'Jar'.",
    );
  });

  it('rejects arguments for a class without an initializer', () => {
    expectRuntimeError(
      backend,
      'class Cup {}\nCup(1);',
      2,
      'Expected 0 arguments but got 1.',
    );
  });

  it('rejects a call of an instance', () => {
    expectRuntimeError(
      backend,
      'class Cup {}\nCup()();',
      2,
      'Can only call functions and classes.',
    );
  });

  it('creates an instance at the deepest allowed call', () => {
    const source =
      'class Cup {} fun dive(n) { if (n > 0) return dive(n - 1); return Cup(); } print dive(199);';

    expectOutput(backend, source, ['Cup instance']);
  });
});

describe.each(BACKENDS)('%s: fields', (backend) => {
  const box = 'class Box {} var box = Box(); ';

  it.each([
    [
      'reads a field that was set',
      'box.item = "map"; print box.item;',
      ['map'],
    ],
    ['gives the assigned value', 'print box.size = 3;', ['3']],
    [
      'replaces a field',
      'box.size = 1; box.size = box.size + 1; print box.size;',
      ['2'],
    ],
    [
      'assigns a chain from the right',
      'box.a = box.b = 8; print box.a; print box.b;',
      ['8', '8'],
    ],
    ['keeps a nil field', 'box.item = nil; print box.item;', ['nil']],
    ['keeps a false field', 'box.item = false; print box.item;', ['false']],
    [
      'keeps fields of two instances apart',
      'var other = Box(); box.n = 1; other.n = 2; print box.n; print other.n;',
      ['1', '2'],
    ],
    [
      'reads a field of a field',
      'box.inner = Box(); box.inner.n = 5; print box.inner.n;',
      ['5'],
    ],
    [
      'calls a function kept in a field',
      'fun hello() { return "hello"; } box.greet = hello; print box.greet();',
      ['hello'],
    ],
    [
      'changes a field through a closure',
      'fun fill() { box.item = "key"; } fill(); print box.item;',
      ['key'],
    ],
    [
      'accepts a field named like a JavaScript property',
      'box.__proto__ = 4; print box.__proto__;',
      ['4'],
    ],
    [
      'evaluates the object before the value',
      'fun pick() { print "object"; return box; } fun make() { print "value"; return 1; } pick().n = make();',
      ['object', 'value'],
    ],
  ])('%s', (_, statements, output) => {
    expectOutput(backend, box + statements, output);
  });

  it.each(['missing', 'constructor', 'toString'])(
    'reports the undefined property %s',
    (name) => {
      expectRuntimeError(
        backend,
        `${box}\nprint box.${name};`,
        2,
        `Undefined property '${name}'.`,
      );
    },
  );

  const targets = [
    ['a number', '4'],
    ['a string', '"text"'],
    ['nil', 'nil'],
    ['a boolean', 'true'],
    ['a function', 'clock'],
    ['a class', 'Box'],
  ];

  it.each(targets)('rejects reading a property of %s', (_, target) => {
    expectRuntimeError(
      backend,
      `${box}\nprint ${target}.size;`,
      2,
      'Only instances have properties.',
    );
  });

  it.each(targets)('rejects setting a field of %s', (_, target) => {
    expectRuntimeError(
      backend,
      `${box}var target = ${target};\ntarget.size = 1;`,
      2,
      'Only instances have fields.',
    );
  });

  it('does not evaluate the value when the target has no fields', () => {
    const source =
      'fun make() { print "value"; return 1; }\nvar n = 4;\nn.size = make();';

    expect(runText(source, { backend })).toEqual({
      output: [],
      errors: ['Only instances have fields.\n[line 3]'],
      exitCode: 70,
    });
  });

  it.each([
    ['a read', 'print box\n.\nmissing;', 4, "Undefined property 'missing'."],
    ['a write', 'nil\n.size\n= 1;', 3, 'Only instances have fields.'],
  ])(
    'gives %s the line of the property name',
    (_, statements, line, message) => {
      expectRuntimeError(backend, `${box}\n${statements}`, line, message);
    },
  );
});

describe.each(BACKENDS)('%s: methods', (backend) => {
  it.each([
    [
      'calls a method of an instance',
      'class Bell { ring() { return "dong"; } } print Bell().ring();',
      ['dong'],
    ],
    [
      'passes arguments to a method',
      'class Sum { of(a, b) { return a - b; } } print Sum().of(10, 3);',
      ['7'],
    ],
    [
      'keeps the values around a method call',
      'class Bell { ring() { return "dong"; } } print "ding-" + Bell().ring() + "!";',
      ['ding-dong!'],
    ],
    [
      'returns nil from a method without return',
      'class Bell { ring() {} } print Bell().ring();',
      ['nil'],
    ],
    [
      'prints a method as a function',
      'class Bell { ring() {} } print Bell().ring;',
      ['<fn ring>'],
    ],
    [
      'lets a field hide a method',
      'class Bell { ring() { return 1; } } var b = Bell(); b.ring = "mute"; print b.ring;',
      ['mute'],
    ],
    [
      'calls a function kept in a field with the name of a method',
      'class Bell { ring() { return 1; } } fun other() { return 2; } var b = Bell(); b.ring = other; print b.ring();',
      ['2'],
    ],
    [
      'shares a method between instances',
      'class Tag { show() { print this.id; } } var a = Tag(); a.id = "a1"; var b = Tag(); b.id = "b2"; a.show(); b.show();',
      ['a1', 'b2'],
    ],
    [
      'keeps methods of two classes apart',
      'class Cat { say() { print "purr"; } } class Owl { say() { print "hoot"; } } Cat().say(); Owl().say();',
      ['purr', 'hoot'],
    ],
    [
      'uses the last of two methods with one name',
      'class Twice { a() { return 1; } a() { return 2; } } print Twice().a();',
      ['2'],
    ],
    [
      'makes a new bound method on every read',
      'class Bell { ring() {} } var b = Bell(); print b.ring == b.ring;',
      ['false'],
    ],
    [
      'keeps a bound method equal to itself',
      'class Bell { ring() {} } var r = Bell().ring; print r == r;',
      ['true'],
    ],
    [
      'treats a bound method as true',
      'class Bell { ring() {} } if (Bell().ring) print "yes";',
      ['yes'],
    ],
    [
      'sees a global declared after the class',
      'class Peek { look() { print hidden; } } var hidden = "found"; Peek().look();',
      ['found'],
    ],
    [
      'closes over a variable of the enclosing block',
      '{ var word = "inside"; class Echo { say() { print word; } } Echo().say(); }',
      ['inside'],
    ],
    [
      'keeps a variable of a function that returned',
      'fun build() { var word = "kept"; class Echo { say() { print word; } } return Echo(); } build().say();',
      ['kept'],
    ],
    [
      'names its own global class',
      'class Seed { grow() { return Seed(); } } print Seed().grow();',
      ['Seed instance'],
    ],
    [
      'names its own local class',
      '{ class Seed { grow() { return Seed(); } } print Seed().grow(); }',
      ['Seed instance'],
    ],
    [
      'leaves later locals in their places after a local class',
      '{ class Seed { a() {} b() {} } var after = "next"; print after; print Seed; }',
      ['next', 'Seed'],
    ],
    [
      'calls itself through this',
      'class Down { from(n) { if (n > 0) { print n; this.from(n - 1); } } } Down().from(3);',
      ['3', '2', '1'],
    ],
    [
      'accepts a method named like a JavaScript property',
      'class Odd { toString() { return "own"; } constructor() { return "built"; } } print Odd().toString(); print Odd().constructor();',
      ['own', 'built'],
    ],
  ])('%s', (_, source, output) => {
    expectOutput(backend, source, output);
  });

  it.each([
    [
      'too few arguments',
      'class Sum { of(a) {} }\nSum().of();',
      'Expected 1 arguments but got 0.',
    ],
    [
      'too many arguments',
      'class Sum { of() {} }\nSum().of(1);',
      'Expected 0 arguments but got 1.',
    ],
    [
      'a missing method',
      'class Sum {}\nSum().of();',
      "Undefined property 'of'.",
    ],
    [
      'an error inside it',
      'class Sum { of() {\nreturn -nil; } } Sum().of();',
      'Operand must be a number.',
    ],
  ])('reports a method call with %s', (_, source, message) => {
    expectRuntimeError(backend, source, 2, message);
  });

  it('reads the method before it evaluates the arguments', () => {
    const source =
      'fun arg() { print "argument"; }\nclass Sum {} Sum().of(arg());';

    expect(runText(source, { backend })).toEqual({
      output: [],
      errors: ["Undefined property 'of'.\n[line 2]"],
      exitCode: 70,
    });
  });
});

describe.each(BACKENDS)('%s: this', (backend) => {
  it.each([
    [
      'is the instance of the method',
      'class Me { self() { return this; } } var me = Me(); print me.self() == me;',
      ['true'],
    ],
    [
      'writes a field of the instance',
      'class Pin { set(v) { this.v = v; } } var p = Pin(); p.set(42); print p.v;',
      ['42'],
    ],
    [
      'stays with a method taken out of the instance',
      'class Tag { show() { print this.id; } } var t = Tag(); t.id = "t7"; var show = t.show; show();',
      ['t7'],
    ],
    [
      'stays with a method stored in another instance',
      'class Tag { show() { print this.id; } } var a = Tag(); a.id = "first"; var b = Tag(); b.id = "second"; b.borrowed = a.show; b.borrowed();',
      ['first'],
    ],
    [
      'reaches a function inside a method',
      'class Tag { show() { fun inner() { return this.id; } return inner(); } } var t = Tag(); t.id = "deep"; print t.show();',
      ['deep'],
    ],
    [
      'lives in a function that left its method',
      'class Tag { reader() { fun read() { return this.id; } return read; } } var t = Tag(); t.id = "gone"; var read = t.reader(); print read();',
      ['gone'],
    ],
    [
      'reaches a function two levels down',
      'class Tag { show() { fun a() { fun b() { return this.id; } return b(); } return a(); } } var t = Tag(); t.id = "far"; print t.show();',
      ['far'],
    ],
    [
      'belongs to the nearest class',
      'class Outer { run() { class Inner { who() { return this; } } print Inner().who(); print this; } } Outer().run();',
      ['Inner instance', 'Outer instance'],
    ],
  ])('%s', (_, source, output) => {
    expectOutput(backend, source, output);
  });
});

describe.each(BACKENDS)('%s: initializers', (backend) => {
  const pair = 'class Pair { init(a, b) { this.a = a; this.b = b; } } ';

  it.each([
    [
      'runs when an instance is created',
      'class Bell { init() { print "made"; } } Bell(); Bell();',
      ['made', 'made'],
    ],
    [
      'receives the arguments of the call',
      pair + 'var p = Pair(1, 2); print p.a; print p.b;',
      ['1', '2'],
    ],
    ['gives the instance', pair + 'print Pair(1, 2);', ['Pair instance']],
    [
      'keeps the values around the new instance',
      pair + 'print "a=" + Pair("x", "y").a;',
      ['a=x'],
    ],
    [
      'ends at a bare return and still gives the instance',
      'class Gate { init(open) { if (!open) return; print "open"; } } print Gate(false); print Gate(true);',
      ['Gate instance', 'open', 'Gate instance'],
    ],
    [
      'gives the instance when it is called as a method',
      'class Box { init() {} } var b = Box(); print b.init() == b;',
      ['true'],
    ],
    [
      'gives the instance after a bare return in a direct call',
      'class Box { init() { return; } } var b = Box(); print b.init() == b;',
      ['true'],
    ],
    [
      'runs again on the same instance',
      'class Count { init() { this.n = 0; } } var c = Count(); c.n = 5; c.init(); print c.n;',
      ['0'],
    ],
    [
      'stays bound when it is taken out',
      'class Box { init() {} } var b = Box(); var again = b.init; print again() == b;',
      ['true'],
    ],
    [
      'gives the instance although a closure captured this',
      'class Box { init() { fun me() { return this; } this.me = me; } } var b = Box(); print b.me() == b;',
      ['true'],
    ],
    [
      'allows a function inside it to return a value',
      'class Box { init() { fun three() { return 3; } print three(); } } Box();',
      ['3'],
    ],
    [
      'is an ordinary function outside a class',
      'fun init(n) { return n * 2; } print init(4);',
      ['8'],
    ],
    [
      'does not change what other methods return',
      'class Box { init() {} size() { return 7; } } print Box().size();',
      ['7'],
    ],
  ])('%s', (_, source, output) => {
    expectOutput(backend, source, output);
  });

  it.each([
    ['too few', 'Pair(1);', 'Expected 2 arguments but got 1.'],
    ['too many', 'Pair(1, 2, 3);', 'Expected 2 arguments but got 3.'],
  ])('rejects %s arguments', (_, call, message) => {
    expectRuntimeError(backend, `${pair}\n${call}`, 2, message);
  });

  it('checks the arguments before it runs', () => {
    expect(
      runText('class Bell { init(a) { print "ran"; } } Bell();', { backend }),
    ).toMatchObject({ output: [], exitCode: 70 });
  });

  it('reports an error inside it on its own line', () => {
    expectRuntimeError(
      backend,
      'class Bad { init() {\n-"x"; } }\nBad();',
      2,
      'Operand must be a number.',
    );
  });
});

describe.each(BACKENDS)('%s: depth of method calls', (backend) => {
  const paths: [string, (n: number) => string][] = [
    [
      'methods',
      (n) => `class A { m(n) { if (n > 0) this.m(n - 1); } } A().m(${n});`,
    ],
    [
      'initializers',
      (n) => `class A { init(n) { if (n > 0) A(n - 1); } } A(${n});`,
    ],
    [
      'init called as a method',
      (n) =>
        `class A { init(n) { if (n > 0) this.init(n - 1); } } A(0).init(${n});`,
    ],
    [
      'inherited initializers',
      (n) =>
        `class A { init(n) { if (n > 0) B(n - 1); } } class B < A {} B(${n});`,
    ],
    [
      'calls through super',
      (n) =>
        `class A { m(n) { if (n > 0) this.up(n - 1); } } class B < A { up(n) { super.m(n); } } B().m(${n - 1});`,
    ],
  ];

  it.each(paths)('allows %s nested up to the limit', (_, program) => {
    expect(runText(program(2), { backend, maxCallDepth: 3 })).toEqual({
      output: [],
      errors: [],
      exitCode: 0,
    });
  });

  it.each(paths)('limits the depth of %s', (_, program) => {
    expect(runText(program(3), { backend, maxCallDepth: 3 })).toEqual({
      output: [],
      errors: ['Stack overflow.\n[line 1]'],
      exitCode: 70,
    });
  });

  it('counts init as a nested call', () => {
    const source = 'class A { init() {} }\nfun f() { return A(); }\nf();';

    expect(runText(source, { backend, maxCallDepth: 1 })).toEqual({
      output: [],
      errors: ['Stack overflow.\n[line 2]'],
      exitCode: 70,
    });
  });

  it('does not count a class without init as a nested call', () => {
    const source = 'class A {} fun f() { return A(); } print f();';

    expect(runText(source, { backend, maxCallDepth: 1 })).toEqual({
      output: ['A instance'],
      errors: [],
      exitCode: 0,
    });
  });

  it('stops a class whose init creates the class again', () => {
    expectRuntimeError(
      backend,
      'class Mirror {\ninit() { Mirror(); } }\nMirror();',
      2,
      'Stack overflow.',
    );
  });
});

describe.each(BACKENDS)('%s: inheritance', (backend) => {
  const bird =
    'class Bird { sing() { print "tweet"; } greet() { print this.name(); } name() { return "bird"; } } ';

  it.each([
    [
      'gives a subclass the methods of its superclass',
      bird + 'class Finch < Bird {} Finch().sing();',
      ['tweet'],
    ],
    [
      'lets a subclass override a method',
      bird +
        'class Owl < Bird { sing() { print "hoot"; } } Owl().sing(); Bird().sing();',
      ['hoot', 'tweet'],
    ],
    [
      'runs an inherited method with the override of the subclass',
      bird +
        'class Owl < Bird { name() { return "owl"; } } Owl().greet(); Bird().greet();',
      ['owl', 'bird'],
    ],
    [
      'inherits through two levels',
      bird + 'class Finch < Bird {} class Canary < Finch {} Canary().sing();',
      ['tweet'],
    ],
    [
      'keeps the subclasses of one class apart',
      bird +
        'class Owl < Bird { sing() { print "hoot"; } } class Crow < Bird { sing() { print "caw"; } } Owl().sing(); Crow().sing();',
      ['hoot', 'caw'],
    ],
    [
      'prints a subclass under its own name',
      bird + 'class Finch < Bird {} print Finch; print Finch();',
      ['Finch', 'Finch instance'],
    ],
    [
      'inherits init with its parameters',
      'class Crate { init(size) { this.size = size; } } class Chest < Crate {} print Chest(4).size;',
      ['4'],
    ],
    [
      'prefers its own init',
      'class Crate { init(size) { this.size = size; } } class Chest < Crate { init() { this.size = 9; } } print Chest().size;',
      ['9'],
    ],
    [
      'keeps its superclass methods after the name is reassigned',
      bird + 'class Finch < Bird {} Bird = nil; Finch().sing();',
      ['tweet'],
    ],
    [
      'works with local classes',
      '{ class Crate { kind() { return "crate"; } } class Chest < Crate {} print Chest().kind(); }',
      ['crate'],
    ],
    [
      'keeps the locals declared after a subclass in place',
      '{ class Crate {} class Chest < Crate {} var after = "after"; print after; print Chest; }',
      ['after', 'Chest'],
    ],
    [
      'leaves the globals declared after a subclass visible',
      'class Crate {} class Chest < Crate {} var after = 5; fun show() { print after; } show();',
      ['5'],
    ],
    [
      'can be declared inside a function and returned',
      bird +
        'fun make() { class Finch < Bird {} return Finch; } make()().sing();',
      ['tweet'],
    ],
  ])('%s', (_, source, output) => {
    expectOutput(backend, source, output);
  });

  it.each([
    ['a number', 'var Rock = 3;'],
    ['a string', 'var Rock = "Rock";'],
    ['nil', 'var Rock;'],
    ['a function', 'fun Rock() {}'],
    ['an instance', 'class Stone {} var Rock = Stone();'],
  ])('rejects %s as a superclass', (_, declaration) => {
    expectRuntimeError(
      backend,
      `${declaration}\nclass Pebble < Rock {}`,
      2,
      'Superclass must be a class.',
    );
  });

  it('rejects a built-in function as a superclass', () => {
    expectRuntimeError(
      backend,
      'class Pebble < clock {}',
      1,
      'Superclass must be a class.',
    );
  });

  it('reports the line of the superclass name', () => {
    expectRuntimeError(
      backend,
      'var Rock = 1;\nclass Pebble\n<\nRock {}',
      4,
      'Superclass must be a class.',
    );
  });

  it('reports an undefined superclass', () => {
    expectRuntimeError(
      backend,
      'class Pebble\n< Ghost {}',
      2,
      "Undefined variable 'Ghost'.",
    );
  });

  it('checks the arguments of an inherited init', () => {
    expectRuntimeError(
      backend,
      'class Crate { init(size) {} } class Chest < Crate {}\nChest();',
      2,
      'Expected 1 arguments but got 0.',
    );
  });
});

describe.each(BACKENDS)('%s: super', (backend) => {
  const pump =
    'class Pump { run() { print "pump"; } label() { return this.id; } add(a, b) { return a - b; } } ';

  it.each([
    [
      'calls the method of the superclass',
      pump +
        'class Booster < Pump { run() { super.run(); print "boost"; } } Booster().run();',
      ['pump', 'boost'],
    ],
    [
      'starts from the class that contains it, not from the instance',
      pump +
        'class Booster < Pump { run() { print "boost"; } check() { super.run(); } } class Turbo < Booster {} Turbo().check();',
      ['pump'],
    ],
    [
      'finds a method two levels up',
      pump +
        'class Booster < Pump {} class Turbo < Booster { run() { super.run(); } } Turbo().run();',
      ['pump'],
    ],
    [
      'keeps this in the superclass method',
      pump +
        'class Booster < Pump { label() { return "no"; } show() { this.id = "b7"; print super.label(); } } Booster().show();',
      ['b7'],
    ],
    [
      'passes the arguments and gives the result',
      pump +
        'class Booster < Pump { less() { return super.add(10, 3); } } print Booster().less();',
      ['7'],
    ],
    [
      'gives a method that remembers the instance',
      pump +
        'class Booster < Pump { grab() { this.id = "g1"; return super.label; } } var later = Booster().grab(); print later();',
      ['g1'],
    ],
    [
      'works in a function inside a method',
      pump +
        'class Booster < Pump { plan() { fun later() { super.run(); } return later; } } Booster().plan()();',
      ['pump'],
    ],
    [
      'ignores a field with the name of the method',
      pump +
        'class Booster < Pump { go() { this.run = nil; super.run(); } } Booster().go();',
      ['pump'],
    ],
    [
      'runs the init of the superclass',
      'class Crate { init(size) { this.size = size; } } class Chest < Crate { init() { super.init(6); this.locked = true; } } var c = Chest(); print c.size; print c.locked;',
      ['6', 'true'],
    ],
    [
      'gives the instance from the init of the superclass',
      'class Crate { init() {} } class Chest < Crate { init() { print super.init() == this; } } Chest();',
      ['true'],
    ],
    [
      'belongs to each class of a chain',
      'class A { say() { print "a"; } } class B < A { say() { super.say(); print "b"; } } class C < B { say() { super.say(); print "c"; } } C().say();',
      ['a', 'b', 'c'],
    ],
    [
      'belongs to the inner class of a nested declaration',
      pump +
        'class Fan { run() { print "fan"; } } class Booster < Pump { build() { class Cooler < Fan { run() { super.run(); } } Cooler().run(); super.run(); } } Booster().build();',
      ['fan', 'pump'],
    ],
  ])('%s', (_, source, output) => {
    expectOutput(backend, source, output);
  });

  it('reports a method that the superclass does not have', () => {
    expectRuntimeError(
      backend,
      'class A {} class B < A { own() {} m() {\nsuper.own(); } } B().m();',
      2,
      "Undefined property 'own'.",
    );
  });

  it('looks the method up before it computes the arguments', () => {
    const source =
      'fun side() { print "arg"; } class A {} class B < A { m() { super.nope(side()); } } B().m();';

    expect(runText(source, { backend })).toMatchObject({
      output: [],
      errors: ["Undefined property 'nope'.\n[line 1]"],
    });
  });

  it('checks the arguments of a superclass method', () => {
    expectRuntimeError(
      backend,
      pump + 'class B < Pump { m() {\nsuper.add(1); } } B().m();',
      2,
      'Expected 2 arguments but got 1.',
    );
  });
});
