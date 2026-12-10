import { describe, expect, it } from 'vitest';
import {
  Chunk,
  CompiledFunction,
  OpCode,
  type UpvalueDescriptor,
} from '../../../src/bytecode/chunk';
import type { RuntimeError } from '../../../src/common/errors';
import { compile } from '../../../src/compiler/compiler';
import type { LoxValue } from '../../../src/runtime/values';
import { parse } from '../../../src/syntax/parser';
import { scan } from '../../../src/syntax/scanner';
import { Closure } from '../../../src/vm/closure';
import { VM } from '../../../src/vm/vm';
import { VmClass, VmInstance } from '../../../src/vm/vm-class';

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

describe('vm: global variables', () => {
  it('reads the value that a name was defined with', () => {
    const chunk = chunkOf(
      [
        ...[OpCode.Constant, 1, OpCode.DefineGlobal, 0],
        ...[OpCode.GetGlobal, 0, OpCode.Print, OpCode.Return],
      ],
      ['size', 'large'],
    );

    expect(execute(chunk).lines).toEqual(['large']);
  });

  it('removes the value that it defines a name with', () => {
    const chunk = chunkOf(
      [
        ...[OpCode.True, OpCode.Nil, OpCode.DefineGlobal, 0],
        ...[OpCode.Print, OpCode.Return],
      ],
      ['size'],
    );

    expect(execute(chunk).lines).toEqual(['true']);
  });

  it('replaces the value of a name that is defined again', () => {
    const chunk = chunkOf(
      [
        ...[OpCode.True, OpCode.DefineGlobal, 0],
        ...[OpCode.False, OpCode.DefineGlobal, 0],
        ...[OpCode.GetGlobal, 0, OpCode.Print, OpCode.Return],
      ],
      ['size'],
    );

    expect(execute(chunk).lines).toEqual(['false']);
  });

  it('keeps the assigned value on the stack and in the name', () => {
    const chunk = chunkOf(
      [
        ...[OpCode.Nil, OpCode.DefineGlobal, 0],
        ...[OpCode.True, OpCode.SetGlobal, 0, OpCode.Print],
        ...[OpCode.GetGlobal, 0, OpCode.Print, OpCode.Return],
      ],
      ['size'],
    );

    expect(execute(chunk).lines).toEqual(['true', 'true']);
  });

  it.each([
    ['GetGlobal', [OpCode.GetGlobal, 0]],
    ['SetGlobal', [OpCode.True, OpCode.SetGlobal, 0]],
  ])('reports an undefined name of %s with its line', (_, bytes) => {
    const chunk = chunkOf([...bytes, OpCode.Return], ['ghost']);

    expect(execute(chunk).error).toMatchObject({
      line: 1,
      message: "Undefined variable 'ghost'.",
    });
  });

  it('takes the line from the instruction that failed', () => {
    const chunk = new Chunk();
    chunk.addConstant('ghost');
    chunk.write(OpCode.GetGlobal, 5);
    chunk.write(0, 9);

    expect(execute(chunk).error?.line).toBe(5);
  });

  it('does not define a name that it fails to assign', () => {
    const vm = new VM(() => {});
    const assign = chunkOf([OpCode.True, OpCode.SetGlobal, 0], ['ghost']);
    const read = chunkOf([OpCode.GetGlobal, 0, OpCode.Return], ['ghost']);

    vm.interpret(assign);

    expect(vm.interpret(read)?.message).toBe("Undefined variable 'ghost'.");
  });
});

describe('vm: a second program after a runtime error', () => {
  const compiled = (source: string): Chunk =>
    compile(parse(scan(source).tokens).statements).chunk;

  const printedBySecond = (first: string, second: string): string[] => {
    const lines: string[] = [];
    const vm = new VM((line) => lines.push(line), 3);

    expect(vm.interpret(compiled(first))).not.toBeNull();
    expect(vm.interpret(compiled(second))).toBeNull();
    return lines;
  };

  it('starts with an empty stack', () => {
    const lines = printedBySecond(
      'fun fail() { var left = 1; return left + nil; } fail();',
      '{ var fresh = 7; print fresh; }',
    );

    expect(lines).toEqual(['7']);
  });

  it('forgets the calls that did not return', () => {
    const lines = printedBySecond(
      'fun forever() { forever(); } forever();',
      'fun down(n) { if (n > 0) down(n - 1); } down(2); print "done";',
    );

    expect(lines).toEqual(['done']);
  });

  it('keeps a variable that a closure captured before the error', () => {
    const lines = printedBySecond(
      'var saved; fun make() { var kept = "kept"; fun read() { return kept; } saved = read; nil(); } make();',
      '{ var a = "a"; var b = "b"; print saved(); }',
    );

    expect(lines).toEqual(['kept']);
  });
});

describe('vm: local variables', () => {
  it.each([
    [0, 'low'],
    [1, 'high'],
  ])('reads slot %i from the bottom of the stack', (slot, printed) => {
    const chunk = chunkOf(
      [
        ...[OpCode.Constant, 0, OpCode.Constant, 1],
        ...[OpCode.GetLocal, slot, OpCode.Print, OpCode.Return],
      ],
      ['low', 'high'],
    );

    expect(execute(chunk).lines).toEqual([printed]);
  });

  it('writes the top value into a slot and keeps it on top', () => {
    const chunk = chunkOf([
      ...[OpCode.Nil, OpCode.True],
      ...[OpCode.SetLocal, 0, OpCode.Print],
      ...[OpCode.Print, OpCode.Return],
    ]);

    expect(execute(chunk).lines).toEqual(['true', 'true']);
  });
});

