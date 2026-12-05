import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { BACKENDS, run } from '../../src/run';

const SHORT_CIRCUIT = ['and', 'or'] as const;
const EQUALITY = ['==', '!='] as const;

type BinaryOperator =
  (typeof SHORT_CIRCUIT)[number] | (typeof EQUALITY)[number];

type Value = null | boolean | number | string;

type Node =
  | { readonly kind: 'literal'; readonly value: Value }
  | { readonly kind: 'not'; readonly operand: Node }
  | {
      readonly kind: 'binary';
      readonly operator: BinaryOperator;
      readonly left: Node;
      readonly right: Node;
    };

const literal: fc.Arbitrary<Node> = fc
  .oneof(
    { arbitrary: fc.constant(null), weight: 3 },
    { arbitrary: fc.boolean(), weight: 2 },
    { arbitrary: fc.constantFrom(0, 1, 2.5), weight: 3 },
    { arbitrary: fc.constantFrom('', '0', 'nil', 'false'), weight: 3 },
  )
  .map((value) => ({ kind: 'literal', value }));

const nodes = fc.letrec<{ node: Node; operation: Node }>((tie) => {
  const binary = (operators: readonly BinaryOperator[]) =>
    fc.record({
      kind: fc.constant('binary' as const),
      operator: fc.constantFrom(...operators),
      left: tie('node'),
      right: tie('node'),
    });
  return {
    node: fc.oneof(
      { maxDepth: 5, withCrossShrink: true },
      literal,
      tie('operation'),
    ),
    operation: fc.oneof(
      {
        arbitrary: fc.record({
          kind: fc.constant('not' as const),
          operand: tie('node'),
        }),
        weight: 1,
      },
      { arbitrary: binary(SHORT_CIRCUIT), weight: 4 },
      { arbitrary: binary(EQUALITY), weight: 2 },
    ),
  };
});

const isTrueInLox = (value: Value): boolean =>
  value !== null && value !== false;

const evaluate = (node: Node): Value => {
  if (node.kind === 'literal') {
    return node.value;
  }
  if (node.kind === 'not') {
    return !isTrueInLox(evaluate(node.operand));
  }
  const left = evaluate(node.left);
  switch (node.operator) {
    case 'and':
      return isTrueInLox(left) ? evaluate(node.right) : left;
    case 'or':
      return isTrueInLox(left) ? left : evaluate(node.right);
    case '==':
      return left === evaluate(node.right);
    case '!=':
      return left !== evaluate(node.right);
  }
};

const sourceOf = (node: Node): string => {
  if (node.kind === 'literal') {
    if (node.value === null) {
      return 'nil';
    }
    return typeof node.value === 'string'
      ? `"${node.value}"`
      : String(node.value);
  }
  if (node.kind === 'not') {
    return `!${sourceOf(node.operand)}`;
  }
  return `(${sourceOf(node.left)} ${node.operator} ${sourceOf(node.right)})`;
};

const printed = (value: Value): string =>
  value === null ? 'nil' : String(value);

describe('logical operators against a model of Lox truthiness', () => {
  it.each(BACKENDS)('print the value of the model on %s', (backend) => {
    fc.assert(
      fc.property(nodes.operation, (node) => {
        expect(run(`print ${sourceOf(node)};`, { backend })).toEqual({
          output: [printed(evaluate(node))],
          errors: [],
          exitCode: 0,
        });
      }),
      { numRuns: 1000 },
    );
  });
});

describe('generated logical expressions', () => {
  const sample = () => fc.sample(nodes.operation, 1000);

  const shareOf = (test: (node: Node) => boolean) =>
    sample().filter(test).length / 1000;

  it.each(['!', ' and ', ' or ', ' == ', ' != '])('use %j', (operator) => {
    expect(
      shareOf((node) => sourceOf(node).includes(operator)),
    ).toBeGreaterThan(0.2);
  });

  it.each(['nil', 'boolean', 'number', 'string'])('often give a %s', (type) => {
    expect(
      shareOf((node) => {
        const value = evaluate(node);
        return (value === null ? 'nil' : typeof value) === type;
      }),
    ).toBeGreaterThan(0.03);
  });
});
