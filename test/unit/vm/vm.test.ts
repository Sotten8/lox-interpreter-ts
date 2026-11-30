import { describe, expect, it } from 'vitest';
import { Chunk, OpCode } from '../../../src/bytecode/chunk';
import type { RuntimeError } from '../../../src/common/errors';
import type { LoxValue } from '../../../src/runtime/values';
import { VM } from '../../../src/vm/vm';

interface Execution {
  readonly lines: string[];
  readonly error: RuntimeError | null;
}

function chunkOf(bytes: number[], constants: LoxValue[] = []): Chunk {
  const chunk = new Chunk();
  for (const constant of constants) {
    chunk.addConstant(constant);
  }
  for (const byte of bytes) {
    chunk.write(byte, 1);
  }
  return chunk;
}

function execute(chunk: Chunk): Execution {
  const lines: string[] = [];
  const error = new VM((line) => lines.push(line)).interpret(chunk);
  return { lines, error };
}

function operate(opcode: OpCode, left: number, right: number): string[] {
  const chunk = chunkOf(
    [
      ...[OpCode.Constant, 0],
      ...[OpCode.Constant, 1],
      ...[opcode, OpCode.Print, OpCode.Return],
    ],
    [left, right],
  );
  return execute(chunk).lines;
}

describe('vm: values', () => {
  it('pushes the constant named by the operand', () => {
    const chunk = chunkOf(
      [OpCode.Constant, 1, OpCode.Print, OpCode.Return],
      ['plum', 'pear'],
    );

    expect(execute(chunk).lines).toEqual(['pear']);
  });

  it.each([
    ['nil', OpCode.Nil],
    ['true', OpCode.True],
    ['false', OpCode.False],
  ])('pushes %s without a constant', (printed, opcode) => {
    const chunk = chunkOf([opcode, OpCode.Print, OpCode.Return]);

    expect(execute(chunk).lines).toEqual([printed]);
  });

  it('removes the top value with Pop', () => {
    const chunk = chunkOf([
      OpCode.True,
      OpCode.Nil,
      OpCode.Pop,
      OpCode.Print,
      OpCode.Return,
    ]);

    expect(execute(chunk).lines).toEqual(['true']);
  });

  it('keeps the values below the result of an operator', () => {
    const chunk = chunkOf(
      [
        ...[OpCode.Constant, 0],
        ...[OpCode.Constant, 1],
        ...[OpCode.Constant, 2],
        ...[OpCode.Add, OpCode.Print, OpCode.Print, OpCode.Return],
      ],
      [100, 20, 3],
    );

    expect(execute(chunk).lines).toEqual(['23', '100']);
  });
});

describe('vm: operators', () => {
  it.each([
    ['Add', OpCode.Add, '14'],
    ['Subtract', OpCode.Subtract, '10'],
    ['Multiply', OpCode.Multiply, '24'],
    ['Divide', OpCode.Divide, '6'],
    ['Greater', OpCode.Greater, 'true'],
    ['GreaterEqual', OpCode.GreaterEqual, 'true'],
    ['Less', OpCode.Less, 'false'],
    ['LessEqual', OpCode.LessEqual, 'false'],
    ['Equal', OpCode.Equal, 'false'],
  ])('applies %s to the left and right operand', (_, opcode, printed) => {
    expect(operate(opcode, 12, 2)).toEqual([printed]);
  });

  it.each([
    ['Greater', OpCode.Greater, 'false'],
    ['GreaterEqual', OpCode.GreaterEqual, 'true'],
    ['Less', OpCode.Less, 'false'],
    ['LessEqual', OpCode.LessEqual, 'true'],
    ['Equal', OpCode.Equal, 'true'],
  ])('compares two equal numbers with %s', (_, opcode, printed) => {
    expect(operate(opcode, 5, 5)).toEqual([printed]);
  });

  it.each([
    ['Add', OpCode.Add, 'Operands must be two numbers or two strings.'],
    ['Subtract', OpCode.Subtract, 'Operands must be numbers.'],
    ['Multiply', OpCode.Multiply, 'Operands must be numbers.'],
    ['Divide', OpCode.Divide, 'Operands must be numbers.'],
    ['Greater', OpCode.Greater, 'Operands must be numbers.'],
    ['GreaterEqual', OpCode.GreaterEqual, 'Operands must be numbers.'],
    ['Less', OpCode.Less, 'Operands must be numbers.'],
    ['LessEqual', OpCode.LessEqual, 'Operands must be numbers.'],
  ])('reports the error and the line of %s', (_, opcode, message) => {
    const chunk = new Chunk();
    chunk.write(OpCode.Nil, 2);
    chunk.write(OpCode.Nil, 3);
    chunk.write(opcode, 6);
    chunk.write(OpCode.Return, 8);

    expect(execute(chunk).error).toMatchObject({ line: 6, message });
  });
});

describe('vm: Not', () => {
  it.each<[LoxValue, string]>([
    [false, 'true'],
    [0, 'false'],
    ['', 'false'],
  ])('turns %j into %s', (value, printed) => {
    const chunk = chunkOf(
      [OpCode.Constant, 0, OpCode.Not, OpCode.Print, OpCode.Return],
      [value],
    );

    expect(execute(chunk).lines).toEqual([printed]);
  });

  it('turns nil into true', () => {
    const chunk = chunkOf([
      OpCode.Nil,
      OpCode.Not,
      OpCode.Print,
      OpCode.Return,
    ]);

    expect(execute(chunk).lines).toEqual(['true']);
  });
});

describe('vm: end of a run', () => {
  it('stops at Return', () => {
    const chunk = chunkOf([OpCode.Return, OpCode.Pop]);

    expect(execute(chunk)).toEqual({ lines: [], error: null });
  });

  it('reports the line of the instruction that failed', () => {
    const chunk = new Chunk();
    chunk.write(OpCode.Nil, 4);
    chunk.write(OpCode.Negate, 7);
    chunk.write(OpCode.Return, 9);

    expect(execute(chunk).error).toMatchObject({
      line: 7,
      message: 'Operand must be a number.',
    });
  });

  it('runs nothing after a runtime error', () => {
    const chunk = chunkOf([
      ...[OpCode.True, OpCode.Print],
      ...[OpCode.Nil, OpCode.Negate],
      ...[OpCode.False, OpCode.Print, OpCode.Return],
    ]);

    expect(execute(chunk).lines).toEqual(['true']);
  });

  it('rethrows errors that are not Lox runtime errors', () => {
    const chunk = chunkOf([OpCode.Nil, OpCode.Print, OpCode.Return]);
    const vm = new VM(() => {
      throw new Error('closed');
    });

    expect(() => vm.interpret(chunk)).toThrow('closed');
  });
});

describe('vm: broken bytecode', () => {
  it.each([
    ['an unknown instruction', [250], 'unknown instruction 250 at offset 0'],
    ['no Return', [OpCode.Nil], 'unknown instruction undefined at offset 1'],
    ['an empty stack', [OpCode.Pop], 'the stack is empty'],
    ['a wrong constant', [OpCode.Constant, 3], 'no constant at offset 1'],
    ['no operand', [OpCode.Constant], 'no constant at offset 1'],
  ])('fails loudly on %s', (_, bytes, message) => {
    expect(() => execute(chunkOf(bytes))).toThrow(`VM bug: ${message}.`);
  });
});
