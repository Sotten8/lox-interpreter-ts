import { OpCode, type Chunk } from '../bytecode/chunk';
import { RuntimeError } from '../common/errors';
import {
  add,
  divide,
  greater,
  greaterEqual,
  less,
  lessEqual,
  multiply,
  negate,
  subtract,
  type BinaryOperation,
} from '../runtime/operators';
import type { Output } from '../runtime/output';
import { isEqual, isTruthy, stringify, type LoxValue } from '../runtime/values';

export class VM {
  private readonly output: Output;
  private readonly stack: LoxValue[] = [];

  constructor(output: Output) {
    this.output = output;
  }

  interpret(chunk: Chunk): RuntimeError | null {
    try {
      this.run(chunk);
      return null;
    } catch (error) {
      if (error instanceof RuntimeError) {
        return error;
      }
      throw error;
    }
  }

  private run(chunk: Chunk): void {
    let ip = 0;
    while (true) {
      const offset = ip++;
      const instruction = chunk.code[offset];
      switch (instruction) {
        case OpCode.Constant:
          this.stack.push(this.readConstant(chunk, ip++));
          break;
        case OpCode.Return:
          return;
        case OpCode.Nil:
          this.stack.push(null);
          break;
        case OpCode.True:
          this.stack.push(true);
          break;
        case OpCode.False:
          this.stack.push(false);
          break;
        case OpCode.Pop:
          this.pop();
          break;
        case OpCode.Equal:
          this.stack.push(isEqual(this.pop(), this.pop()));
          break;
        case OpCode.Greater:
          this.binary(greater, chunk.lineAt(offset));
          break;
        case OpCode.GreaterEqual:
          this.binary(greaterEqual, chunk.lineAt(offset));
          break;
        case OpCode.Less:
          this.binary(less, chunk.lineAt(offset));
          break;
        case OpCode.LessEqual:
          this.binary(lessEqual, chunk.lineAt(offset));
          break;
        case OpCode.Add:
          this.binary(add, chunk.lineAt(offset));
          break;
        case OpCode.Subtract:
          this.binary(subtract, chunk.lineAt(offset));
          break;
        case OpCode.Multiply:
          this.binary(multiply, chunk.lineAt(offset));
          break;
        case OpCode.Divide:
          this.binary(divide, chunk.lineAt(offset));
          break;
        case OpCode.Not:
          this.stack.push(!isTruthy(this.pop()));
          break;
        case OpCode.Negate:
          this.stack.push(negate(this.pop(), chunk.lineAt(offset)));
          break;
        case OpCode.Print:
          this.output(stringify(this.pop()));
          break;
        default:
          throw new Error(
            `VM bug: unknown instruction ${instruction} at offset ${offset}.`,
          );
      }
    }
  }

  private binary(operation: BinaryOperation, line: number): void {
    const right = this.pop();
    const left = this.pop();
    this.stack.push(operation(left, right, line));
  }

  private readConstant(chunk: Chunk, offset: number): LoxValue {
    const value = chunk.constants[chunk.code[offset] ?? NaN];
    if (value === undefined) {
      throw new Error(`VM bug: no constant at offset ${offset}.`);
    }
    return value;
  }

  private pop(): LoxValue {
    const value = this.stack.pop();
    if (value === undefined) {
      throw new Error('VM bug: the stack is empty.');
    }
    return value;
  }
}