describe('vm: broken variable instructions', () => {
  it.each([
    ['a name that is not text', [OpCode.GetGlobal, 1], 'no name at offset 1'],
    ['no name', [OpCode.GetGlobal], 'no constant at offset 1'],
    ['a read above the stack', [OpCode.GetLocal, 0], 'no local at offset 1'],
    [
      'a read at the top',
      [OpCode.Nil, OpCode.GetLocal, 1],
      'no local at offset 2',
    ],
    [
      'a write above the stack',
      [OpCode.Nil, OpCode.SetLocal, 4],
      'no local at offset 2',
    ],
    ['no slot', [OpCode.Nil, OpCode.GetLocal], 'no local at offset 2'],
    [
      'an assignment without a value',
      [OpCode.Nil, OpCode.DefineGlobal, 0, OpCode.SetGlobal, 0],
      'the stack is empty',
    ],
  ])('fails loudly on %s', (_, bytes, message) => {
    const chunk = chunkOf(bytes, ['size', 7]);

    expect(() => execute(chunk)).toThrow(new Error(`VM bug: ${message}.`));
  });
});

describe('vm: jumps', () => {
  const choose = (jump: OpCode, condition: LoxValue): string[] => {
    const chunk = chunkOf(
      [
        ...[OpCode.Constant, 0, jump, 8],
        ...[OpCode.Constant, 1, OpCode.Print, OpCode.Return],
        ...[OpCode.Constant, 2, OpCode.Print, OpCode.Return],
      ],
      [condition, 'went on', 'jumped'],
    );
    return execute(chunk).lines;
  };

  it.each<[LoxValue, string]>([
    [false, 'jumped'],
    [null, 'jumped'],
    [true, 'went on'],
    [0, 'went on'],
    ['', 'went on'],
  ])('with JumpIfFalse after %j: %s', (condition, printed) => {
    expect(choose(OpCode.JumpIfFalse, condition)).toEqual([printed]);
  });

  it.each<[LoxValue, string]>([
    [false, 'went on'],
    [null, 'went on'],
    [true, 'jumped'],
    [0, 'jumped'],
    ['', 'jumped'],
  ])('with JumpIfTrue after %j: %s', (condition, printed) => {
    expect(choose(OpCode.JumpIfTrue, condition)).toEqual([printed]);
  });

  it.each([
    ['JumpIfFalse', OpCode.False, OpCode.JumpIfFalse, 'false'],
    ['JumpIfTrue', OpCode.True, OpCode.JumpIfTrue, 'true'],
  ])('keeps the condition on the stack after %s', (_, push, jump, printed) => {
    const chunk = chunkOf([push, jump, 3, OpCode.Print, OpCode.Return]);

    expect(execute(chunk).lines).toEqual([printed]);
  });

  it('jumps forward with Jump', () => {
    const chunk = chunkOf([
      ...[OpCode.Jump, 3, OpCode.Pop],
      ...[OpCode.True, OpCode.Print, OpCode.Return],
    ]);

    expect(execute(chunk)).toEqual({ lines: ['true'], error: null });
  });

  it('jumps backward with Jump', () => {
    const chunk = chunkOf([
      ...[OpCode.Jump, 5],
      ...[OpCode.True, OpCode.Print, OpCode.Return],
      ...[OpCode.Jump, 2],
    ]);

    expect(execute(chunk)).toEqual({ lines: ['true'], error: null });
  });

  it.each([
    ['Jump', [OpCode.Jump], 'no jump target at offset 1'],
    [
      'JumpIfFalse',
      [OpCode.Nil, OpCode.JumpIfFalse],
      'no jump target at offset 2',
    ],
    [
      'JumpIfTrue',
      [OpCode.True, OpCode.JumpIfTrue],
      'no jump target at offset 2',
    ],
    ['a condition', [OpCode.JumpIfFalse, 0], 'the stack is empty'],
  ])('fails loudly on %s without its data', (_, bytes, message) => {
    expect(() => execute(chunkOf(bytes))).toThrow(
      new Error(`VM bug: ${message}.`),
    );
  });
});

function functionOf(
  name: string,
  arity: number,
  bytes: number[],
  constants: LoxValue[] = [],
  upvalues: UpvalueDescriptor[] = [],
): CompiledFunction {
  return new CompiledFunction(name, arity, chunkOf(bytes, constants), upvalues);
}

