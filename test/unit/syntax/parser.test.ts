import { describe, expect, it } from 'vitest';
import { formatCompileError } from '../../../src/common/errors';
import { printStmt } from '../../../src/syntax/ast-printer';
import {
  MAX_NESTING,
  MAX_TREE_HEIGHT,
  parse,
  type ParseResult,
} from '../../../src/syntax/parser';
import { scan } from '../../../src/syntax/scanner';

const parseSource = (source: string): ParseResult => parse(scan(source).tokens);

const trees = (source: string): string[] =>
  parseSource(source).statements.map(printStmt);

const exprTree = (source: string): string =>
  trees(`${source};`)
    .join('')
    .replace(/^\(expr (.*)\)$/, '$1');

const errorsOf = (source: string): string[] =>
  parseSource(source).errors.map(formatCompileError);

const recovered = (source: string): { trees: string[]; errors: string[] } => ({
  trees: trees(source),
  errors: errorsOf(source),
});

const itTrees = (title: string, cases: [string, string[]][]): void => {
  it.each(cases)(`${title}: %s`, (source, expected) => {
    expect(trees(source)).toEqual(expected);
  });
};

const itExprTrees = (title: string, cases: [string, string][]): void => {
  it.each(cases)(`${title}: %s`, (source, expected) => {
    expect(exprTree(source)).toBe(expected);
  });
};

const itErrors = (title: string, cases: [string, string][]): void => {
  it.each(cases)(`${title}: %s`, (source, message) => {
    expect(errorsOf(source)).toEqual([message]);
  });
};

describe('parse: literals and statements', () => {
  it.each([
    ['123;', '123'],
    ['1.5;', '1.5'],
    ['"hi";', '"hi"'],
    ['true;', 'true'],
    ['false;', 'false'],
    ['nil;', 'nil'],
  ])('parses the literal in %s', (source, tree) => {
    expect(trees(source)).toEqual([`(expr ${tree})`]);
  });

  it('separates print from expression statements', () => {
    expect(trees('print 1; 2;')).toEqual(['(print 1)', '(expr 2)']);
  });

  it('returns nothing for an empty program', () => {
    expect(parseSource('')).toEqual({ statements: [], errors: [] });
  });

  it('keeps the line of the operator token', () => {
    expect(parseSource('1\n+ 2;').statements).toMatchObject([
      {
        kind: 'expression',
        expression: { kind: 'binary', operator: { lexeme: '+', line: 2 } },
      },
    ]);
  });
});

describe('parse: priority and associativity', () => {
  it.each([
    ['1 + 2 * 3', '(+ 1 (* 2 3))'],
    ['1 * 2 + 3', '(+ (* 1 2) 3)'],
    ['-1 + 2', '(+ (- 1) 2)'],
    ['-1 * 2', '(* (- 1) 2)'],
    ['1 + 2 < 4', '(< (+ 1 2) 4)'],
    ['1 < 2 == 2 > 1', '(== (< 1 2) (> 2 1))'],
    ['!true == false', '(== (! true) false)'],
    ['(1 + 2) * 3', '(* (group (+ 1 2)) 3)'],
    ['1 != 2', '(!= 1 2)'],
    ['1 <= 2', '(<= 1 2)'],
    ['1 >= 2', '(>= 1 2)'],
    ['6 / 3', '(/ 6 3)'],
  ])('builds the tree for %s', (source, tree) => {
    expect(exprTree(source)).toBe(tree);
  });

  it.each([
    ['1 - 2 - 3', '(- (- 1 2) 3)'],
    ['8 / 4 / 2', '(/ (/ 8 4) 2)'],
  ])('groups %s from left to right', (source, tree) => {
    expect(exprTree(source)).toBe(tree);
  });

  it.each([
    ['--1', '(- (- 1))'],
    ['!!true', '(! (! true))'],
  ])('groups %s from right to left', (source, tree) => {
    expect(exprTree(source)).toBe(tree);
  });
});

describe('parse: variables', () => {
  itTrees('parses a declaration', [
    ['var a;', ['(var a)']],
    ['var a = 1 + 2 * b;', ['(var a (+ 1 (* 2 b)))']],
    ['print a; var a = nil; a;', ['(print a)', '(var a nil)', '(expr a)']],
  ]);

  itExprTrees('parses names in an expression', [
    ['-a == !b', '(== (- a) (! b))'],
  ]);

  it('recovers after a broken declaration', () => {
    expect(recovered('var 1 = 2;\nvar b = 3;\nvar ;\nprint b;')).toEqual({
      trees: ['(var b 3)', '(print b)'],
      errors: [
        "[line 1] Error at '1': Expect variable name.",
        "[line 3] Error at ';': Expect variable name.",
      ],
    });
  });
});

