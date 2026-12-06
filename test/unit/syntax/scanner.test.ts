import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { formatCompileError } from '../../../src/common/errors';
import { scan } from '../../../src/syntax/scanner';
import type { TokenType } from '../../../src/syntax/token';
import { parseExpectations } from '../../official/expectations';

const types = (source: string): TokenType[] =>
  scan(source).tokens.map((token) => token.type);

describe('scan: basics', () => {
  it('returns only EOF for an empty file', () => {
    expect(scan('')).toEqual({
      tokens: [{ type: 'EOF', lexeme: '', literal: null, line: 1, column: 1 }],
      errors: [],
    });
  });

  it('ignores space, tab and carriage return', () => {
    expect(scan(' \t\r ')).toMatchObject({
      tokens: [{ type: 'EOF' }],
      errors: [],
    });
  });

  it('scans a full statement', () => {
    expect(types('print 1 + 2 * 3;')).toEqual([
      'PRINT',
      'NUMBER',
      'PLUS',
      'NUMBER',
      'STAR',
      'NUMBER',
      'SEMICOLON',
      'EOF',
    ]);
  });
});

describe('scan: operators', () => {
  it('scans tokens with one character', () => {
    expect(types('(){},.-+;*')).toEqual([
      'LEFT_PAREN',
      'RIGHT_PAREN',
      'LEFT_BRACE',
      'RIGHT_BRACE',
      'COMMA',
      'DOT',
      'MINUS',
      'PLUS',
      'SEMICOLON',
      'STAR',
      'EOF',
    ]);
  });

  it('scans operators with one or two characters', () => {
    expect(types('! != = == < <= > >=')).toEqual([
      'BANG',
      'BANG_EQUAL',
      'EQUAL',
      'EQUAL_EQUAL',
      'LESS',
      'LESS_EQUAL',
      'GREATER',
      'GREATER_EQUAL',
      'EOF',
    ]);
  });

  it('does not join operators with a space between', () => {
    expect(types('! =')).toEqual(['BANG', 'EQUAL', 'EOF']);
  });

  it('takes the longest operator', () => {
    expect(types('===')).toEqual(['EQUAL_EQUAL', 'EQUAL', 'EOF']);
  });

  it('keeps the text of two-character operators', () => {
    const lexemes = scan('!= == <= >=').tokens.map((token) => token.lexeme);

    expect(lexemes).toEqual(['!=', '==', '<=', '>=', '']);
  });

  it('treats one slash not as a comment', () => {
    expect(types('a / b')).toEqual([
      'IDENTIFIER',
      'SLASH',
      'IDENTIFIER',
      'EOF',
    ]);
  });
});

describe('scan: comments', () => {
  it('ignores a comment until the end of the line', () => {
    expect(types('1 // two\n3')).toEqual(['NUMBER', 'NUMBER', 'EOF']);
  });

  it('ignores a comment at the end of the file', () => {
    expect(types('// only a comment')).toEqual(['EOF']);
  });

  it('does not treat one slash before a new line as a comment', () => {
    expect(types('/\n/')).toEqual(['SLASH', 'SLASH', 'EOF']);
  });
});

describe('scan: numbers', () => {
  it('reads whole and decimal numbers', () => {
    const literals = scan('123 12.5 0.25').tokens.map((token) => token.literal);

    expect(literals).toEqual([123, 12.5, 0.25, null]);
  });

  it('keeps the original text in lexeme', () => {
    expect(scan('12.50').tokens[0]?.lexeme).toBe('12.50');
  });

  it('reads every digit from 0 to 9', () => {
    const token = scan('0123456789').tokens[0];

    expect(token).toMatchObject({ lexeme: '0123456789', literal: 123456789 });
  });

  it('does not include a dot after a number', () => {
    expect(types('1234.')).toEqual(['NUMBER', 'DOT', 'EOF']);
  });

  it('does not include a dot before a number', () => {
    expect(types('.1234')).toEqual(['DOT', 'NUMBER', 'EOF']);
  });

  it('stops at the second dot', () => {
    const tokens = scan('1.2.3').tokens.map((token) => [
      token.type,
      token.literal,
    ]);

    expect(tokens).toEqual([
      ['NUMBER', 1.2],
      ['DOT', null],
      ['NUMBER', 3],
      ['EOF', null],
    ]);
  });

  it('gives three tokens for number, dot and name', () => {
    expect(types('1.foo')).toEqual(['NUMBER', 'DOT', 'IDENTIFIER', 'EOF']);
  });
});

