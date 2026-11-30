import { describe, expect, it } from 'vitest';
import { OpCode, type Chunk } from '../../../src/bytecode/chunk';
import { compile } from '../../../src/compiler/compiler';
import { parse } from '../../../src/syntax/parser';
import { scan } from '../../../src/syntax/scanner';

function compileSource(source: string): Chunk {
  return compile(parse(scan(source).tokens).statements);
}

const codeOf = (source: string): number[] => compileSource(source).code;

describe('compiler: statements', () => {
  it('compiles an empty program to Return', () => {
    expect(codeOf('')).toEqual([OpCode.Return]);
  });

  it('drops the value of an expression statement', () => {
    expect(codeOf('nil;')).toEqual([OpCode.Nil, OpCode.Pop, OpCode.Return]);
  });

  it('prints the value of a print statement', () => {
    expect(codeOf('print nil;')).toEqual([
      OpCode.Nil,
      OpCode.Print,
      OpCode.Return,
    ]);
  });

  it('compiles statements in their order', () => {
    expect(codeOf('true; print false;')).toEqual([
      ...[OpCode.True, OpCode.Pop],
      ...[OpCode.False, OpCode.Print],
      OpCode.Return,
    ]);
  });
});

describe('compiler: literals', () => {
  it.each([
    ['nil', OpCode.Nil],
    ['true', OpCode.True],
    ['false', OpCode.False],
  ])('uses an own instruction for %s', (source, opcode) => {
    const chunk = compileSource(`${source};`);

    expect(chunk.code).toEqual([opcode, OpCode.Pop, OpCode.Return]);
    expect(chunk.constants).toEqual([]);
  });

  it.each([
    ['48.5', 48.5],
    ['0', 0],
    ['"fig"', 'fig'],
    ['""', ''],
  ])('puts %s into the constants', (source, value) => {
    const chunk = compileSource(`${source};`);

    expect(chunk.code).toEqual([OpCode.Constant, 0, OpCode.Pop, OpCode.Return]);
    expect(chunk.constants).toEqual([value]);
  });

  it('adds no instruction for parentheses', () => {
    expect(codeOf('((nil));')).toEqual(codeOf('nil;'));
  });
});

describe('compiler: operators', () => {
  it.each([
    ['!', [OpCode.Not]],
    ['-', [OpCode.Negate]],
  ])('puts the operand before unary %s', (operator, opcodes) => {
    expect(codeOf(`${operator}true;`)).toEqual([
      OpCode.True,
      ...opcodes,
      OpCode.Pop,
      OpCode.Return,
    ]);
  });

  it.each([
    ['+', [OpCode.Add]],
    ['-', [OpCode.Subtract]],
    ['*', [OpCode.Multiply]],
    ['/', [OpCode.Divide]],
    ['==', [OpCode.Equal]],
    ['!=', [OpCode.Equal, OpCode.Not]],
    ['>', [OpCode.Greater]],
    ['>=', [OpCode.GreaterEqual]],
    ['<', [OpCode.Less]],
    ['<=', [OpCode.LessEqual]],
  ])('puts both operands before %s', (operator, opcodes) => {
    expect(codeOf(`true ${operator} false;`)).toEqual([
      OpCode.True,
      OpCode.False,
      ...opcodes,
      OpCode.Pop,
      OpCode.Return,
    ]);
  });

  it('keeps the order of the constants of an expression', () => {
    const chunk = compileSource('8 - 3 * 2;');

    expect(chunk.code).toEqual([
      ...[OpCode.Constant, 0],
      ...[OpCode.Constant, 1],
      ...[OpCode.Constant, 2],
      ...[OpCode.Multiply, OpCode.Subtract],
      ...[OpCode.Pop, OpCode.Return],
    ]);
    expect(chunk.constants).toEqual([8, 3, 2]);
  });
});

describe('compiler: lines', () => {
  it('gives a binary instruction the line of its operator', () => {
    const chunk = compileSource('true\n+\n\nfalse;');

    expect(chunk.lineAt(2)).toBe(2);
  });

  it('gives a unary instruction the line of its operator', () => {
    const chunk = compileSource('\n-\n\ntrue;');

    expect(chunk.lineAt(1)).toBe(2);
  });

  it('gives both instructions of != the line of the operator', () => {
    const chunk = compileSource('true\n\n!= false;');

    expect([chunk.lineAt(2), chunk.lineAt(3)]).toEqual([3, 3]);
  });

  it('starts on the first line', () => {
    expect(compileSource('nil;').lineAt(0)).toBe(1);
  });
});

describe('compiler: not supported yet', () => {
  it.each([
    ['var a;', 'var'],
    ['{}', 'block'],
    ['a;', 'variable'],
    ['print true and false;', 'logical'],
  ])('rejects %s', (source, kind) => {
    expect(() => compileSource(source)).toThrow(
      new Error(`The VM does not support '${kind}' yet.`),
    );
  });
});
