import { CompiledFunction, OpCode, type Chunk } from '../bytecode/chunk';
import {
  RuntimeError,
  notCallable,
  stackOverflow,
  undefinedVariable,
  wrongArity,
} from '../common/errors';
import { DEFAULT_MAX_CALL_DEPTH } from '../runtime/limits';
import { NATIVE_FUNCTIONS, type NativeDefinition } from '../runtime/natives';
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
import {
  isEqual,
  isTruthy,
  stringify,
  type LoxValue,
  type NativeValue,
} from '../runtime/values';

interface Frame {
  readonly chunk: Chunk;
  readonly ip: number;
  readonly base: number;
}

class NativeObject implements NativeValue {
  readonly kind = 'native';
  readonly arity: number;
  readonly implementation: NativeDefinition['implementation'];

  constructor(definition: NativeDefinition) {
    this.arity = definition.arity;
    this.implementation = definition.implementation;
  }
}

export class VM {
  private readonly output: Output;
  private readonly maxCallDepth: number;
  private readonly stack: LoxValue[] = [];
  private readonly frames: Frame[] = [];
  private readonly globals = new Map<string, LoxValue>();

  constructor(output: Output, maxCallDepth: number = DEFAULT_MAX_CALL_DEPTH) {
    this.output = output;
    this.maxCallDepth = maxCallDepth;
    for (const native of NATIVE_FUNCTIONS) {
      this.globals.set(native.name, new NativeObject(native));
    }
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

  private run(script: Chunk): void {
    let chunk = script;
    let ip = 0;
    let base = 0;
    while (true) {
      const offset = ip++;
      const instruction = chunk.code[offset];
      switch (instruction) {
        case OpCode.Constant:
          this.stack.push(this.readConstant(chunk, ip++));
          break;
        case OpCode.Return: {
          const caller = this.frames.pop();
          if (caller === undefined) {
            return;
          }
          const result = this.pop();
          this.stack.length = base;
          this.stack.push(result);
          chunk = caller.chunk;
          ip = caller.ip;
          base = caller.base;
          break;
        }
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
        case OpCode.DefineGlobal:
          this.globals.set(this.readName(chunk, ip++), this.pop());
          break;
        case OpCode.GetGlobal:
          this.stack.push(
            this.getGlobal(this.readName(chunk, ip++), chunk.lineAt(offset)),
          );
          break;
        case OpCode.SetGlobal:
          this.setGlobal(this.readName(chunk, ip++), chunk.lineAt(offset));
          break;
        case OpCode.GetLocal:
          this.stack.push(this.valueAt(this.readSlot(chunk, ip++, base)));
          break;
        case OpCode.SetLocal:
          this.stack[this.readSlot(chunk, ip++, base)] = this.peek();
          break;
        case OpCode.Jump:
          ip = this.readTarget(chunk, ip);
          break;
        case OpCode.JumpIfFalse:
          ip = isTruthy(this.peek()) ? ip + 1 : this.readTarget(chunk, ip);
          break;
        case OpCode.JumpIfTrue:
          ip = isTruthy(this.peek()) ? this.readTarget(chunk, ip) : ip + 1;
          break;
        case OpCode.Call: {
          const argCount = this.readArgCount(chunk, ip++);
          const callee = this.prepareCall(argCount, chunk.lineAt(offset));
          if (callee !== null) {
            this.frames.push({ chunk, ip, base });
            chunk = callee.chunk;
            ip = 0;
            base = this.stack.length - argCount - 1;
          }
          break;
        }
        default:
          throw new Error(
            `VM bug: unknown instruction ${instruction} at offset ${offset}.`,
          );
      }
    }
  }

  private prepareCall(argCount: number, line: number): CompiledFunction | null {
    const callee = this.valueAt(this.stack.length - 1 - argCount);
    if (!(
      callee instanceof CompiledFunction || callee instanceof NativeObject
    )) {
      throw notCallable(line);
    }
    if (argCount !== callee.arity) {
      throw wrongArity(line, callee.arity, argCount);
    }
    if (callee instanceof NativeObject) {
      const args = this.stack.slice(this.stack.length - argCount);
      this.stack.length -= argCount + 1;
      this.stack.push(callee.implementation(args));
      return null;
    }
    if (this.frames.length >= this.maxCallDepth) {
      throw stackOverflow(line);
    }
    return callee;
  }

  private binary(operation: BinaryOperation, line: number): void {
    const right = this.pop();
    const left = this.pop();
    this.stack.push(operation(left, right, line));
  }

  private getGlobal(name: string, line: number): LoxValue {
    const value = this.globals.get(name);
    if (value === undefined) {
      throw undefinedVariable(line, name);
    }
    return value;
  }

  private setGlobal(name: string, line: number): void {
    if (!this.globals.has(name)) {
      throw undefinedVariable(line, name);
    }
    this.globals.set(name, this.peek());
  }

  private readName(chunk: Chunk, offset: number): string {
    const name = this.readConstant(chunk, offset);
    if (typeof name !== 'string') {
      throw new Error(`VM bug: no name at offset ${offset}.`);
    }
    return name;
  }

  private readSlot(chunk: Chunk, offset: number, base: number): number {
    const slot = chunk.code[offset];
    if (slot === undefined || base + slot >= this.stack.length) {
      throw new Error(`VM bug: no local at offset ${offset}.`);
    }
    return base + slot;
  }

  private readArgCount(chunk: Chunk, offset: number): number {
    const count = chunk.code[offset];
    if (count === undefined) {
      throw new Error(`VM bug: no argument count at offset ${offset}.`);
    }
    return count;
  }

  private readTarget(chunk: Chunk, offset: number): number {
    const target = chunk.code[offset];
    if (target === undefined) {
      throw new Error(`VM bug: no jump target at offset ${offset}.`);
    }
    return target;
  }

  private peek(): LoxValue {
    return this.valueAt(this.stack.length - 1);
  }

  private valueAt(index: number): LoxValue {
    const value = this.stack[index];
    if (value === undefined) {
      throw new Error('VM bug: the stack is empty.');
    }
    return value;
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