describe('vm: calls', () => {
  it('runs the body of a function and returns its value', () => {
    const five = functionOf(
      'five',
      0,
      [OpCode.Constant, 0, OpCode.Return],
      [5],
    );
    const chunk = chunkOf(
      [...[OpCode.Closure, 0, OpCode.Call, 0], OpCode.Print, OpCode.Return],
      [five],
    );

    expect(execute(chunk).lines).toEqual(['5']);
  });

  it.each([
    ['first', 1, '10'],
    ['second', 2, '20'],
  ])('reads the %s parameter from its slot', (_, slot, printed) => {
    const pick = functionOf('pick', 2, [OpCode.GetLocal, slot, OpCode.Return]);
    const chunk = chunkOf(
      [
        ...[OpCode.Closure, 0, OpCode.Constant, 1, OpCode.Constant, 2],
        ...[OpCode.Call, 2, OpCode.Print, OpCode.Return],
      ],
      [pick, 10, 20],
    );

    expect(execute(chunk).lines).toEqual([printed]);
  });

  it('keeps the function itself in slot zero of its frame', () => {
    const show = functionOf('show', 0, [
      ...[OpCode.GetLocal, 0, OpCode.Print],
      ...[OpCode.Nil, OpCode.Return],
    ]);
    const chunk = chunkOf(
      [...[OpCode.Closure, 0, OpCode.Call, 0], OpCode.Pop, OpCode.Return],
      [show],
    );

    expect(execute(chunk).lines).toEqual(['<fn show>']);
  });

  it('writes to a local of the frame', () => {
    const reset = functionOf(
      'reset',
      1,
      [
        ...[OpCode.Constant, 0, OpCode.SetLocal, 1, OpCode.Pop],
        ...[OpCode.GetLocal, 1, OpCode.Return],
      ],
      [99],
    );
    const chunk = chunkOf(
      [
        ...[OpCode.Closure, 0, OpCode.Constant, 1],
        ...[OpCode.Call, 1, OpCode.Print, OpCode.Return],
      ],
      [reset, 1],
    );

    expect(execute(chunk).lines).toEqual(['99']);
  });

  it('keeps the values below the call after Return', () => {
    const same = functionOf('same', 1, [OpCode.GetLocal, 1, OpCode.Return]);
    const chunk = chunkOf(
      [
        ...[OpCode.Constant, 1, OpCode.Closure, 0, OpCode.Constant, 2],
        ...[OpCode.Call, 1, OpCode.Print, OpCode.Print, OpCode.Return],
      ],
      [same, 'kept', 7],
    );

    expect(execute(chunk).lines).toEqual(['7', 'kept']);
  });

  it('drops the locals of the frame at Return', () => {
    const busy = functionOf(
      'busy',
      0,
      [
        ...[OpCode.Constant, 0, OpCode.Constant, 1, OpCode.Constant, 2],
        OpCode.Return,
      ],
      [1, 2, 3],
    );
    const chunk = chunkOf(
      [
        ...[OpCode.Constant, 1, OpCode.Closure, 0, OpCode.Call, 0],
        ...[OpCode.Print, OpCode.Print, OpCode.Return],
      ],
      [busy, 'kept'],
    );

    expect(execute(chunk).lines).toEqual(['3', 'kept']);
  });

  it('goes on after the call in the caller', () => {
    const say = functionOf(
      'say',
      0,
      [OpCode.Constant, 0, OpCode.Print, OpCode.Nil, OpCode.Return],
      ['inside'],
    );
    const chunk = chunkOf(
      [
        ...[OpCode.Closure, 0, OpCode.Call, 0, OpCode.Pop],
        ...[OpCode.Constant, 1, OpCode.Print, OpCode.Return],
      ],
      [say, 'after'],
    );

    expect(execute(chunk).lines).toEqual(['inside', 'after']);
  });

  it('calls a function from a function', () => {
    const inner = functionOf(
      'inner',
      0,
      [OpCode.Constant, 0, OpCode.Return],
      ['deep'],
    );
    const outer = functionOf(
      'outer',
      0,
      [...[OpCode.Closure, 0, OpCode.Call, 0], OpCode.Return],
      [inner],
    );
    const chunk = chunkOf(
      [...[OpCode.Closure, 0, OpCode.Call, 0], OpCode.Print, OpCode.Return],
      [outer],
    );

    expect(execute(chunk).lines).toEqual(['deep']);
  });

  it('restores the frame of the caller after a nested call', () => {
    const inner = functionOf('inner', 0, [OpCode.Nil, OpCode.Return]);
    const outer = functionOf(
      'outer',
      1,
      [
        ...[OpCode.Closure, 0, OpCode.Call, 0, OpCode.Pop],
        ...[OpCode.GetLocal, 1, OpCode.Return],
      ],
      [inner],
    );
    const chunk = chunkOf(
      [
        ...[OpCode.Closure, 0, OpCode.Constant, 1, OpCode.Call, 1],
        ...[OpCode.Print, OpCode.Return],
      ],
      [outer, 'mine'],
    );

    expect(execute(chunk).lines).toEqual(['mine']);
  });
});

describe('vm: call errors', () => {
  it('rejects a call of a value that is not a function', () => {
    const chunk = chunkOf(
      [...[OpCode.Constant, 0, OpCode.Call, 0], OpCode.Return],
      ['text'],
    );

    expect(execute(chunk).error).toMatchObject({
      message: 'Can only call functions and classes.',
      line: 1,
    });
  });

  it.each([
    [0, 'Expected 1 arguments but got 0.'],
    [2, 'Expected 1 arguments but got 2.'],
  ])('rejects %i arguments for one parameter', (count, message) => {
    const one = functionOf('one', 1, [OpCode.Nil, OpCode.Return]);
    const chunk = chunkOf(
      [
        OpCode.Closure,
        0,
        ...Array<number>(count).fill(OpCode.Nil),
        ...[OpCode.Call, count, OpCode.Return],
      ],
      [one],
    );

    expect(execute(chunk).error).toMatchObject({ message, line: 1 });
  });
});