describe('parse: assignment', () => {
  itExprTrees('groups assignments from right to left', [
    ['a = 1', '(= a 1)'],
    ['a = b = 1', '(= a (= b 1))'],
    ['a = b = c = nil', '(= a (= b (= c nil)))'],
    ['a = 1 + 2', '(= a (+ 1 2))'],
    ['a = b == c', '(= a (== b c))'],
    ['(a = 1) + 2', '(+ (group (= a 1)) 2)'],
  ]);

  itTrees('groups an assignment in a declaration', [
    ['var a = b = 1;', ['(var a (= b 1))']],
  ]);

  itErrors(
    'reports a target that is not a variable',
    ['1 = 2;', 'a + b = c;', '(a) = 1;', '-a = 1;'].map((source) => [
      source,
      "[line 1] Error at '=': Invalid assignment target.",
    ]),
  );

  it('keeps parsing after a target that is not a variable', () => {
    expect(recovered('a + b = c;\nprint 1;')).toEqual({
      trees: ['(expr (+ a b))', '(print 1)'],
      errors: ["[line 1] Error at '=': Invalid assignment target."],
    });
  });

  it('places the error of a target at the = token', () => {
    expect(parseSource('1 +\n  2 = 3;').errors[0]).toMatchObject({
      line: 2,
      column: 5,
      where: "at '='",
    });
  });
});

describe('parse: blocks', () => {
  itTrees('parses a block with any number of statements', [
    ['{}', ['(block)']],
    ['{ 1; }', ['(block (expr 1))']],
    ['{ var a = 1; print a; }', ['(block (var a 1) (print a))']],
    [
      '{ { 1; } {} } print 2;',
      ['(block (block (expr 1)) (block))', '(print 2)'],
    ],
  ]);

  itErrors(
    'reports a block that is not closed',
    ['{ print 1;', '{', '{ { print 1; }'].map((source) => [
      source,
      "[line 1] Error at end: Expect '}' after block.",
    ]),
  );

  it('recovers after an error in a block', () => {
    expect(recovered('{ print ; print 2; }\nprint 3;')).toEqual({
      trees: ['(block (print 2))', '(print 3)'],
      errors: ["[line 1] Error at ';': Expect expression."],
    });
  });
});

describe('parse: logical operators', () => {
  itExprTrees('groups logical operators by priority', [
    ['a or b and c', '(or a (and b c))'],
    ['a and b or c', '(or (and a b) c)'],
    ['a or b or c', '(or (or a b) c)'],
    ['a and b and c', '(and (and a b) c)'],
    ['a == b and c != d', '(and (== a b) (!= c d))'],
    ['a = b or c', '(= a (or b c))'],
  ]);

  itErrors('does not assign to a logical expression', [
    ['a or b = c;', "[line 1] Error at '=': Invalid assignment target."],
  ]);
});

describe('parse: node kinds', () => {
  it.each([
    ['x or y', { kind: 'logical' }],
    ['x and y', { kind: 'logical' }],
    ['x and y or z', { kind: 'logical', left: { kind: 'logical' } }],
    ['x or y and z', { kind: 'logical', right: { kind: 'logical' } }],
    [
      'x == y and z',
      {
        kind: 'logical',
        left: { kind: 'binary' },
        right: { kind: 'variable' },
      },
    ],
    ['x + y', { kind: 'binary' }],
    ['x * y', { kind: 'binary' }],
    ['x < y', { kind: 'binary' }],
    ['x != y', { kind: 'binary' }],
    ['this', { kind: 'this' }],
    ['true', { kind: 'literal', value: true }],
    ['false', { kind: 'literal', value: false }],
    ['nil', { kind: 'literal', value: null }],
  ])('builds the right kind of node for %s', (source, node) => {
    expect(parseSource(`${source};`).statements).toMatchObject([
      { kind: 'expression', expression: node },
    ]);
  });
});

