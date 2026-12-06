import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { resolve } from '../../src/resolver/resolver';
import { Interpreter } from '../../src/interpreter/interpreter';
import { run } from '../../src/run';
import { stringify } from '../../src/runtime/values';
import { MAX_NESTING, MAX_TREE_HEIGHT, parse } from '../../src/syntax/parser';
import { scan } from '../../src/syntax/scanner';

const OPERATORS = ['+', '-', '*', '/'] as const;

type Operator = (typeof OPERATORS)[number];

type Tree = number | { op: Operator; left: Tree; right: Tree };

const operator = fc.constantFrom<Operator>(...OPERATORS);

const number = fc.integer({ min: 0, max: 20 });

const DEEPEST_OPERAND = 3;

const operand: fc.Arbitrary<Tree> = fc.letrec<{ tree: Tree }>((tie) => ({
  tree: fc.oneof(
    { maxDepth: DEEPEST_OPERAND, withCrossShrink: true },
    number,
    fc.record({ op: operator, left: tie('tree'), right: tie('tree') }),
  ),
})).tree;

const step = fc.record({ op: operator, operand, onLeft: fc.boolean() });

const tree: fc.Arbitrary<Tree> = fc
  .tuple(
    operand,
    fc.array(step, {
      minLength: 1,
      maxLength: MAX_NESTING - DEEPEST_OPERAND,
      size: 'max',
    }),
  )
  .map(([innermost, steps]) =>
    steps.reduce<Tree>(
      (inside, { op, operand: other, onLeft }) =>
        onLeft
          ? { op, left: other, right: inside }
          : { op, left: inside, right: other },
      innermost,
    ),
  );

const depthOf = (node: Tree): number =>
  typeof node === 'number'
    ? 0
    : 1 + Math.max(depthOf(node.left), depthOf(node.right));

const deepestTree = Array.from({ length: MAX_NESTING }).reduce<Tree>(
  (inside) => ({ op: '-', left: 1, right: inside }),
  1,
);

const withParentheses = (node: Tree): string =>
  typeof node === 'number'
    ? String(node)
    : `(${withParentheses(node.left)} ${node.op} ${withParentheses(node.right)})`;

const chain = (constraints: fc.ArrayConstraints): fc.Arbitrary<string> =>
  fc
    .tuple(number, fc.array(fc.tuple(operator, number), constraints))
    .map(([first, rest]) =>
      [String(first), ...rest.map(([op, value]) => `${op} ${value}`)].join(' '),
    );

const flat = chain({ minLength: 1, maxLength: 8, size: 'max' });

const MOST_OPERATORS = MAX_TREE_HEIGHT - 2;

const long = chain({ minLength: 1, maxLength: MOST_OPERATORS, size: 'max' });

const operatorsIn = (expression: string): number =>
  (expression.split(' ').length - 1) / 2;

const loxOutput = (expression: string): string[] => {
  const lines: string[] = [];
  const { statements } = parse(scan(`print ${expression};`).tokens);
  new Interpreter((line) => lines.push(line)).interpret(
    statements,
    resolve(statements).bindings,
  );
  return lines;
};

const javaScriptResult = (expression: string): string[] => [
  stringify(new Function(`return ${expression};`)() as number),
];

describe('interpret: properties', () => {
  it('matches JavaScript on flat expressions', () => {
    fc.assert(
      fc.property(flat, (expression) => {
        const expected = javaScriptResult(expression);
        const actual = loxOutput(expression);

        return actual.length === 1 && actual[0] === expected[0];
      }),
      { numRuns: 1000 },
    );
  });

  it('generates chains close to the tree height limit', () => {
    const longest = Math.max(...fc.sample(long, 1000).map(operatorsIn));

    expect(longest).toBeGreaterThan(MOST_OPERATORS - 20);
  });

  it('matches JavaScript on chains up to the tree height limit', () => {
    fc.assert(
      fc.property(long, (expression) => {
        expect(run(`print ${expression};`)).toEqual({
          output: javaScriptResult(expression),
          errors: [],
          exitCode: 0,
        });
      }),
      { numRuns: 100, examples: [[`1${' - 1'.repeat(MOST_OPERATORS)}`]] },
    );
  });

  it('generates trees close to the nesting limit', () => {
    const deepest = Math.max(...fc.sample(tree, 1000).map(depthOf));

    expect(deepest).toBeGreaterThan(MAX_NESTING - 10);
  });

  it('never generates a bare number instead of a tree', () => {
    const shallowest = Math.min(...fc.sample(tree, 1000).map(depthOf));

    expect(shallowest).toBeGreaterThan(0);
  });

  it('matches JavaScript on fully parenthesized expressions', () => {
    fc.assert(
      fc.property(tree, (node) => {
        const expression = withParentheses(node);
        const expected = javaScriptResult(expression);
        const actual = loxOutput(expression);

        return actual.length === 1 && actual[0] === expected[0];
      }),
      { numRuns: 1000, examples: [[deepestTree]] },
    );
  });
});
