import { RuntimeError } from '../common/errors';
import type { LoxValue } from './values';

export type BinaryOperation = (
  left: LoxValue,
  right: LoxValue,
  line: number,
) => LoxValue;

function numeric(
  operation: (left: number, right: number) => LoxValue,
): BinaryOperation {
  return (left, right, line) => {
    if (typeof left === 'number' && typeof right === 'number') {
      return operation(left, right);
    }
    throw new RuntimeError(line, 'Operands must be numbers.');
  };
}

export const subtract = numeric((left, right) => left - right);
export const multiply = numeric((left, right) => left * right);
export const divide = numeric((left, right) => left / right);
export const greater = numeric((left, right) => left > right);
export const greaterEqual = numeric((left, right) => left >= right);
export const less = numeric((left, right) => left < right);
export const lessEqual = numeric((left, right) => left <= right);

export function add(left: LoxValue, right: LoxValue, line: number): LoxValue {
  if (typeof left === 'number' && typeof right === 'number') {
    return left + right;
  }
  if (typeof left === 'string' && typeof right === 'string') {
    try {
      return left + right;
    } catch {
      throw new RuntimeError(line, 'String is too long.');
    }
  }
  throw new RuntimeError(line, 'Operands must be two numbers or two strings.');
}

export function negate(operand: LoxValue, line: number): LoxValue {
  if (typeof operand === 'number') {
    return -operand;
  }
  throw new RuntimeError(line, 'Operand must be a number.');
}
