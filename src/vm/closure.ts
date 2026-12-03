import type { CompiledFunction } from '../bytecode/chunk';
import type { FunctionValue, LoxValue } from '../runtime/values';

export class Upvalue {
  readonly slot: number;
  private stack: LoxValue[] | null;
  private closed: LoxValue = null;

  constructor(stack: LoxValue[], slot: number) {
    this.stack = stack;
    this.slot = slot;
  }

  get value(): LoxValue {
    if (this.stack === null) {
      return this.closed;
    }
    const value = this.stack[this.slot];
    if (value === undefined) {
      throw new Error(`VM bug: no stack slot ${this.slot} for an upvalue.`);
    }
    return value;
  }

  set value(value: LoxValue) {
    if (this.stack === null) {
      this.closed = value;
    } else {
      this.stack[this.slot] = value;
    }
  }

  close(): void {
    this.closed = this.value;
    this.stack = null;
  }
}

export class Closure implements FunctionValue {
  readonly kind = 'function';
  readonly name: string;
  readonly arity: number;
  readonly compiled: CompiledFunction;
  readonly upvalues: readonly Upvalue[];

  constructor(compiled: CompiledFunction, upvalues: readonly Upvalue[]) {
    this.name = compiled.name;
    this.arity = compiled.arity;
    this.compiled = compiled;
    this.upvalues = upvalues;
  }
}
