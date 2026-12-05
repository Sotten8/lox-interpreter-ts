import fc from 'fast-check';

export const RECURSIVE_INIT = 'class R { init() { R(); } } R();';

const OPERATORS = [
  '+',
  '-',
  '*',
  '/',
  '<',
  '<=',
  '>',
  '>=',
  '==',
  '!=',
  'and',
  'or',
] as const;

const operator = fc.constantFrom(...OPERATORS);

const leaf = fc.oneof(
  { arbitrary: fc.constantFrom('1', '0', '2.5'), weight: 6 },
  {
    arbitrary: fc.constantFrom(
      'x',
      'a',
      'b.v',
      'clock()',
      'f(x)',
      'A().v',
      'B().m()',
    ),
    weight: 4,
  },
  {
    arbitrary: fc.constantFrom(
      '"s"',
      '""',
      'nil',
      'true',
      'false',
      'y',
      'f',
      'A',
    ),
    weight: 2,
  },
);

const expression = fc.letrec<{ expr: string }>((tie) => ({
  expr: fc.oneof(
    { maxDepth: 3, withCrossShrink: true },
    { arbitrary: leaf, weight: 12 },
    {
      arbitrary: fc
        .tuple(fc.constantFrom('!', '-'), tie('expr'))
        .map(([sign, value]) => `${sign}${value}`),
      weight: 2,
    },
    {
      arbitrary: fc
        .tuple(
          tie('expr'),
          fc.array(fc.tuple(operator, tie('expr')), {
            minLength: 1,
            maxLength: 3,
            size: 'max',
          }),
        )
        .map(
          ([first, rest]) =>
            `(${first}${rest.map(([sign, value]) => ` ${sign} ${value}`).join('')})`,
        ),
      weight: 3,
    },
    { arbitrary: tie('expr').map((value) => `f(${value})`), weight: 2 },
    { arbitrary: tie('expr').map((value) => `${value}.v`), weight: 1 },
  ),
})).expr;

const simple = fc.oneof(
  expression.map((value) => `print ${value};`),
  expression.map((value) => `var x = ${value};`),
  expression.map((value) => `y = ${value};`),
  expression.map((value) => `b.v = ${value};`),
  expression.map((value) => `${value};`),
);

const misplaced = fc.constantFrom(
  'return 1;',
  'super.m();',
  'print this;',
  '{ var x = x; }',
  '{ var y; var y; }',
  'class C < C {}',
  'class C { init() { return 1; } }',
  'class C { m() { return super.m(); } }',
);

const whole = fc.constantFrom(
  RECURSIVE_INIT,
  'fun g() { g(); } g();',
  'class S { init() { this.v = this; } } print S().v;',
  'class P { m() { return 1; } } class Q < P { m() { return super.m(); } } print Q().m();',
  'class P {} class Q < P { m() { return super.absent(); } } Q().m();',
  'var N = 1; class D < N {}',
  'class E { m() { return this; } } print E().m().m;',
  'fun h(p, q) {} h(1);',
);

const statement = fc.letrec<{ stmt: string }>((tie) => {
  const body = fc
    .array(tie('stmt'), { maxLength: 3, size: 'max' })
    .map((list) => list.join(' '));
  const compound = fc.oneof(
    body.map((inside) => `{ ${inside} }`),
    fc
      .tuple(expression, body, body)
      .map(
        ([test, then, other]) => `if (${test}) { ${then} } else { ${other} }`,
      ),
    body.map((inside) => `for (var k = 0; k < 2; k = k + 1) { ${inside} }`),
    body.map((inside) => `while (false) { ${inside} }`),
    fc
      .tuple(body, expression)
      .map(
        ([inside, value]) => `fun f(a) { ${inside} return ${value}; } f(x);`,
      ),
    fc
      .tuple(expression, body)
      .map(
        ([value, inside]) =>
          `class A { init() { this.v = ${value}; } m() { ${inside} return this.v; } }`,
      ),
    body.map(
      (inside) =>
        `class B < A { m() { ${inside} return super.m(); } } print B().m();`,
    ),
  );
  return {
    stmt: fc.oneof(
      { maxDepth: 2, withCrossShrink: true },
      { arbitrary: simple, weight: 6 },
      { arbitrary: compound, weight: 5 },
      { arbitrary: whole, weight: 1 },
      { arbitrary: misplaced, weight: 1 },
    ),
  };
}).stmt;

