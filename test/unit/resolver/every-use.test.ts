import { describe, expect, it } from 'vitest';
import { resolve, type ResolvedExpr } from '../../../src/resolver/resolver';
import { parse } from '../../../src/syntax/parser';
import { scan } from '../../../src/syntax/scanner';
import { usesIn } from '../../support/uses';

describe('resolve: every use of a name is recorded', () => {
  it.each([
    ['an expression statement', 'a;', 1],
    ['print', 'print a;', 1],
    ['an initializer', 'var copy = a;', 1],
    ['a block', '{ a; }', 1],
    ['if with else', 'if (a) b; else c;', 3],
    ['while', 'while (a) b;', 2],
    ['a function body and return', 'fun f() { a; return b; }', 2],
    ['a grouping and a unary operator', 'print -(a);', 1],
    ['binary and logical operators', 'print a + b or c;', 3],
    ['an assignment', 'a = b;', 2],
    ['a call', 'a(b, c);', 3],
    ['a property', 'print a.field;', 1],
    ['a property assignment', 'a.field = b;', 2],
    ['a superclass', 'class Heir < Base {}', 1],
    ['this and super', 'class H < B { m() { this; super.m(); } }', 3],
  ])('in %s', (_, source, count) => {
    const { statements } = parse(scan(source).tokens);
    const { bindings, errors } = resolve(statements);
    const uses = usesIn(statements);

    expect(errors).toEqual([]);
    expect(uses).toHaveLength(count);
    expect(uses.filter((use) => !bindings.has(use as ResolvedExpr))).toEqual(
      [],
    );
  });
});
