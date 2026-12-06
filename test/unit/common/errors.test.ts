import { describe, expect, it } from 'vitest';
import {
  RuntimeError,
  compileErrorAt,
  formatCompileError,
  formatError,
  formatRuntimeError,
  notCallable,
  onlyInstancesHaveFields,
  onlyInstancesHaveProperties,
  stackOverflow,
  superclassMustBeClass,
  undefinedProperty,
  undefinedVariable,
  wrongArity,
} from '../../../src/common/errors';
import type { Token, TokenType } from '../../../src/syntax/token';

const token = (type: TokenType, lexeme: string): Token => ({
  type,
  lexeme,
  literal: null,
  line: 2,
  column: 5,
});

describe('compileErrorAt', () => {
  it('names the lexeme of the token', () => {
    expect(compileErrorAt(token('IDENTIFIER', 'abc'), 'Bad.')).toEqual({
      line: 2,
      column: 5,
      where: "at 'abc'",
      message: 'Bad.',
    });
  });

  it('says "at end" for the end of the file', () => {
    expect(compileErrorAt(token('EOF', ''), 'Bad.').where).toBe('at end');
  });
});

describe('formatCompileError', () => {
  it('formats an error without a place', () => {
    const error = {
      line: 3,
      column: 5,
      where: '',
      message: 'Unexpected character.',
    };

    expect(formatCompileError(error)).toBe(
      '[line 3] Error: Unexpected character.',
    );
  });

  it('formats an error with a place', () => {
    const error = {
      line: 1,
      column: 7,
      where: "at ';'",
      message: 'Expect expression.',
    };

    expect(formatCompileError(error)).toBe(
      "[line 1] Error at ';': Expect expression.",
    );
  });
});

describe('undefinedVariable', () => {
  it('names the variable and keeps the line', () => {
    expect(formatRuntimeError(undefinedVariable(6, 'speed'))).toBe(
      "Undefined variable 'speed'.\n[line 6]",
    );
  });

  it('is a runtime error', () => {
    expect(undefinedVariable(1, 'speed')).toBeInstanceOf(RuntimeError);
  });
});

describe('notCallable', () => {
  it('says what can be called and keeps the line', () => {
    expect(formatRuntimeError(notCallable(9))).toBe(
      'Can only call functions and classes.\n[line 9]',
    );
  });

  it('is a runtime error', () => {
    expect(notCallable(1)).toBeInstanceOf(RuntimeError);
  });
});

describe('wrongArity', () => {
  it('names both counts and keeps the line', () => {
    expect(formatRuntimeError(wrongArity(3, 2, 5))).toBe(
      'Expected 2 arguments but got 5.\n[line 3]',
    );
  });

  it('is a runtime error', () => {
    expect(wrongArity(1, 0, 1)).toBeInstanceOf(RuntimeError);
  });
});

describe('stackOverflow', () => {
  it('keeps the line', () => {
    expect(formatRuntimeError(stackOverflow(7))).toBe(
      'Stack overflow.\n[line 7]',
    );
  });

  it('is a runtime error', () => {
    expect(stackOverflow(1)).toBeInstanceOf(RuntimeError);
  });
});

describe('onlyInstancesHaveProperties', () => {
  it('names properties and keeps the line', () => {
    expect(formatRuntimeError(onlyInstancesHaveProperties(3))).toBe(
      'Only instances have properties.\n[line 3]',
    );
  });

  it('is a runtime error', () => {
    expect(onlyInstancesHaveProperties(1)).toBeInstanceOf(RuntimeError);
  });
});

describe('onlyInstancesHaveFields', () => {
  it('names fields and keeps the line', () => {
    expect(formatRuntimeError(onlyInstancesHaveFields(8))).toBe(
      'Only instances have fields.\n[line 8]',
    );
  });

  it('is a runtime error', () => {
    expect(onlyInstancesHaveFields(1)).toBeInstanceOf(RuntimeError);
  });
});

describe('undefinedProperty', () => {
  it('names the property and keeps the line', () => {
    expect(formatRuntimeError(undefinedProperty(12, 'weight'))).toBe(
      "Undefined property 'weight'.\n[line 12]",
    );
  });

  it('is a runtime error', () => {
    expect(undefinedProperty(1, 'weight')).toBeInstanceOf(RuntimeError);
  });
});

describe('formatRuntimeError', () => {
  it('puts the line after the message', () => {
    const error = new RuntimeError(4, 'Operand must be a number.');

    expect(formatRuntimeError(error)).toBe(
      'Operand must be a number.\n[line 4]',
    );
  });

  it('stores the line and the message', () => {
    const error = new RuntimeError(9, 'Bad.');

    expect(error).toBeInstanceOf(Error);
    expect(error.line).toBe(9);
    expect(error.message).toBe('Bad.');
  });
});

describe('superclassMustBeClass', () => {
  it('names the superclass and keeps the line', () => {
    expect(formatRuntimeError(superclassMustBeClass(6))).toBe(
      'Superclass must be a class.\n[line 6]',
    );
  });

  it('is a Lox runtime error', () => {
    expect(superclassMustBeClass(1)).toBeInstanceOf(RuntimeError);
  });
});

describe('formatError', () => {
  it('formats a syntax or static error like formatCompileError', () => {
    const error = { line: 2, column: 4, where: "at 'x'", message: 'Bad.' };

    expect(formatError(error)).toBe("[line 2] Error at 'x': Bad.");
  });

  it('formats a runtime error like formatRuntimeError', () => {
    expect(formatError({ line: 5, message: 'Bad.' })).toBe('Bad.\n[line 5]');
  });

  it('formats the error object of the interpreter too', () => {
    expect(formatError(new RuntimeError(8, 'Bad.'))).toBe('Bad.\n[line 8]');
  });
});