describe('vm: call depth', () => {
  const chain = (): Chunk => {
    const c = functionOf(
      'c',
      0,
      [...[OpCode.Constant, 0, OpCode.Print, OpCode.Nil, OpCode.Return]],
      ['reached c'],
    );
    const b = functionOf(
      'b',
      0,
      [...[OpCode.Closure, 0, OpCode.Call, 0], OpCode.Nil, OpCode.Return],
      [c],
    );
    const a = functionOf(
      'a',
      0,
      [...[OpCode.Closure, 0, OpCode.Call, 0], OpCode.Nil, OpCode.Return],
      [b],
    );
    return chunkOf(
      [...[OpCode.Closure, 0, OpCode.Call, 0], OpCode.Return],
      [a],
    );
  };

  const executeWithDepth = (chunk: Chunk, depth: number): Execution => {
    const lines: string[] = [];
    const error = new VM((line) => lines.push(line), depth).interpret(chunk);
    return { lines, error };
  };

  it('allows nested calls up to the limit', () => {
    expect(executeWithDepth(chain(), 3)).toEqual({
      lines: ['reached c'],
      error: null,
    });
  });

  it.each([2, 1])('stops the third nested call at the limit %i', (depth) => {
    const result = executeWithDepth(chain(), depth);

    expect(result.lines).toEqual([]);
    expect(result.error).toMatchObject({
      message: 'Stack overflow.',
      line: 1,
    });
  });

  it('stops endless recursion at the default limit', () => {
    const dive = functionOf(
      'dive',
      0,
      [...[OpCode.GetGlobal, 0, OpCode.Call, 0], OpCode.Nil, OpCode.Return],
      ['dive'],
    );
    const chunk = chunkOf(
      [
        ...[OpCode.Closure, 0, OpCode.DefineGlobal, 1],
        ...[OpCode.GetGlobal, 1, OpCode.Call, 0, OpCode.Return],
      ],
      [dive, 'dive'],
    );

    expect(execute(chunk).error).toMatchObject({ message: 'Stack overflow.' });
  });
});

describe('vm: native functions', () => {
  it('has clock as a global', () => {
    const chunk = chunkOf(
      [
        ...[OpCode.GetGlobal, 0, OpCode.Call, 0],
        ...[OpCode.Print, OpCode.Return],
      ],
      ['clock'],
    );

    expect(Number(execute(chunk).lines[0])).toBeGreaterThan(0);
  });

  it('prints clock as a native function', () => {
    const chunk = chunkOf(
      [OpCode.GetGlobal, 0, OpCode.Print, OpCode.Return],
      ['clock'],
    );

    expect(execute(chunk).lines).toEqual(['<native fn>']);
  });

  it('rejects arguments that clock does not take', () => {
    const chunk = chunkOf(
      [
        ...[OpCode.GetGlobal, 0, OpCode.Constant, 1],
        ...[OpCode.Call, 1, OpCode.Return],
      ],
      ['clock', 1],
    );

    expect(execute(chunk).error).toMatchObject({
      message: 'Expected 0 arguments but got 1.',
      line: 1,
    });
  });

  it('removes the native function from the stack after the call', () => {
    const chunk = chunkOf(
      [
        ...[OpCode.Constant, 1, OpCode.GetGlobal, 0, OpCode.Call, 0],
        ...[OpCode.Pop, OpCode.Print, OpCode.Return],
      ],
      ['clock', 'kept'],
    );

    expect(execute(chunk).lines).toEqual(['kept']);
  });
});

