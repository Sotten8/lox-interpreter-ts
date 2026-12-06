import { describe, expect, it } from 'vitest';
import { printExpr } from '../../../src/syntax/ast-printer';

describe('ast-printer: string literals', () => {
  it.each([
    ['a line break', 'up\ndown', '"up\\ndown"'],
    ['a carriage return', 'left\rright', '"left\\rright"'],
    ['a backslash', 'in\\out', '"in\\\\out"'],
  ])('escapes %s', (_, value, printed) => {
    const token = {
      type: 'STRING',
      lexeme: '',
      literal: value,
      line: 1,
      column: 1,
    } as const;

    expect(printExpr({ kind: 'literal', value, token })).toBe(printed);
  });
});
