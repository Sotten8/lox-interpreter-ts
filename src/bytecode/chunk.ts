import type { FunctionValue, LoxValue } from '../runtime/values';

export enum OpCode {
  Constant,
  Return,
  Nil,
  True,
  False,
  Pop,
  Equal,
  Greater,
  GreaterEqual,
  Less,
  LessEqual,
  Add,
  Subtract,
  Multiply,
  Divide,
  Not,
  Negate,
  Print,
  DefineGlobal,
  GetGlobal,
  SetGlobal,
  GetLocal,
  SetLocal,
  Jump,
  JumpIfFalse,
  JumpIfTrue,
  Call,
}

export class Chunk {
  readonly code: number[] = [];
  readonly constants: LoxValue[] = [];
  private readonly lines: number[] = [];

  write(byte: number, line: number): void {
    this.code.push(byte);
    this.lines.push(line);
  }

  addConstant(value: LoxValue): number {
    return this.constants.push(value) - 1;
  }

  lineAt(offset: number): number {
    const line = this.lines[offset];
    if (line === undefined) {
      throw new Error(`No byte at offset ${offset}.`);
    }
    return line;
  }
}

export class CompiledFunction implements FunctionValue {
  readonly kind = 'function';
  readonly name: string;
  readonly arity: number;
  readonly chunk: Chunk;

  constructor(name: string, arity: number, chunk: Chunk) {
    this.name = name;
    this.arity = arity;
    this.chunk = chunk;
  }
}