describe('scan: strings', () => {
  it('keeps the quotes in lexeme and leaves them out of literal', () => {
    const token = scan('"abc"').tokens[0];

    expect(token).toMatchObject({
      type: 'STRING',
      lexeme: '"abc"',
      literal: 'abc',
    });
  });

  it('reads an empty string', () => {
    expect(scan('""').tokens[0]?.literal).toBe('');
  });

  it('reports no error for a string with many lines', () => {
    expect(scan('"a\nb"\nx').errors).toEqual([]);
  });

  it('keeps the first line for a string with many lines', () => {
    expect(scan('"a\nb"\nx').tokens[0]).toMatchObject({
      literal: 'a\nb',
      line: 1,
      column: 1,
    });
  });

  it('counts the lines inside a string with many lines', () => {
    expect(scan('"a\nb"\nx').tokens[1]).toMatchObject({
      lexeme: 'x',
      line: 3,
      column: 1,
    });
  });

  it('keeps the right column after a multi-line string', () => {
    const { tokens } = scan('"a\nb" x');

    expect(tokens[1]).toMatchObject({ lexeme: 'x', line: 2, column: 4 });
  });

  it('does not treat two slashes inside a string as a comment', () => {
    expect(scan('"// no"').tokens[0]?.literal).toBe('// no');
  });

  it('puts the error on the first line of an unclosed string', () => {
    expect(scan('1\n"abc').errors).toEqual([
      { line: 2, column: 1, where: '', message: 'Unterminated string.' },
    ]);
  });

  it('gives no token for an unclosed string', () => {
    expect(types('1\n"abc')).toEqual(['NUMBER', 'EOF']);
  });

  it('puts the error on the first line of an unclosed multi-line string', () => {
    const { errors } = scan('x\n"abc\ndef\nghi');

    expect(errors).toEqual([
      { line: 2, column: 1, where: '', message: 'Unterminated string.' },
    ]);
  });
});

describe('scan: identifiers and keywords', () => {
  it('allows letters, digits and underscore in names', () => {
    const tokens = scan('foo _bar baz1 a_2').tokens.map((token) => [
      token.type,
      token.lexeme,
    ]);

    expect(tokens).toEqual([
      ['IDENTIFIER', 'foo'],
      ['IDENTIFIER', '_bar'],
      ['IDENTIFIER', 'baz1'],
      ['IDENTIFIER', 'a_2'],
      ['EOF', ''],
    ]);
  });

  it('allows every letter in a name', () => {
    const letters = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_';

    expect(scan(letters).tokens[0]).toMatchObject({
      type: 'IDENTIFIER',
      lexeme: letters,
    });
  });

  it('recognizes all keywords', () => {
    const source =
      'and class else false for fun if nil or print return super this true var while';

    expect(types(source)).toEqual([
      'AND',
      'CLASS',
      'ELSE',
      'FALSE',
      'FOR',
      'FUN',
      'IF',
      'NIL',
      'OR',
      'PRINT',
      'RETURN',
      'SUPER',
      'THIS',
      'TRUE',
      'VAR',
      'WHILE',
      'EOF',
    ]);
  });

  it('treats a name that starts with a keyword as one name', () => {
    expect(types('orchid')).toEqual(['IDENTIFIER', 'EOF']);
  });

  it('treats keywords as case sensitive', () => {
    expect(types('And NIL')).toEqual(['IDENTIFIER', 'IDENTIFIER', 'EOF']);
  });

  it('does not treat JavaScript names as keywords', () => {
    expect(types('constructor toString __proto__ hasOwnProperty')).toEqual([
      'IDENTIFIER',
      'IDENTIFIER',
      'IDENTIFIER',
      'IDENTIFIER',
      'EOF',
    ]);
  });
});