describe('vm: closures', () => {
  const ownSlot1: UpvalueDescriptor[] = [{ index: 1, isLocal: true }];

  it('pushes a closure that prints as its function', () => {
    const noted = functionOf('noted', 0, [OpCode.Nil, OpCode.Return]);
    const chunk = chunkOf(
      [OpCode.Closure, 0, OpCode.Print, OpCode.Return],
      [noted],
    );

    expect(execute(chunk).lines).toEqual(['<fn noted>']);
  });

  it('makes a new closure each time the instruction runs', () => {
    const noted = functionOf('noted', 0, [OpCode.Nil, OpCode.Return]);
    const chunk = chunkOf(
      [
        ...[OpCode.Closure, 0, OpCode.Closure, 0, OpCode.Equal],
        ...[OpCode.Print, OpCode.Return],
      ],
      [noted],
    );

    expect(execute(chunk).lines).toEqual(['false']);
  });

  it('reads a local of the enclosing frame through an upvalue', () => {
    const inner = functionOf(
      'inner',
      0,
      [OpCode.GetUpvalue, 0, OpCode.Return],
      [],
      ownSlot1,
    );
    const outer = functionOf(
      'outer',
      0,
      [
        ...[OpCode.Constant, 0, OpCode.Closure, 1],
        ...[OpCode.Call, 0, OpCode.Return],
      ],
      ['seen', inner],
    );
    const chunk = chunkOf(
      [...[OpCode.Closure, 0, OpCode.Call, 0], OpCode.Print, OpCode.Return],
      [outer],
    );

    expect(execute(chunk).lines).toEqual(['seen']);
  });

  it('writes a local of the enclosing frame through an upvalue', () => {
    const inner = functionOf(
      'inner',
      0,
      [...[OpCode.Constant, 0, OpCode.SetUpvalue, 0], OpCode.Return],
      ['new'],
      ownSlot1,
    );
    const outer = functionOf(
      'outer',
      0,
      [
        ...[OpCode.Constant, 0, OpCode.Closure, 1],
        ...[OpCode.Call, 0, OpCode.Pop],
        ...[OpCode.GetLocal, 1, OpCode.Return],
      ],
      ['old', inner],
    );
    const chunk = chunkOf(
      [...[OpCode.Closure, 0, OpCode.Call, 0], OpCode.Print, OpCode.Return],
      [outer],
    );

    expect(execute(chunk).lines).toEqual(['new']);
  });

  it('keeps a captured variable after the frame returned', () => {
    const inner = functionOf(
      'inner',
      0,
      [OpCode.GetUpvalue, 0, OpCode.Return],
      [],
      ownSlot1,
    );
    const maker = functionOf(
      'maker',
      0,
      [...[OpCode.Constant, 0, OpCode.Closure, 1], OpCode.Return],
      ['kept', inner],
    );
    const chunk = chunkOf(
      [
        ...[OpCode.Closure, 0, OpCode.Call, 0],
        ...[OpCode.Call, 0, OpCode.Print, OpCode.Return],
      ],
      [maker],
    );

    expect(execute(chunk).lines).toEqual(['kept']);
  });

  it('shares one variable between two closures after the frame returned', () => {
    const setter = functionOf(
      'setter',
      0,
      [...[OpCode.Constant, 0, OpCode.SetUpvalue, 0], OpCode.Return],
      [5],
      ownSlot1,
    );
    const getter = functionOf(
      'getter',
      0,
      [OpCode.GetUpvalue, 0, OpCode.Return],
      [],
      ownSlot1,
    );
    const maker = functionOf(
      'maker',
      0,
      [
        ...[OpCode.Constant, 0, OpCode.Closure, 1, OpCode.DefineGlobal, 3],
        ...[OpCode.Closure, 2, OpCode.DefineGlobal, 4],
        ...[OpCode.Nil, OpCode.Return],
      ],
      [1, setter, getter, 'set', 'get'],
    );
    const chunk = chunkOf(
      [
        ...[OpCode.Closure, 0, OpCode.Call, 0, OpCode.Pop],
        ...[OpCode.GetGlobal, 1, OpCode.Call, 0, OpCode.Pop],
        ...[OpCode.GetGlobal, 2, OpCode.Call, 0, OpCode.Print],
        OpCode.Return,
      ],
      [maker, 'set', 'get'],
    );

    expect(execute(chunk).lines).toEqual(['5']);
  });

  it('gives each call of the maker its own variable', () => {
    const inner = functionOf(
      'inner',
      0,
      [OpCode.GetUpvalue, 0, OpCode.Return],
      [],
      ownSlot1,
    );
    const maker = functionOf(
      'maker',
      1,
      [OpCode.Closure, 0, OpCode.Return],
      [inner],
      [],
    );
    const chunk = chunkOf(
      [
        ...[OpCode.Closure, 0, OpCode.Constant, 1, OpCode.Call, 1],
        ...[OpCode.Closure, 0, OpCode.Constant, 2, OpCode.Call, 1],
        ...[OpCode.Call, 0, OpCode.Print, OpCode.Call, 0, OpCode.Print],
        OpCode.Return,
      ],
      [maker, 1, 2],
    );

    expect(execute(chunk).lines).toEqual(['2', '1']);
  });

  it('keeps the upvalues of the caller after a nested call returns', () => {
    const quiet = functionOf('quiet', 0, [OpCode.Nil, OpCode.Return]);
    const caller = functionOf(
      'caller',
      0,
      [
        ...[OpCode.Closure, 0, OpCode.Call, 0, OpCode.Pop],
        ...[OpCode.GetUpvalue, 0, OpCode.Return],
      ],
      [quiet],
      ownSlot1,
    );
    const outer = functionOf(
      'outer',
      0,
      [
        ...[OpCode.Constant, 0, OpCode.Closure, 1],
        ...[OpCode.Call, 0, OpCode.Return],
      ],
      ['mine', caller],
    );
    const chunk = chunkOf(
      [...[OpCode.Closure, 0, OpCode.Call, 0], OpCode.Print, OpCode.Return],
      [outer],
    );

    expect(execute(chunk).lines).toEqual(['mine']);
  });

  it('reaches a variable two frames out through the upvalue of a closure', () => {
    const innermost = functionOf(
      'innermost',
      0,
      [OpCode.GetUpvalue, 0, OpCode.Return],
      [],
      [{ index: 0, isLocal: false }],
    );
    const middle = functionOf(
      'middle',
      0,
      [OpCode.Closure, 0, OpCode.Return],
      [innermost],
      ownSlot1,
    );
    const outer = functionOf(
      'outer',
      0,
      [
        ...[OpCode.Constant, 0, OpCode.Closure, 1],
        ...[OpCode.Call, 0, OpCode.Call, 0, OpCode.Return],
      ],
      ['deep', middle],
    );
    const chunk = chunkOf(
      [...[OpCode.Closure, 0, OpCode.Call, 0], OpCode.Print, OpCode.Return],
      [outer],
    );

    expect(execute(chunk).lines).toEqual(['deep']);
  });
});