describe('parse: tokens kept in nodes', () => {
  it.each(['7.25', '"seven"', 'true', 'false', 'nil'])(
    'keeps the token of the literal %s',
    (lexeme) => {
      expect(parseSource(`print ${lexeme};`).statements).toMatchObject([
        { expression: { token: { lexeme } } },
      ]);
    },
  );

  it('keeps the last token of a then branch', () => {
    expect(parseSource('if (a) {\n  b;\n}\nelse c;').statements).toMatchObject([
      { thenEnd: { lexeme: '}', line: 3 } },
    ]);
  });

  it('keeps the last token of a loop body', () => {
    expect(parseSource('while (a)\n  b\n;\nc;').statements).toMatchObject([
      { bodyEnd: { lexeme: ';', line: 3 } },
      { kind: 'expression' },
    ]);
  });

  it('ends a for loop where its body ends', () => {
    expect(parseSource('for (; a; i = i + 1) {\n}').statements).toMatchObject([
      { bodyEnd: { lexeme: '}', line: 2 } },
    ]);
  });
});

describe('parse: if', () => {
  itTrees('parses if and else', [
    ['if (a) 1;', ['(if a (expr 1))']],
    ['if (a) 1; else 2;', ['(if a (expr 1) (expr 2))']],
    ['if (a = 1) 2; print 3;', ['(if (= a 1) (expr 2))', '(print 3)']],
    ['if (a) { 1; } else { 2; }', ['(if a (block (expr 1)) (block (expr 2)))']],
    [
      'if (a) 1; else if (b) 2; else 3;',
      ['(if a (expr 1) (if b (expr 2) (expr 3)))'],
    ],
    [
      'if (a) 1; else if (b) 2; else if (c) 3; else 4;',
      ['(if a (expr 1) (if b (expr 2) (if c (expr 3) (expr 4))))'],
    ],
    ['if (a) if (b) 1; else 2;', ['(if a (if b (expr 1) (expr 2)))']],
    [
      'if (a) { if (b) 1; } else 2;',
      ['(if a (block (if b (expr 1))) (expr 2))'],
    ],
  ]);

  itErrors('reports a broken if', [
    ['if a) 1;', "[line 1] Error at 'a': Expect '(' after 'if'."],
    ['if (a 1;', "[line 1] Error at '1': Expect ')' after if condition."],
    ['if (a) var b;', "[line 1] Error at 'var': Expect expression."],
    ['if (a) 1; else var b;', "[line 1] Error at 'var': Expect expression."],
  ]);

  it('keeps parsing after a broken if', () => {
    expect(trees('if (a 1; print 2;')).toEqual(['(print 2)']);
  });
});

describe('parse: loops', () => {
  itTrees('parses while', [
    ['while (a) 1;', ['(while a (expr 1))']],
    ['while (a) { 1; }', ['(while a (block (expr 1)))']],
    ['while (a = b) while (c) 1;', ['(while (= a b) (while c (expr 1)))']],
  ]);

  itTrees('turns for into while and blocks', [
    [
      'for (var i = 0; i < 3; i = i + 1) print i;',
      [
        '(block (var i 0) (while (< i 3) (block (print i) (expr (= i (+ i 1))))))',
      ],
    ],
    ['for (i = 0; a; ) 1;', ['(block (expr (= i 0)) (while a (expr 1)))']],
    [
      'for (; a; i = i + 1) 1;',
      ['(while a (block (expr 1) (expr (= i (+ i 1)))))'],
    ],
    ['for (;;) 1;', ['(while true (expr 1))']],
  ]);

  itErrors('reports a broken loop', [
    ['while a) 1;', "[line 1] Error at 'a': Expect '(' after 'while'."],
    ['while (a 1;', "[line 1] Error at '1': Expect ')' after condition."],
    ['while (a) var b;', "[line 1] Error at 'var': Expect expression."],
    ['for a) 1;', "[line 1] Error at 'a': Expect '(' after 'for'."],
    [
      'for (var i = 0; i < 3) 1;',
      "[line 1] Error at ')': Expect ';' after loop condition.",
    ],
    ['for (;; 1;', "[line 1] Error at ';': Expect ')' after for clauses."],
    ['for (;;) var b;', "[line 1] Error at 'var': Expect expression."],
  ]);

  it('keeps parsing after a broken loop', () => {
    expect(trees('while (a 1; print 2;')).toEqual(['(print 2)']);
  });
});

