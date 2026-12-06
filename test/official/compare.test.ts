import { describe, expect, it } from 'vitest';
import type { CompileError } from '../../src/common/errors';
import { run } from '../../src/run';
import { findMismatches, type ActualResult } from './compare';
import { parseExpectations, type Expectations } from './expectations';

const expectations = (overrides: Partial<Expectations> = {}): Expectations => ({
  nonTest: false,
  output: [],
  compileErrors: [],
  runtimeError: null,
  exitCode: 0,
  ...overrides,
});

const result = (overrides: Partial<ActualResult> = {}): ActualResult => ({
  output: [],
  errors: [],
  exitCode: 0,
  ...overrides,
});

const syntaxError = (
  line: number,
  message: string,
  where = '',
): CompileError => ({ line, column: 1, where, message });

const check = (source: string): string[] =>
  findMismatches(parseExpectations(source), run(source));

describe('findMismatches: output and exit code', () => {
  it('finds nothing when output and exit code match', () => {
    expect(
      findMismatches(
        expectations({ output: ['1', '2'] }),
        result({ output: ['1', '2'] }),
      ),
    ).toEqual([]);
  });

  it('finds nothing when nothing is expected and nothing is printed', () => {
    expect(findMismatches(expectations(), result())).toEqual([]);
  });

  it.each([
    [['1', '2', '3', 'end'], ['1\n2\n3', 'end'], []],
    [['a', '', 'b'], ['a\n\nb'], []],
    [['1', '2'], ['1\n3'], ['Output differs at line 2: expected "2", got "3"']],
  ])(
    'compares the lines of a printed value that contains newlines: expected %j, printed %j',
    (expected, printed, mismatches) => {
      expect(
        findMismatches(
          expectations({ output: expected }),
          result({ output: printed }),
        ),
      ).toEqual(mismatches);
    },
  );

  it.each([
    [
      ['1', '2', '3'],
      ['1', 'x', 'y'],
      [
        'Output differs at line 2: expected "2", got "x"',
        'Output differs at line 3: expected "3", got "y"',
      ],
    ],
    [
      ['1', '2', '3'],
      ['3', '2', '1'],
      [
        'Output differs at line 1: expected "1", got "3"',
        'Output differs at line 3: expected "3", got "1"',
      ],
    ],
  ])(
    'reports every line where output differs: expected %j, printed %j',
    (expected, printed, mismatches) => {
      expect(
        findMismatches(
          expectations({ output: expected }),
          result({ output: printed }),
        ),
      ).toEqual(mismatches);
    },
  );

  describe('with many differing lines', () => {
    const differing = (count: number): string[] => {
      const lines = Array.from({ length: count }, (_, index) => `${index}`);
      return findMismatches(
        expectations({ output: lines.map((line) => `a${line}`) }),
        result({ output: lines.map((line) => `b${line}`) }),
      );
    };

    const firstFive = [
      'Output differs at line 1: expected "a0", got "b0"',
      'Output differs at line 2: expected "a1", got "b1"',
      'Output differs at line 3: expected "a2", got "b2"',
      'Output differs at line 4: expected "a3", got "b3"',
      'Output differs at line 5: expected "a4", got "b4"',
    ];

    it('lists up to five lines and nothing more', () => {
      expect(differing(5)).toEqual(firstFive);
    });

    it('shows five lines and counts the rest', () => {
      expect(differing(6)).toEqual([...firstFive, '... and 1 more']);
    });

    it('counts all the lines after the fifth', () => {
      expect(differing(9)).toEqual([...firstFive, '... and 4 more']);
    });
  });

  it.each([
    [
      'a missing line',
      ['1', '2'],
      ['1'],
      ['Output differs at line 2: expected "2", got nothing'],
    ],
    [
      'an extra line',
      ['1'],
      ['1', '2'],
      ['Output differs at line 2: expected nothing, got "2"'],
    ],
    [
      'an empty line',
      [''],
      [],
      ['Output differs at line 1: expected "", got nothing'],
    ],
  ])('reports %s', (_, expected, printed, mismatches) => {
    expect(
      findMismatches(
        expectations({ output: expected }),
        result({ output: printed }),
      ),
    ).toEqual(mismatches);
  });

  it('reports a wrong exit code', () => {
    expect(findMismatches(expectations(), result({ exitCode: 70 }))).toEqual([
      'Expected exit code 0, got 70',
    ]);
  });
});

