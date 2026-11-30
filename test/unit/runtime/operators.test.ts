import { describe, expect, it } from 'vitest';
import { RuntimeError } from '../../../src/common/errors';
import {
  add,
  divide,
  greater,
  greaterEqual,
  less,
  lessEqual,
  multiply,
  negate,
  subtract,
  type BinaryOperation,
} from '../../../src/runtime/operators';
import type { LoxValue } from '../../../src/runtime/values';

function failureOf(
  operation: () => unknown,
): { line: number; message: string } | null {
  try {
    operation();
  } catch (error) {
    if (error instanceof RuntimeError) {
      return { line: error.line, message: error.message };
    }
    throw error;
  }
  return null;
}

describe('operators: results', () => {
  it.each<[string, BinaryOperation, LoxValue, LoxValue, LoxValue]>([
    ['add', add, 8, 5, 13],
    ['add', add, 'tea', 'pot', 'teapot'],
    ['subtract', subtract, 8, 5, 3],
    ['multiply', multiply, 8, 5, 40],
    ['divide', divide, 9, 4, 2.25],
    ['divide', divide, -3, 0, -Infinity],
    ['greater', greater, 6, 5, true],
    ['greater', greater, 5, 5, false],
    ['greaterEqual', greaterEqual, 5, 5, true],
    ['greaterEqual', greaterEqual, 4, 5, false],
    ['greaterEqual', greaterEqual, NaN, 5, false],
    ['less', less, 4, 5, true],
    ['less', less, 5, 5, false],
    ['lessEqual', lessEqual, 5, 5, true],
    ['lessEqual', lessEqual, 6, 5, false],
    ['lessEqual', lessEqual, NaN, 5, false],
  ])('%s of %j and %j', (_, operation, left, right, result) => {
    expect(operation(left, right, 1)).toBe(result);
  });

  it('negates a number', () => {
    expect(negate(12, 1)).toBe(-12);
  });
});

describe.each<[string, BinaryOperation]>([
  ['subtract', subtract],
  ['multiply', multiply],
  ['divide', divide],
  ['greater', greater],
  ['greaterEqual', greaterEqual],
  ['less', less],
  ['lessEqual', lessEqual],
])('operators: operands of %s', (_, operation) => {
  it.each<[LoxValue, LoxValue]>([
    ['8', 5],
    [8, '5'],
    ['8', '5'],
    [null, null],
  ])('rejects %j and %j', (left, right) => {
    expect(failureOf(() => operation(left, right, 7))).toEqual({
      line: 7,
      message: 'Operands must be numbers.',
    });
  });
});

describe('operators: errors of add and negate', () => {
  it.each<[LoxValue, LoxValue]>([
    ['8', 5],
    [8, '5'],
    [null, null],
    [true, false],
  ])('does not add %j and %j', (left, right) => {
    expect(failureOf(() => add(left, right, 7))).toEqual({
      line: 7,
      message: 'Operands must be two numbers or two strings.',
    });
  });

  it('does not build a string longer than JavaScript allows', () => {
    const half = 'x'.repeat(2 ** 28);
    expect(failureOf(() => add(half, half, 7))).toEqual({
      line: 7,
      message: 'String is too long.',
    });
  });

  it.each<[LoxValue]>([['8'], [null], [true], [{ kind: 'native' }]])(
    'does not negate %j',
    (operand) => {
      expect(failureOf(() => negate(operand, 7))).toEqual({
        line: 7,
        message: 'Operand must be a number.',
      });
    },
  );
});
