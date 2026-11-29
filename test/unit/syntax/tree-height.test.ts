import { assert, describe, expect, it } from 'vitest';
import { parse } from '../../../src/syntax/parser';
import { scan } from '../../../src/syntax/scanner';
import { isTallerThan } from '../../../src/syntax/tree-height';

const heightOf = (source: string): number => {
  const [statement] = parse(scan(source).tokens).statements;
  assert.isDefined(statement);
  let height = 0;
  while (isTallerThan(statement, height)) {
    height += 1;
  }
  return height;
};

describe('isTallerThan: height of every kind of node', () => {
  it.each([
    ['an empty block', '{}', 1],
    ['a variable without a value', 'var v;', 1],
    ['a literal', 'print 1;', 2],
    ['this', 'this;', 2],
    ['super', 'super.m;', 2],
    ['an expression statement', '!!!x;', 5],
    ['print', 'print !!!x;', 5],
    ['grouping', '(!!!x);', 6],
    ['the left operand', '!!!x + 1;', 6],
    ['the right operand', '1 + !!!x;', 6],
    ['the left logical operand', '!!!x or 1;', 6],
    ['the right logical operand', '1 and !!!x;', 6],
    ['an assigned value', 'v = !!!x;', 6],
    ['a callee', 'a.b.c.d();', 6],
    ['a later argument', 'f(1, !!!x);', 6],
    ['the object of a property', 'a.b.c.d.e;', 6],
    ['the object of a field', 'a.b.c.d.e = 1;', 6],
    ['the value of a field', 'a.b = !!!x;', 6],
    ['a variable value', 'var v = !!!x;', 5],
    ['a later statement of a block', '{ 1; print !!!x; }', 6],
    ['an if condition', 'if (!!!x) 1;', 5],
    ['a then branch', 'if (1) print !!!x;', 6],
    ['an else branch', 'if (1) 2; else print !!!x;', 6],
    ['a while condition', 'while (!!!x) 1;', 5],
    ['a while body', 'while (1) print !!!x;', 6],
    ['a function body', 'fun f() { print !!!x; }', 6],
    ['a returned value', 'fun f() { return !!!x; }', 6],
    ['a bare return', 'fun f() { return; }', 2],
    ['a method', 'class C { m() { print !!!x; } }', 7],
  ])('counts %s', (_, source, height) => {
    expect(heightOf(source)).toBe(height);
  });
});