describe('parse: calls', () => {
  const callWith = (count: number): string =>
    `f(${Array.from({ length: count }, () => '1').join(', ')});`;

  itExprTrees('parses calls with any number of arguments', [
    ['f()', '(call f)'],
    ['f(1, 2 + 3)', '(call f 1 (+ 2 3))'],
    ['f(a = 1)', '(call f (= a 1))'],
    ['f(1)(2)(3)', '(call (call (call f 1) 2) 3)'],
    ['(f)(1)', '(call (group f) 1)'],
    ['-f() + g(1) * 2', '(+ (- (call f)) (* (call g 1) 2))'],
    ['a or f()', '(or a (call f))'],
  ]);

  it('allows 255 arguments', () => {
    expect(errorsOf(callWith(255))).toEqual([]);
  });

  it('reports the 256th argument', () => {
    expect(errorsOf(callWith(256))).toEqual([
      "[line 1] Error at '1': Can't have more than 255 arguments.",
    ]);
  });

  it('keeps the whole call after the 256th argument', () => {
    expect(trees(callWith(256))).toEqual([
      `(expr (call f ${Array.from({ length: 256 }, () => '1').join(' ')}))`,
    ]);
  });

  itErrors('reports a broken call', [
    ['f(1;', "[line 1] Error at ';': Expect ')' after arguments."],
    ['f(1 2);', "[line 1] Error at '2': Expect ')' after arguments."],
    ['f(1,);', "[line 1] Error at ')': Expect expression."],
    ['f(', '[line 1] Error at end: Expect expression.'],
  ]);

  it('keeps parsing after a broken call', () => {
    expect(trees('f(1; print 2;')).toEqual(['(print 2)']);
  });
});

describe('parse: functions', () => {
  const declarationWith = (count: number): string =>
    `fun f(${Array.from({ length: count }, (_, index) => `a${index}`).join(', ')}) {}`;

  itTrees('parses a function declaration', [
    ['fun f() {}', ['(fun f ())']],
    ['fun add(a, b) { print a + b; }', ['(fun add (a b) (print (+ a b)))']],
    ['fun outer() { fun inner(x) {} }', ['(fun outer () (fun inner (x)))']],
    ['{ fun f() {} } fun g() {}', ['(block (fun f ()))', '(fun g ())']],
  ]);

  it('allows 255 parameters', () => {
    expect(errorsOf(declarationWith(255))).toEqual([]);
  });

  it('reports the 256th parameter', () => {
    expect(errorsOf(declarationWith(256))).toEqual([
      "[line 1] Error at 'a255': Can't have more than 255 parameters.",
    ]);
  });

  it('keeps the whole declaration after the 256th parameter', () => {
    const names = Array.from({ length: 256 }, (_, index) => `a${index}`);

    expect(trees(declarationWith(256))).toEqual([
      `(fun f (${names.join(' ')}))`,
    ]);
  });

  itErrors('reports a broken declaration', [
    ['fun (a) {}', "[line 1] Error at '(': Expect function name."],
    ['fun f {}', "[line 1] Error at '{': Expect '(' after function name."],
    ['fun f(1) {}', "[line 1] Error at '1': Expect parameter name."],
    ['fun f(a,) {}', "[line 1] Error at ')': Expect parameter name."],
    ['fun f(a b) {}', "[line 1] Error at 'b': Expect ')' after parameters."],
    ['fun f() 1;', "[line 1] Error at '1': Expect '{' before function body."],
    ['fun f() { print 1;', "[line 1] Error at end: Expect '}' after block."],
  ]);

  it('keeps parsing after a broken declaration', () => {
    expect(trees('fun f(; print 2;')).toEqual(['(print 2)']);
  });
});

describe('parse: return', () => {
  itTrees('parses return with and without a value', [
    ['return;', ['(return)']],
    ['return 1 + 2;', ['(return (+ 1 2))']],
    ['fun f() { return a = 1; }', ['(fun f () (return (= a 1)))']],
    ['if (a) return 1; else return;', ['(if a (return 1) (return))']],
  ]);

  itErrors('reports a broken return', [
    ['return 1', "[line 1] Error at end: Expect ';' after return value."],
    ['return 1 2;', "[line 1] Error at '2': Expect ';' after return value."],
    ['return', '[line 1] Error at end: Expect expression.'],
  ]);

  it('keeps parsing after a broken return', () => {
    expect(trees('return 1 2; print 3;')).toEqual(['(print 3)']);
  });
});

