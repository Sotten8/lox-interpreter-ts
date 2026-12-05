import type { FunctionValue, LoxValue } from '../runtime/values';

export const MAX_CONSTANTS = 256;
export const MAX_LOCALS = 256;
export const MAX_UPVALUES = 256;
export const MAX_JUMP = 0xffff;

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
  Closure,
  GetUpvalue,
  SetUpvalue,
  CloseUpvalue,
  Class,
  GetProperty,
  CheckInstance,
  SetProperty,
  Method,
  Inherit,
  GetSuper,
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

export interface UpvalueDescriptor {
  readonly index: number;
  readonly isLocal: boolean;
}

export class CompiledFunction implements FunctionValue {
  readonly kind = 'function';
  readonly name: string;
  readonly arity: number;
  readonly chunk: Chunk;
  readonly upvalues: readonly UpvalueDescriptor[];

  constructor(
    name: string,
    arity: number,
    chunk: Chunk,
    upvalues: readonly UpvalueDescriptor[] = [],
  ) {
    this.name = name;
    this.arity = arity;
    this.chunk = chunk;
    this.upvalues = upvalues;
  }
}