const PRELUDE = [
  'var x = 1;',
  'var y = "s";',
  'var a = 2;',
  'fun f(a) { return a; }',
  'class A { init() { this.v = 1; } m() { return this.v; } }',
  'class B < A {}',
  'var b = B();',
].join('\n');

const constructs = fc
  .array(statement, { minLength: 1, maxLength: 5, size: 'max' })
  .map((list) => [PRELUDE, ...list].join('\n'));

const noise = fc.constantFrom(
  '{',
  '}',
  '(',
  ')',
  ';',
  '"',
  '@',
  '.',
  '=',
  '-',
  'var',
  'fun',
  'class',
  'return',
  'else',
  'super',
);

const broken = fc
  .tuple(constructs, noise, fc.nat(20))
  .map(([source, extra, position]) => {
    const lines = source.split('\n');
    lines.splice(position % (lines.length + 1), 0, extra);
    return lines.join('\n');
  });

const nest = (open: string, middle: string, close: string, depth: number) =>
  `${open.repeat(depth)}${middle}${close.repeat(depth)}`;

const SHAPES: readonly ((depth: number) => string)[] = [
  (depth) => `print ${nest('(', '1', ')', depth)};`,
  (depth) => nest('{', '', '}', depth),
  (depth) => `print ${nest('!', 'true', '', depth)};`,
  (depth) => `var x; ${nest('x = ', '1', '', depth)};`,
  (depth) => `fun f(a) { return a; } print ${nest('f(', '1', ')', depth)};`,
  (depth) => nest('if (true) ', 'print 1;', '', depth),
  (depth) => `print 1${' - 1'.repeat(depth)};`,
  (depth) => `print false${' or false'.repeat(depth)};`,
  (depth) => `var x; print x${'.v'.repeat(depth)};`,
  (depth) => `fun f() { return f; } print f${'()'.repeat(depth)};`,
  (depth) => `if (false) {}${' else if (false) {}'.repeat(depth)}`,
];

const repeated = fc
  .tuple(fc.constantFrom(...SHAPES), fc.integer({ min: 0, max: 5000 }))
  .map(([shape, depth]) => shape(depth));

const nestedChains = fc
  .array(fc.array(operator, { minLength: 1, maxLength: 100, size: 'max' }), {
    minLength: 1,
    maxLength: 99,
    size: 'max',
  })
  .map((levels) => {
    const value = levels.reduce(
      (inside, signs) =>
        `(${inside}${signs.map((sign) => ` ${sign} 1`).join('')})`,
      '1',
    );
    return `print ${value};`;
  });

const TOKENS = [
  '(',
  ')',
  '{',
  '}',
  ',',
  '.',
  '-',
  '+',
  ';',
  '/',
  '*',
  '!',
  '!=',
  '=',
  '==',
  '<',
  '>',
  'x',
  '1',
  '"s"',
  '"',
  'and',
  'class',
  'else',
  'false',
  'fun',
  'if',
  'nil',
  'or',
  'print',
  'return',
  'super',
  'this',
  'true',
  'var',
] as const;

const tokens = fc
  .array(fc.constantFrom(...TOKENS), { maxLength: 60, size: 'max' })
  .map((list) => list.join(' '));

const characters = fc.string({ unit: 'binary', maxLength: 200, size: 'max' });

export const anySource: fc.Arbitrary<string> = fc.oneof(
  { arbitrary: constructs, weight: 5 },
  { arbitrary: broken, weight: 1 },
  { arbitrary: repeated, weight: 2 },
  { arbitrary: nestedChains, weight: 1 },
  { arbitrary: tokens, weight: 1 },
  { arbitrary: characters, weight: 1 },
);