describe('scan: positions', () => {
  it('counts lines and starts the column again after a new line', () => {
    const tokens = scan('a b\n  c\n\nd').tokens.map((token) => [
      token.lexeme,
      token.line,
      token.column,
    ]);

    expect(tokens).toEqual([
      ['a', 1, 1],
      ['b', 1, 3],
      ['c', 2, 3],
      ['d', 4, 1],
      ['', 4, 2],
    ]);
  });

  it('counts a Windows line break as one new line', () => {
    expect(scan('a\r\nb').tokens[1]).toMatchObject({
      lexeme: 'b',
      line: 2,
      column: 1,
    });
  });

  it('reports no error for a Windows line break', () => {
    expect(scan('a\r\nb').errors).toEqual([]);
  });

  it('puts EOF on the next line after the last new line', () => {
    expect(scan('a\n').tokens[1]).toMatchObject({
      type: 'EOF',
      line: 2,
      column: 1,
    });
  });
});

describe('scan: errors', () => {
  it('reports every bad character', () => {
    expect(scan('1 @ 2 # 3').errors).toEqual([
      { line: 1, column: 3, where: '', message: 'Unexpected character.' },
      { line: 1, column: 7, where: '', message: 'Unexpected character.' },
    ]);
  });

  it('continues after a bad character', () => {
    expect(types('1 @ 2 # 3')).toEqual(['NUMBER', 'NUMBER', 'NUMBER', 'EOF']);
  });

  it('reports a letter outside a to z as a bad character', () => {
    expect(scan(String.fromCharCode(233)).errors).toEqual([
      { line: 1, column: 1, where: '', message: 'Unexpected character.' },
    ]);
  });

  it('gives no token for a letter outside a to z', () => {
    expect(types(String.fromCharCode(233))).toEqual(['EOF']);
  });

  it('reports the correct line number of an error', () => {
    const { errors } = scan('1\n2\n  ^');

    expect(errors.map(formatCompileError)).toEqual([
      '[line 3] Error: Unexpected character.',
    ]);
  });
});

describe('scan on official tests', () => {
  const suiteDirectory = fileURLToPath(
    new URL('../../official/suite/', import.meta.url),
  );
  const files = readdirSync(suiteDirectory, {
    recursive: true,
    encoding: 'utf8',
  })
    .filter((path) => path.endsWith('.lox'))
    .sort();
  const scannerErrorPattern =
    /^\[line \d+\] Error: (Unexpected character\.|Unterminated string\.)$/;

  const sourceOf = (file: string): string =>
    readFileSync(join(suiteDirectory, file), 'utf8');

  const scannerErrorsExpectedIn = (source: string): string[] =>
    parseExpectations(source)
      .compileErrors.filter((error) => scannerErrorPattern.test(error))
      .sort();

  it.each(files)('ends %s with exactly one EOF', (file) => {
    const { tokens } = scan(sourceOf(file));
    const eofPositions = tokens.flatMap((token, index) =>
      token.type === 'EOF' ? [index] : [],
    );

    expect(eofPositions).toEqual([tokens.length - 1]);
  });

  it.each(files)(
    'reports the same scanner errors as the book in %s',
    (file) => {
      const source = sourceOf(file);
      const actual = scan(source)
        .errors.map((error) => `[line ${error.line}] Error: ${error.message}`)
        .sort();

      expect(actual).toEqual(scannerErrorsExpectedIn(source));
    },
  );

  it('finds scanner errors in at least one file of the book', () => {
    const filesWithScannerErrors = files.filter(
      (file) => scannerErrorsExpectedIn(sourceOf(file)).length > 0,
    );

    expect(filesWithScannerErrors.length).toBeGreaterThan(0);
  });
});