describe('parse: classes', () => {
  it('parses an empty class declaration', () => {
    expect(trees('class A {}')).toEqual(['(class A)']);
  });

  it('parses classes next to other statements', () => {
    expect(trees('class A {} print 1; class B {}')).toEqual([
      '(class A)',
      '(print 1)',
      '(class B)',
    ]);
  });

  it('parses a class inside a block', () => {
    expect(trees('{ class A {} }')).toEqual(['(block (class A))']);
  });

  it.each([
    ['class {}', "[line 1] Error at '{': Expect class name."],
    ['class 1 {}', "[line 1] Error at '1': Expect class name."],
    ['class print {}', "[line 1] Error at 'print': Expect class name."],
    ['class', '[line 1] Error at end: Expect class name.'],
    ['class A', "[line 1] Error at end: Expect '{' before class body."],
    ['class A 1', "[line 1] Error at '1': Expect '{' before class body."],
    ['class A {', "[line 1] Error at end: Expect '}' after class body."],
  ])('reports an error for %j', (source, message) => {
    expect(errorsOf(source)).toEqual([message]);
  });

  it('skips a broken declaration and parses the next statement', () => {
    expect(trees('class {} print 2;')).toEqual(['(print 2)']);
  });
});

describe('parse: property access', () => {
  it.each([
    ['a.b', '(get a b)'],
    ['a.b.c', '(get (get a b) c)'],
    ['a.b()', '(call (get a b))'],
    ['a().b', '(get (call a) b)'],
    ['a.b().c', '(get (call (get a b)) c)'],
    ['(a).b', '(get (group a) b)'],
    ['a.b + c.d', '(+ (get a b) (get c d))'],
  ])('parses %s', (source, tree) => {
    expect(exprTree(source)).toBe(tree);
  });

  it('handles a dot priority higher than unary minus', () => {
    expect(exprTree('-a.b')).toBe('(- (get a b))');
  });

  it('handles a dot priority higher than a call argument list', () => {
    expect(exprTree('f(a.b, c.d)')).toBe('(call f (get a b) (get c d))');
  });

  it.each([
    ['a.;', "[line 1] Error at ';': Expect property name after '.'."],
    ['a.1;', "[line 1] Error at '1': Expect property name after '.'."],
    ['a.(b);', "[line 1] Error at '(': Expect property name after '.'."],
    ['a.print;', "[line 1] Error at 'print': Expect property name after '.'."],
    ['a. = 1;', "[line 1] Error at '=': Expect property name after '.'."],
    ['a.', "[line 1] Error at end: Expect property name after '.'."],
  ])('reports an error for %j', (source, message) => {
    expect(errorsOf(source)).toEqual([message]);
  });

  it('skips a broken property access and parses the next statement', () => {
    expect(trees('a.; print 2;')).toEqual(['(print 2)']);
  });
});

describe('parse: property assignment', () => {
  it.each([
    ['a.b = 1', '(set a b 1)'],
    ['a.b.c = 1', '(set (get a b) c 1)'],
    ['f().x = 1', '(set (call f) x 1)'],
    ['a.b = 1 + 2', '(set a b (+ 1 2))'],
    ['a.b = c.d', '(set a b (get c d))'],
  ])('parses %s', (source, tree) => {
    expect(exprTree(source)).toBe(tree);
  });

  it('associates to the right through two fields', () => {
    expect(exprTree('a.b = c.d = 1')).toBe('(set a b (set c d 1))');
  });

  it('associates to the right through a field and a variable', () => {
    expect(exprTree('a.b = c = 1')).toBe('(set a b (= c 1))');
  });

  it('allows a field assignment as the value of a variable assignment', () => {
    expect(exprTree('a = b.c = 1')).toBe('(= a (set b c 1))');
  });

  it.each([
    ['a.b() = 1;', "[line 1] Error at '=': Invalid assignment target."],
    ['(a.b) = 1;', "[line 1] Error at '=': Invalid assignment target."],
    ['a.b + c = 1;', "[line 1] Error at '=': Invalid assignment target."],
  ])('rejects the target in %j', (source, message) => {
    expect(errorsOf(source)).toEqual([message]);
  });
});