describe('vm: closing upvalues', () => {
  const reader = (): CompiledFunction =>
    functionOf(
      'reader',
      0,
      [OpCode.GetUpvalue, 0, OpCode.Return],
      [],
      [{ index: 0, isLocal: true }],
    );

  it('closes a local and pops it', () => {
    const chunk = chunkOf(
      [
        ...[OpCode.Constant, 0, OpCode.Closure, 1, OpCode.DefineGlobal, 2],
        ...[OpCode.CloseUpvalue, OpCode.GetGlobal, 2, OpCode.Call, 0],
        ...[OpCode.Print, OpCode.Return],
      ],
      ['x', reader(), 'read'],
    );

    expect(execute(chunk).lines).toEqual(['x']);
  });

  it('closes only the upvalues at or above the closed slot', () => {
    const lower = reader();
    const upper = functionOf(
      'upper',
      0,
      [OpCode.GetUpvalue, 0, OpCode.Return],
      [],
      [{ index: 1, isLocal: true }],
    );
    const chunk = chunkOf(
      [
        ...[OpCode.Constant, 0, OpCode.Constant, 1],
        ...[OpCode.Closure, 2, OpCode.DefineGlobal, 4],
        ...[OpCode.Closure, 3, OpCode.DefineGlobal, 5],
        ...[OpCode.CloseUpvalue, OpCode.Constant, 6],
        ...[OpCode.SetLocal, 0, OpCode.Pop],
        ...[OpCode.GetGlobal, 4, OpCode.Call, 0, OpCode.Print],
        ...[OpCode.GetGlobal, 5, OpCode.Call, 0, OpCode.Print],
        OpCode.Return,
      ],
      ['a', 'b', lower, upper, 'lower', 'upper', 'a2'],
    );

    expect(execute(chunk).lines).toEqual(['a2', 'b']);
  });

  it('closes the right upvalues when the lower slot was captured last', () => {
    const lower = reader();
    const upper = functionOf(
      'upper',
      0,
      [OpCode.GetUpvalue, 0, OpCode.Return],
      [],
      [{ index: 1, isLocal: true }],
    );
    const chunk = chunkOf(
      [
        ...[OpCode.Constant, 0, OpCode.Constant, 1],
        ...[OpCode.Closure, 3, OpCode.DefineGlobal, 5],
        ...[OpCode.Closure, 2, OpCode.DefineGlobal, 4],
        ...[OpCode.CloseUpvalue, OpCode.Constant, 6],
        ...[OpCode.SetLocal, 0, OpCode.Pop],
        ...[OpCode.GetGlobal, 4, OpCode.Call, 0, OpCode.Print],
        ...[OpCode.GetGlobal, 5, OpCode.Call, 0, OpCode.Print],
        OpCode.Return,
      ],
      ['a', 'b', lower, upper, 'lower', 'upper', 'a2'],
    );

    expect(execute(chunk).lines).toEqual(['a2', 'b']);
  });

  it('shares the upvalue of one slot between closures', () => {
    const setter = functionOf(
      'setter',
      0,
      [...[OpCode.Constant, 0, OpCode.SetUpvalue, 0], OpCode.Return],
      ['y'],
      [{ index: 0, isLocal: true }],
    );
    const chunk = chunkOf(
      [
        ...[OpCode.Constant, 0, OpCode.Closure, 1, OpCode.DefineGlobal, 3],
        ...[OpCode.Closure, 2, OpCode.DefineGlobal, 4, OpCode.CloseUpvalue],
        ...[OpCode.GetGlobal, 3, OpCode.Call, 0, OpCode.Pop],
        ...[OpCode.GetGlobal, 4, OpCode.Call, 0, OpCode.Print],
        OpCode.Return,
      ],
      ['x', setter, reader(), 'set', 'read'],
    );

    expect(execute(chunk).lines).toEqual(['y']);
  });
});

describe('vm: broken closure instructions', () => {
  it.each([
    ['Closure without an operand', [OpCode.Closure], 'no constant at offset 1'],
    [
      'GetUpvalue without an index',
      [OpCode.GetUpvalue],
      'no upvalue index at offset 1',
    ],
    [
      'SetUpvalue without an index',
      [OpCode.Nil, OpCode.SetUpvalue],
      'no upvalue index at offset 2',
    ],
    ['GetUpvalue outside a closure', [OpCode.GetUpvalue, 0], 'no upvalue 0'],
    [
      'SetUpvalue outside a closure',
      [OpCode.Nil, OpCode.SetUpvalue, 0],
      'no upvalue 0',
    ],
    [
      'CloseUpvalue on an empty stack',
      [OpCode.CloseUpvalue],
      'the stack is empty',
    ],
  ])('fails loudly on %s', (_, bytes, message) => {
    expect(() => execute(chunkOf(bytes))).toThrow(`VM bug: ${message}.`);
  });

  it('fails loudly on Closure with a constant that is not a function', () => {
    const chunk = chunkOf([OpCode.Closure, 0], ['text']);

    expect(() => execute(chunk)).toThrow('VM bug: no function at offset 1.');
  });

  it('fails loudly when a closure copies an upvalue that does not exist', () => {
    const needy = functionOf(
      'needy',
      0,
      [OpCode.Nil, OpCode.Return],
      [],
      [{ index: 0, isLocal: false }],
    );
    const chunk = chunkOf([OpCode.Closure, 0], [needy]);

    expect(() => execute(chunk)).toThrow('VM bug: no upvalue 0.');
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
    ['Call without a count', [OpCode.Call], 'no argument count at offset 1'],
    ['Call without a callee', [OpCode.Call, 1], 'the stack is empty'],
  ])('fails loudly on %s', (_, bytes, message) => {
    expect(() => execute(chunkOf(bytes))).toThrow(`VM bug: ${message}.`);
  });

  it('counts the slots of a frame from its own base', () => {
    const peek = functionOf('peek', 0, [OpCode.GetLocal, 1, OpCode.Return]);
    const chunk = chunkOf(
      [...[OpCode.Nil, OpCode.Closure, 0], ...[OpCode.Call, 0, OpCode.Return]],
      [peek],
    );

    expect(() => execute(chunk)).toThrow('VM bug: no local at offset 1.');
  });
});

