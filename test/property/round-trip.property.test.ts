import fc from 'fast-check';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assert, describe, expect, it } from 'vitest';
import type { Stmt } from '../../src/syntax/ast';
import { format } from '../../src/syntax/formatter';
import { parse } from '../../src/syntax/parser';
import { scan } from '../../src/syntax/scanner';
import { program } from './programs';
import { anySource } from './sources';

const TIMEOUT = 60000;
const SUITE = join(import.meta.dirname, '..', 'official', 'suite');
const POSITION_ONLY = ['token', 'paren', 'thenEnd', 'bodyEnd'];

const read = (source: string) => {
  const scanned = scan(source);
  const parsed = parse(scanned.tokens);
  return {
    statements: parsed.statements,
    errors: [...scanned.errors, ...parsed.errors],
  };
};

const withoutPositions = (node: unknown): unknown => {
  if (Array.isArray(node)) {
    return node.map(withoutPositions);
  }
  if (typeof node !== 'object' || node === null) {
    return node;
  }
  if ('lexeme' in node) {
    return node.lexeme;
  }
  return Object.fromEntries(
    Object.entries(node)
      .filter(([key]) => !POSITION_ONLY.includes(key))
      .map(([key, value]) => [key, withoutPositions(value)]),
  );
};

const expectSameTree = (statements: readonly Stmt[]): void => {
  const text = format(statements);
  const again = read(text);

  expect(again.errors).toEqual([]);
  expect(withoutPositions(again.statements)).toEqual(
    withoutPositions(statements),
  );
  expect(format(again.statements)).toBe(text);
};

describe('parse, format and parse again', () => {
  it(
    'gives the same tree for generated programs',
    () => {
      fc.assert(
        fc.property(program, (source) => {
          const { statements, errors } = read(source);

          expect(errors).toEqual([]);
          expectSameTree(statements);
        }),
        { numRuns: 500 },
      );
    },
    TIMEOUT,
  );

  it(
    'gives the same tree for any text without syntax errors',
    () => {
      fc.assert(
        fc.property(anySource, (source) => {
          const { statements, errors } = read(source);
          fc.pre(errors.length === 0);

          expectSameTree(statements);
        }),
        { numRuns: 500 },
      );
    },
    TIMEOUT,
  );

  it('gives the same tree for every number a literal can hold', () => {
    const [statement] = read('print 0;').statements;
    assert(statement?.kind === 'print');
    assert(statement.expression.kind === 'literal');
    const literal = statement.expression;

    fc.assert(
      fc.property(fc.double({ min: 0, noNaN: true }), (value) => {
        const text = format([
          { ...statement, expression: { ...literal, value } },
        ]);
        const [again] = read(text).statements;

        expect(withoutPositions(again)).toEqual({
          kind: 'print',
          expression: { kind: 'literal', value },
        });
      }),
      {
        numRuns: 1000,
        examples: [
          [1e21],
          [1e-7],
          [Number.MAX_VALUE],
          [Number.MIN_VALUE],
          [Infinity],
        ],
      },
    );
  });

  it(
    'gives the same tree for the files of the official suite',
    () => {
      const parsed = readdirSync(SUITE, { recursive: true, encoding: 'utf8' })
        .filter((name) => name.endsWith('.lox'))
        .map((name) => ({
          name,
          ...read(readFileSync(join(SUITE, name), 'utf8')),
        }))
        .filter((file) => file.errors.length === 0);
      const changed = parsed.filter((file) => {
        const again = read(format(file.statements));
        return (
          again.errors.length > 0 ||
          JSON.stringify(withoutPositions(again.statements)) !==
            JSON.stringify(withoutPositions(file.statements))
        );
      });

      expect(parsed.length).toBeGreaterThan(200);
      expect(changed.map((file) => file.name)).toEqual([]);
    },
    TIMEOUT,
  );
});