describe('parse: methods', () => {
  it.each([
    ['class A { m() {} }', '(class A (fun m ()))'],
    ['class A { m(a, b) { print a; } }', '(class A (fun m (a b) (print a)))'],
    ['class A { m() {} n() {} }', '(class A (fun m ()) (fun n ()))'],
    ['class A { m() { return 1; } }', '(class A (fun m () (return 1)))'],
    ['class A { m() { fun f() {} } }', '(class A (fun m () (fun f ())))'],
  ])('parses %s', (source, tree) => {
    expect(trees(source)).toEqual([tree]);
  });

  it('parses a class with methods next to other statements', () => {
    expect(trees('class A { m() {} } print 1;')).toEqual([
      '(class A (fun m ()))',
      '(print 1)',
    ]);
  });

  it.each([
    ['class A { 1() {} }', "[line 1] Error at '1': Expect method name."],
    ['class A { fun m() {} }', "[line 1] Error at 'fun': Expect method name."],
    ['class A { m }', "[line 1] Error at '}': Expect '(' after method name."],
    [
      'class A { m() }',
      "[line 1] Error at '}': Expect '{' before method body.",
    ],
    ['class A { m() {}', "[line 1] Error at end: Expect '}' after class body."],
  ])('reports an error for %j', (source, message) => {
    expect(errorsOf(source)).toEqual([message]);
  });
});

describe('parse: inheritance', () => {
  it.each([
    ['class Dog < Animal {}', '(class Dog < Animal)'],
    ['class Dog < Animal { bark() {} }', '(class Dog < Animal (fun bark ()))'],
  ])('parses %s', (source, tree) => {
    expect(trees(source)).toEqual([tree]);
  });

  it('keeps a class without a superclass', () => {
    const [statement] = parseSource('class Animal {}').statements;

    expect(statement?.kind === 'class' && statement.superclass).toBeNull();
  });

  it('wraps the superclass name in a variable expression', () => {
    const [statement] = parseSource('class Dog < Animal {}').statements;

    expect(statement?.kind === 'class' && statement.superclass).toMatchObject({
      kind: 'variable',
      name: { lexeme: 'Animal', type: 'IDENTIFIER' },
    });
  });

  it.each([
    ['class Dog < {}', "[line 1] Error at '{': Expect superclass name."],
    ['class Dog <', '[line 1] Error at end: Expect superclass name.'],
    [
      'class Dog < pets.Animal {}',
      "[line 1] Error at '.': Expect '{' before class body.",
    ],
    [
      'class Dog > Animal {}',
      "[line 1] Error at '>': Expect '{' before class body.",
    ],
  ])('reports an error for %j', (source, message) => {
    expect(errorsOf(source)).toEqual([message]);
  });
});

describe('parse: super', () => {
  it.each([
    ['super.speak', '(super speak)'],
    ['super.speak()', '(call (super speak))'],
  ])('parses %s', (source, tree) => {
    expect(exprTree(source)).toBe(tree);
  });

  it('keeps the super keyword and the method name in the node', () => {
    const [statement] = parseSource('super.speak;').statements;

    expect(
      statement?.kind === 'expression' && statement.expression,
    ).toMatchObject({
      kind: 'super',
      keyword: { lexeme: 'super', type: 'SUPER' },
      method: { lexeme: 'speak', type: 'IDENTIFIER' },
    });
  });

  it.each([
    ['super(1);', "[line 1] Error at '(': Expect '.' after 'super'."],
    ['super.7;', "[line 1] Error at '7': Expect superclass method name."],
    ['super.speak = 1;', "[line 1] Error at '=': Invalid assignment target."],
  ])('reports an error for %j', (source, message) => {
    expect(errorsOf(source)).toEqual([message]);
  });
});