describe('vm: classes', () => {
  it('pushes a class with the name from the constants', () => {
    const chunk = chunkOf(
      [OpCode.Class, 0, OpCode.Print, OpCode.Return],
      ['Lantern'],
    );

    expect(execute(chunk).lines).toEqual(['Lantern']);
  });

  it('replaces a called class with its instance', () => {
    const chunk = chunkOf(
      [...[OpCode.Class, 0, OpCode.Call, 0], ...[OpCode.Print, OpCode.Return]],
      ['Lantern'],
    );

    expect(execute(chunk).lines).toEqual(['Lantern instance']);
  });

  it('keeps the values under a called class', () => {
    const chunk = chunkOf(
      [
        ...[OpCode.True, OpCode.Class, 0, OpCode.Call, 0],
        ...[OpCode.Pop, OpCode.Print, OpCode.Return],
      ],
      ['Lantern'],
    );

    expect(execute(chunk).lines).toEqual(['true']);
  });
});

describe('vm: properties', () => {
  const instanceChunk = (bytes: number[], constants: LoxValue[]): Chunk =>
    chunkOf(bytes, [new VmInstance(new VmClass('Lantern')), ...constants]);

  it('reads a field of an instance', () => {
    const chunk = instanceChunk(
      [
        ...[OpCode.Constant, 0, OpCode.Constant, 2, OpCode.SetProperty, 1],
        ...[OpCode.Pop, OpCode.Constant, 0, OpCode.GetProperty, 1],
        ...[OpCode.Print, OpCode.Return],
      ],
      ['wick', 'cotton'],
    );

    expect(execute(chunk).lines).toEqual(['cotton']);
  });

  it('leaves only the value after SetProperty', () => {
    const chunk = instanceChunk(
      [
        ...[OpCode.True, OpCode.Constant, 0, OpCode.Constant, 2],
        ...[OpCode.SetProperty, 1, OpCode.Print, OpCode.Print, OpCode.Return],
      ],
      ['wick', 'cotton'],
    );

    expect(execute(chunk).lines).toEqual(['cotton', 'true']);
  });

  it('keeps the instance on the stack after CheckInstance', () => {
    const chunk = instanceChunk(
      [OpCode.Constant, 0, OpCode.CheckInstance, OpCode.Print, OpCode.Return],
      [],
    );

    expect(execute(chunk)).toEqual({
      lines: ['Lantern instance'],
      error: null,
    });
  });

  it.each([
    [
      'GetProperty on a value that is not an instance',
      [OpCode.Nil, OpCode.GetProperty, 0],
      'Only instances have properties.',
    ],
    [
      'CheckInstance on a value that is not an instance',
      [OpCode.Nil, OpCode.CheckInstance],
      'Only instances have fields.',
    ],
  ])('reports %s', (_, bytes, message) => {
    const { error } = execute(chunkOf([...bytes, OpCode.Return], ['wick']));

    expect(error?.message).toBe(message);
  });

  it('reports a missing field', () => {
    const chunk = instanceChunk(
      [OpCode.Constant, 0, OpCode.GetProperty, 1, OpCode.Return],
      ['wick'],
    );

    expect(execute(chunk).error?.message).toBe("Undefined property 'wick'.");
  });

  it('treats SetProperty without an instance as its own bug', () => {
    const chunk = chunkOf(
      [OpCode.Nil, OpCode.True, OpCode.SetProperty, 0, OpCode.Return],
      ['wick'],
    );

    expect(() => execute(chunk)).toThrow(
      new Error('VM bug: no instance to set a field on.'),
    );
  });
});

