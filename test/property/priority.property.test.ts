import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { BACKENDS, run } from '../../src/run';

const LEVELS = {
  '=': 1,
  or: 2,
  and: 3,
  '==': 4,
  '!=': 4,
  '<': 5,
  '<=': 5,
  '>': 5,
  '>=': 5,
  '+': 6,
  '-': 6,
  '*': 7,
  '/': 7,
} as const;

const UNARY_LEVEL = 8;

type BinaryOperator = Exclude<keyof typeof LEVELS, '='>;

type Node =
  | { readonly kind: 'leaf'; readonly text: string }
  | {
      readonly kind: 'unary';
      readonly operator: '-' | '!';
      readonly operand: Node;
    }
  | {
      readonly kind: 'binary';
      readonly operator: BinaryOperator;
      readonly left: Node;
      readonly right: Node;
    }
  | { readonly kind: 'assign'; readonly target: string; readonly value: Node }
  | { readonly kind: 'call'; readonly argument: Node };

const leaf = (text: string): Node => ({ kind: 'leaf', text });

const unary = (operator: '-' | '!', operand: Node): Node => ({
  kind: 'unary',
  operator,
  operand,
});

const binary = (left: Node, operator: BinaryOperator, right: Node): Node => ({
  kind: 'binary',
  operator,
  left,
  right,
});

const assign = (target: string, value: Node): Node => ({
  kind: 'assign',
  target,
  value,
});

const call = (argument: Node): Node => ({ kind: 'call', argument });

const withFewParentheses = (node: Node, lowest = 1): string => {
  const wrap = (level: number, text: string): string =>
    level < lowest ? `(${text})` : text;
  switch (node.kind) {
    case 'leaf':
      return node.text;
    case 'call':
      return `same(${withFewParentheses(node.argument)})`;
    case 'unary':
      return wrap(
        UNARY_LEVEL,
        `${node.operator}${withFewParentheses(node.operand, UNARY_LEVEL)}`,
      );
    case 'assign':
      return wrap(
        LEVELS['='],
        `${node.target} = ${withFewParentheses(node.value, LEVELS['='])}`,
      );
    case 'binary': {
      const level = LEVELS[node.operator];
      const left = withFewParentheses(node.left, level);
      const right = withFewParentheses(node.right, level + 1);
      return wrap(level, `${left} ${node.operator} ${right}`);
    }
  }
};

const withAllParentheses = (node: Node): string => {
  switch (node.kind) {
    case 'leaf':
      return node.text;
    case 'call':
      return `same(${withAllParentheses(node.argument)})`;
    case 'unary':
      return `(${node.operator}${withAllParentheses(node.operand)})`;
    case 'assign':
      return `(${node.target} = ${withAllParentheses(node.value)})`;
    case 'binary':
      return `(${withAllParentheses(node.left)} ${node.operator} ${withAllParentheses(node.right)})`;
  }
};

const expressions = fc.letrec<{ number: Node; boolean: Node }>((tie) => {
  const joined = (
    side: 'number' | 'boolean',
    operators: readonly BinaryOperator[],
  ) =>
    fc
      .tuple(tie(side), fc.constantFrom(...operators), tie(side))
      .map(([left, operator, right]) => binary(left, operator, right));
  return {
    number: fc.oneof(
      { maxDepth: 4, withCrossShrink: true },
      {
        arbitrary: fc
          .constantFrom('0', '1', '2', '3', '7', 'x', 'y', 'box.n')
          .map(leaf),
        weight: 3,
      },
      { arbitrary: joined('number', ['+', '-', '*', '/']), weight: 4 },
      { arbitrary: joined('number', ['and', 'or']), weight: 1 },
      {
        arbitrary: tie('number').map((operand) => unary('-', operand)),
        weight: 1,
      },
      {
        arbitrary: fc
          .tuple(fc.constantFrom('x', 'y', 'box.n'), tie('number'))
          .map(([target, value]) => assign(target, value)),
        weight: 1,
      },
      { arbitrary: tie('number').map(call), weight: 1 },
    ),
    boolean: fc.oneof(
      { maxDepth: 4, withCrossShrink: true },
      { arbitrary: fc.constantFrom('true', 'false').map(leaf), weight: 2 },
      {
        arbitrary: joined('number', ['<', '<=', '>', '>=', '==', '!=']),
        weight: 3,
      },
      { arbitrary: joined('boolean', ['and', 'or', '==', '!=']), weight: 4 },
      {
        arbitrary: fc
          .oneof(tie('boolean'), tie('number'))
          .map((operand) => unary('!', operand)),
        weight: 1,
      },
    ),
  };
});

const expression = fc.oneof(expressions.number, expressions.boolean);

const programWith = (text: string): string =>
  [
    'var x = 5;',
    'var y = 11;',
    'class Box {}',
    'var box = Box();',
    'box.n = 13;',
    'fun same(value) { return value; }',
    `print ${text};`,
    'print x;',
    'print y;',
    'print box.n;',
  ].join('\n');

const one = leaf('1');
const two = leaf('2');
const three = leaf('3');

describe('operator priority', () => {
  it.each(BACKENDS)(
    'does not depend on redundant parentheses on %s',
    (backend) => {
      fc.assert(
        fc.property(expression, (node) => {
          const full = run(programWith(withAllParentheses(node)), { backend });

          expect(full.exitCode).toBe(0);
          expect(
            run(programWith(withFewParentheses(node)), { backend }),
          ).toEqual(full);
        }),
        { numRuns: 1000 },
      );
    },
  );
});

describe('expression with few parentheses', () => {
  it.each([
    ['1 - 2 - 3', binary(binary(one, '-', two), '-', three)],
    ['1 - (2 - 3)', binary(one, '-', binary(two, '-', three))],
    ['1 + 2 * 3', binary(one, '+', binary(two, '*', three))],
    ['(1 + 2) * 3', binary(binary(one, '+', two), '*', three)],
    ['1 or 2 and 3', binary(one, 'or', binary(two, 'and', three))],
    ['(1 or 2) and 3', binary(binary(one, 'or', two), 'and', three)],
    [
      '1 < 2 == 3 < 1',
      binary(binary(one, '<', two), '==', binary(three, '<', one)),
    ],
    ['--1', unary('-', unary('-', one))],
    ['-(1 + 2)', unary('-', binary(one, '+', two))],
    ['-same(1)', unary('-', call(one))],
    ['x = y = 1', assign('x', assign('y', one))],
    ['(x = 1) + 2', binary(assign('x', one), '+', two)],
  ])('is written as %s', (text, node) => {
    expect(withFewParentheses(node)).toBe(text);
  });

  it.each([
    ...Object.keys(LEVELS).map((operator) => ` ${operator} `),
    '!',
    '-(',
    'same(',
    'box.n = ',
  ])('is generated with %j', (part) => {
    const texts = fc.sample(expression, 1000).map(withFewParentheses);

    expect(texts.some((text) => text.includes(part))).toBe(true);
  });

  it('often keeps fewer parentheses than the full form', () => {
    const shorter = fc
      .sample(expression, 1000)
      .filter(
        (node) =>
          withFewParentheses(node).length < withAllParentheses(node).length,
      );

    expect(shorter.length).toBeGreaterThan(500);
  });
});