describe('parse: nesting limit', () => {
  const parens = (n: number): string =>
    `print ${'('.repeat(n)}1${')'.repeat(n)};`;

  const NESTED: [string, (n: number) => string][] = [
    ['parentheses', parens],
    ['unary operators', (n) => `print ${'-'.repeat(n)}1;`],
    ['assignments', (n) => `${'a = '.repeat(n)}1;`],
    ['arguments', (n) => `${'f('.repeat(n)}1${')'.repeat(n)};`],
    ['blocks', (n) => `${'{'.repeat(n)}print 1;${'}'.repeat(n)}`],
    ['if statements', (n) => `${'if (a) '.repeat(n)}print 1;`],
    ['while loops', (n) => `${'while (a) '.repeat(n)}print 1;`],
    ['for loops', (n) => `${'for (;;) '.repeat(n)}print 1;`],
    ['functions', (n) => `${'fun f() {'.repeat(n)}${'}'.repeat(n)}`],
    ['methods', (n) => `${'class C { m() {'.repeat(n)}${'} }'.repeat(n)}`],
  ];

  const TOO_DEEP = expect.stringMatching(/Too much nesting\.$/);

  it.each(NESTED)('allows %s nested up to the limit', (_, make) => {
    expect(errorsOf(make(MAX_NESTING))).toEqual([]);
  });

  it.each(NESTED)('rejects %s nested over the limit', (_, make) => {
    expect(errorsOf(make(MAX_NESTING + 1))).toEqual([TOO_DEEP]);
  });

  it('reports too much nesting at the first token over the limit', () => {
    expect(errorsOf(parens(MAX_NESTING + 1))).toEqual([
      "[line 1] Error at '1': Too much nesting.",
    ]);
  });

  it('allows different kinds of nesting together up to the limit', () => {
    const half = MAX_NESTING / 2;

    expect(
      errorsOf(`${'{'.repeat(half)}${parens(half)}${'}'.repeat(half)}`),
    ).toEqual([]);
  });

  it('counts different kinds of nesting together', () => {
    const half = MAX_NESTING / 2;

    expect(
      errorsOf(`${'{'.repeat(half)}${parens(half + 1)}${'}'.repeat(half)}`),
    ).toEqual([TOO_DEEP]);
  });

  it('starts from zero for every statement', () => {
    expect(errorsOf(`${parens(MAX_NESTING)} ${parens(MAX_NESTING)}`)).toEqual(
      [],
    );
  });

  it('starts from zero after a chain of operators', () => {
    const chain = `print 1${' + 1'.repeat(MAX_NESTING)};`;

    expect(errorsOf(`${chain} ${chain}`)).toEqual([]);
  });

  it('starts from zero after a chain of calls', () => {
    const chain = `f${'()'.repeat(MAX_NESTING)};`;

    expect(errorsOf(`${chain} ${chain}`)).toEqual([]);
  });

  it('starts from zero after a syntax error inside nesting', () => {
    const broken = `print ${'('.repeat(MAX_NESTING / 2)};`;

    expect(errorsOf(`${broken} ${parens(MAX_NESTING)}`)).toEqual([
      "[line 1] Error at ';': Expect expression.",
    ]);
  });

  it('stops parsing after too much nesting', () => {
    expect(errorsOf(`${parens(MAX_NESTING + 1)} print ;`)).toEqual([
      "[line 1] Error at '1': Too much nesting.",
    ]);
  });

  it('keeps the statements before too much nesting', () => {
    expect(trees(`print 1; ${parens(MAX_NESTING + 1)}`)).toEqual(['(print 1)']);
  });

  it('counts an else branch that is not another if', () => {
    expect(errorsOf(`if (a) 1; else ${parens(MAX_NESTING)}`)).toEqual([
      TOO_DEEP,
    ]);
  });
});

describe('parse: height of the tree', () => {
  const CHAINS: [string, (n: number) => string][] = [
    ['binary operators', (n) => `print 1${' * 2'.repeat(n)};`],
    ['logical operators', (n) => `print a${' and b'.repeat(n)};`],
    ['calls', (n) => `f${'()'.repeat(n)};`],
    ['property accesses', (n) => `a${'.b'.repeat(n)};`],
    ['else if branches', (n) => `${'if (a) 0; else '.repeat(n)}print 1;`],
  ];

  const longest = MAX_TREE_HEIGHT - 2;
  const tall = `print 1${' + 1'.repeat(longest + 1)};`;

  it.each(CHAINS)('allows %s chained up to the limit', (_, make) => {
    expect(errorsOf(make(longest))).toEqual([]);
  });

  it.each(CHAINS)('rejects %s chained over the limit', (_, make) => {
    expect(errorsOf(make(longest + 1))).toEqual([
      expect.stringMatching(/Too much nesting\.$/),
    ]);
  });

  it('reports a tall tree at the first token of its statement', () => {
    expect(errorsOf(`print 1;\n${tall}`)).toEqual([
      "[line 2] Error at 'print': Too much nesting.",
    ]);
  });

  it('goes on parsing after a tall tree', () => {
    expect(errorsOf(`${tall}\nprint ;`)).toEqual([
      "[line 1] Error at 'print': Too much nesting.",
      "[line 2] Error at ';': Expect expression.",
    ]);
  });

  it('leaves a tall tree out of the statements', () => {
    expect(trees(`${tall} print 2;`)).toEqual(['(print 2)']);
  });

  it('adds up chains that sit inside one another', () => {
    const half = MAX_TREE_HEIGHT / 2;
    const inner = `(1${' * 1'.repeat(half)})`;

    expect(errorsOf(`print ${inner}${' + 1'.repeat(half)};`)).toEqual([
      "[line 1] Error at 'print': Too much nesting.",
    ]);
  });

  it('reports a tree far over the limit', () => {
    expect(errorsOf(`a${'.b'.repeat(20_000)};`)).toEqual([
      "[line 1] Error at 'a': Too much nesting.",
    ]);
  });
});