describe('vm: methods', () => {
  const returning = (bytes: number[], constants: LoxValue[] = []) =>
    new CompiledFunction('glow', 0, chunkOf(bytes, constants));
  const self = returning([OpCode.GetLocal, 0, OpCode.Return]);
  const lit = returning([OpCode.Constant, 0, OpCode.Return], ['lit']);
  const withMethod = (
    bytes: number[],
    method: CompiledFunction,
    name = 'glow',
  ): Chunk =>
    chunkOf(
      [
        ...[OpCode.Class, 0, OpCode.Closure, 1, OpCode.Method, 2],
        ...bytes,
        OpCode.Return,
      ],
      ['Lantern', method, name],
    );

  it('leaves the class on the stack after Method', () => {
    expect(execute(withMethod([OpCode.Print], lit))).toEqual({
      lines: ['Lantern'],
      error: null,
    });
  });

  it('calls a method read from an instance', () => {
    const bytes = [
      ...[OpCode.Call, 0, OpCode.GetProperty, 2],
      ...[OpCode.Call, 0, OpCode.Print],
    ];

    expect(execute(withMethod(bytes, lit)).lines).toEqual(['lit']);
  });

  it('puts the instance into the first slot of a method', () => {
    const bytes = [
      ...[OpCode.Call, 0, OpCode.GetProperty, 2],
      ...[OpCode.Call, 0, OpCode.Print],
    ];

    expect(execute(withMethod(bytes, self)).lines).toEqual([
      'Lantern instance',
    ]);
  });

  it('runs init when the class is called', () => {
    const init = returning(
      [OpCode.Constant, 0, OpCode.Print, OpCode.GetLocal, 0, OpCode.Return],
      ['started'],
    );

    expect(
      execute(withMethod([OpCode.Call, 0, OpCode.Print], init, 'init')).lines,
    ).toEqual(['started', 'Lantern instance']);
  });

  it.each([
    [
      'a value that is not a closure',
      [OpCode.Class, 0, OpCode.Nil, OpCode.Method, 1],
    ],
    [
      'a target that is not a class',
      [OpCode.Nil, OpCode.Closure, 2, OpCode.Method, 1],
    ],
  ])('treats Method with %s as its own bug', (_, bytes) => {
    const chunk = chunkOf([...bytes, OpCode.Return], ['Lantern', 'glow', lit]);

    expect(() => execute(chunk)).toThrow(
      new Error("VM bug: no class and method for 'glow'."),
    );
  });
});

describe('vm: inheritance', () => {
  const glow = new CompiledFunction(
    'glow',
    0,
    chunkOf([OpCode.GetLocal, 0, OpCode.Return]),
  );
  const parentClass = (): VmClass => {
    const lantern = new VmClass('Lantern');
    lantern.methods.set('glow', new Closure(glow, []));
    return lantern;
  };

  it('leaves the superclass and drops the class after Inherit', () => {
    const chunk = chunkOf(
      [
        ...[OpCode.Constant, 0, OpCode.Constant, 1],
        ...[OpCode.Inherit, OpCode.Print, OpCode.Return],
      ],
      [parentClass(), new VmClass('Torch')],
    );

    expect(execute(chunk)).toEqual({ lines: ['Lantern'], error: null });
  });

  it('gives the class the methods of the superclass', () => {
    const torch = new VmClass('Torch');
    const chunk = chunkOf(
      [
        ...[OpCode.Constant, 0, OpCode.Constant, 1],
        ...[OpCode.Inherit, OpCode.Return],
      ],
      [parentClass(), torch],
    );

    execute(chunk);

    expect(torch.methods.has('glow')).toBe(true);
  });

  it('reports a superclass that is not a class', () => {
    const chunk = chunkOf(
      [OpCode.Nil, OpCode.Constant, 0, OpCode.Inherit, OpCode.Return],
      [new VmClass('Torch')],
    );

    expect(execute(chunk).error?.message).toBe('Superclass must be a class.');
  });

  it('treats Inherit without a class as its own bug', () => {
    const chunk = chunkOf(
      [OpCode.Constant, 0, OpCode.Nil, OpCode.Inherit, OpCode.Return],
      [parentClass()],
    );

    expect(() => execute(chunk)).toThrow(
      new Error('VM bug: no class to inherit into.'),
    );
  });

  const lookup = (bytes: number[], name = 'glow'): Chunk => {
    const torch = new VmInstance(new VmClass('Torch'));
    torch.fields.set('wick', 'cotton');
    return chunkOf(
      [
        ...[OpCode.True, OpCode.Constant, 0, OpCode.Constant, 1],
        ...[OpCode.GetSuper, 2],
        ...bytes,
        OpCode.Return,
      ],
      [torch, parentClass(), name],
    );
  };

  it('binds a method of the superclass to the instance', () => {
    expect(execute(lookup([OpCode.Call, 0, OpCode.Print])).lines).toEqual([
      'Torch instance',
    ]);
  });

  it('replaces the instance and the superclass with the method', () => {
    expect(execute(lookup([OpCode.Print, OpCode.Print])).lines).toEqual([
      '<fn glow>',
      'true',
    ]);
  });

  it.each(['smoke', 'wick'])('finds no superclass method named %s', (name) => {
    expect(execute(lookup([], name)).error?.message).toBe(
      `Undefined property '${name}'.`,
    );
  });

  it.each([
    ['a value that is not a class', [OpCode.Constant, 0, OpCode.Nil]],
    ['a value that is not an instance', [OpCode.Nil, OpCode.Constant, 1]],
  ])('treats GetSuper with %s as its own bug', (_, bytes) => {
    const chunk = chunkOf(
      [...bytes, OpCode.GetSuper, 2, OpCode.Return],
      [new VmInstance(new VmClass('Torch')), parentClass(), 'glow'],
    );

    expect(() => execute(chunk)).toThrow(
      new Error("VM bug: no superclass and instance for 'glow'."),
    );
  });
});