describe('findMismatches: compile errors', () => {
  const unexpected = expectations({
    compileErrors: ['[line 1] Error: Unexpected character.'],
    exitCode: 65,
  });
  const unexpectedCharacter = syntaxError(1, 'Unexpected character.');

  it('matches errors written as [line N] Error ...', () => {
    expect(
      findMismatches(
        unexpected,
        result({ errors: [unexpectedCharacter], exitCode: 65 }),
      ),
    ).toEqual([]);
  });

  it('matches an error with another line and message', () => {
    expect(
      findMismatches(
        expectations({ compileErrors: ['[line 12] Error: a.'], exitCode: 65 }),
        result({ errors: [syntaxError(12, 'a.')], exitCode: 65 }),
      ),
    ).toEqual([]);
  });

  it('matches an error with a place', () => {
    expect(
      findMismatches(
        expectations({
          compileErrors: ["[line 3] Error at ';': Expect expression."],
          exitCode: 65,
        }),
        result({
          errors: [syntaxError(3, 'Expect expression.', "at ';'")],
          exitCode: 65,
        }),
      ),
    ).toEqual([]);
  });

  it.each([
    [
      'expected in order, reported in reverse',
      ['[line 1] Error: a.', '[line 2] Error: b.'],
      [syntaxError(2, 'b.'), syntaxError(1, 'a.')],
    ],
    [
      'expected in reverse, reported in order',
      ['[line 2] Error: b.', '[line 1] Error: a.'],
      [syntaxError(1, 'a.'), syntaxError(2, 'b.')],
    ],
  ])('ignores the order of errors: %s', (_, compileErrors, errors) => {
    expect(
      findMismatches(
        expectations({ compileErrors, exitCode: 65 }),
        result({ errors, exitCode: 65 }),
      ),
    ).toEqual([]);
  });

  it.each([
    [
      'another line',
      [syntaxError(2, 'Unexpected character.')],
      'Expected errors ["[line 1] Error: Unexpected character."], got ["[line 2] Error: Unexpected character."]',
    ],
    [
      'another message',
      [syntaxError(1, 'Boom.')],
      'Expected errors ["[line 1] Error: Unexpected character."], got ["[line 1] Error: Boom."]',
    ],
    [
      'no error',
      [],
      'Expected errors ["[line 1] Error: Unexpected character."], got []',
    ],
  ])('reports errors that do not match: %s', (_, errors, message) => {
    expect(
      findMismatches(unexpected, result({ errors, exitCode: 65 })),
    ).toEqual([message]);
  });

  it('counts a repeated error', () => {
    expect(
      findMismatches(
        unexpected,
        result({
          errors: [unexpectedCharacter, unexpectedCharacter],
          exitCode: 65,
        }),
      ),
    ).toEqual([
      'Expected errors ["[line 1] Error: Unexpected character."], got ["[line 1] Error: Unexpected character.","[line 1] Error: Unexpected character."]',
    ]);
  });

  it('reports an error nobody expected', () => {
    expect(
      findMismatches(
        expectations(),
        result({ errors: [syntaxError(1, 'Boom.')], exitCode: 65 }),
      ),
    ).toEqual([
      'Expected exit code 0, got 65',
      'Expected errors [], got ["[line 1] Error: Boom."]',
    ]);
  });
});

describe('findMismatches: runtime errors', () => {
  const failing = expectations({
    output: ['1'],
    runtimeError: { line: 2, message: 'Operand must be a number.' },
    exitCode: 70,
  });

  it('matches the message and the line', () => {
    expect(
      findMismatches(
        failing,
        result({
          output: ['1'],
          errors: [{ line: 2, message: 'Operand must be a number.' }],
          exitCode: 70,
        }),
      ),
    ).toEqual([]);
  });

  it.each([
    [
      'a wrong line',
      { line: 3, message: 'Operand must be a number.' },
      'Expected errors ["Operand must be a number.\\n[line 2]"], got ["Operand must be a number.\\n[line 3]"]',
    ],
    [
      'a wrong message',
      { line: 2, message: 'Operands must be numbers.' },
      'Expected errors ["Operand must be a number.\\n[line 2]"], got ["Operands must be numbers.\\n[line 2]"]',
    ],
  ])('reports %s', (_, error, message) => {
    expect(
      findMismatches(
        failing,
        result({ output: ['1'], errors: [error], exitCode: 70 }),
      ),
    ).toEqual([message]);
  });

  it('reports a program that finished without the error', () => {
    expect(findMismatches(failing, result({ output: ['1'] }))).toEqual([
      'Expected exit code 70, got 0',
      'Expected errors ["Operand must be a number.\\n[line 2]"], got []',
    ]);
  });
});

describe('findMismatches: annotated programs', () => {
  it('passes a program with the expected compile error', () => {
    expect(check("print ; // Error at ';': Expect expression.\n")).toEqual([]);
  });

  it('passes a program with the expected runtime error', () => {
    expect(
      check(
        'print 1; // expect: 1\nprint -"a"; // expect runtime error: Operand must be a number.\n',
      ),
    ).toEqual([]);
  });

  it('fails a program: its output is not what the comment says', () => {
    expect(check('print 1 + 2; // expect: 4\n')).toEqual([
      'Output differs at line 1: expected "4", got "3"',
    ]);
  });
});