describe('parse: this', () => {
  it.each([
    ['this', 'this'],
    ['this.x', '(get this x)'],
    ['this.x = 1', '(set this x 1)'],
    ['this.m()', '(call (get this m))'],
    ['this + 1', '(+ this 1)'],
    ['f(this)', '(call f this)'],
  ])('parses %s', (source, tree) => {
    expect(exprTree(source)).toBe(tree);
  });

  it('parses this inside a method', () => {
    expect(trees('class A { m() { return this; } }')).toEqual([
      '(class A (fun m () (return this)))',
    ]);
  });

  it('rejects this as an assignment target', () => {
    expect(errorsOf('this = 1;')).toEqual([
      "[line 1] Error at '=': Invalid assignment target.",
    ]);
  });
});

describe('parse: errors and recovery', () => {
  it.each([
    ['1 + ;', ["[line 1] Error at ';': Expect expression."]],
    ['(1 + 2;', ["[line 1] Error at ';': Expect ')' after expression."]],
    ['print 1', ["[line 1] Error at end: Expect ';' after value."]],
    ['1 + 2', ["[line 1] Error at end: Expect ';' after expression."]],
    ['print 1 2;', ["[line 1] Error at '2': Expect ';' after value."]],
    ['\n\n)', ["[line 3] Error at ')': Expect expression."]],
    ['var 1;', ["[line 1] Error at '1': Expect variable name."]],
    ['var', ['[line 1] Error at end: Expect variable name.']],
    [
      'var a = 1',
      ["[line 1] Error at end: Expect ';' after variable declaration."],
    ],
    [
      'var a 1;',
      ["[line 1] Error at '1': Expect ';' after variable declaration."],
    ],
  ])('reports an error for %j', (source, messages) => {
    expect(errorsOf(source)).toEqual(messages);
  });

  it('reports the column of the bad token', () => {
    expect(parseSource('print +;').errors[0]).toMatchObject({
      line: 1,
      column: 7,
    });
  });

  it('skips a broken statement and parses the next ones', () => {
    expect(recovered('print ; print 2; print ;')).toEqual({
      trees: ['(print 2)'],
      errors: [
        "[line 1] Error at ';': Expect expression.",
        "[line 1] Error at ';': Expect expression.",
      ],
    });
  });

  it('stops skipping before print', () => {
    expect(recovered('1 + * 2\nprint 3;')).toEqual({
      trees: ['(print 3)'],
      errors: ["[line 1] Error at '*': Expect expression."],
    });
  });

  it.each([
    ['class', "[line 2] Error at '3': Expect class name."],
    ['fun', "[line 2] Error at '3': Expect function name."],
    ['var', "[line 2] Error at '3': Expect variable name."],
    ['for', "[line 2] Error at '3': Expect '(' after 'for'."],
    ['if', "[line 2] Error at '3': Expect '(' after 'if'."],
    ['while', "[line 2] Error at '3': Expect '(' after 'while'."],
    ['return', "[line 2] Error at '4': Expect ';' after return value."],
  ])('stops skipping before %s', (keyword, nextError) => {
    expect(errorsOf(`1 + * 2\n${keyword} 3 4;`)).toEqual([
      "[line 1] Error at '*': Expect expression.",
      nextError,
    ]);
  });

  it('reports one error for each broken statement', () => {
    expect(errorsOf('1 +;\n2 *;\n(3;')).toEqual([
      "[line 1] Error at ';': Expect expression.",
      "[line 2] Error at ';': Expect expression.",
      "[line 3] Error at ';': Expect ')' after expression.",
    ]);
  });
});

describe('parse: input contract', () => {
  it('throws when the last token is not EOF', () => {
    const { tokens } = scan('1;');

    expect(() => parse(tokens.slice(0, -1))).toThrow(
      'Token list must end with an EOF token.',
    );
  });

  it('throws when the token list is empty', () => {
    expect(() => parse([])).toThrow('Token list must end with an EOF token.');
  });
});
