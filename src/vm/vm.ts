import { CompiledFunction, OpCode, type Chunk } from '../bytecode/chunk';
import { Closure, Upvalue } from './closure';
import { BoundMethod, VmClass, VmInstance } from './vm-class';
import {
  RuntimeError,
  notCallable,
  onlyInstancesHaveFields,
  onlyInstancesHaveProperties,
  stackOverflow,
  superclassMustBeClass,
  undefinedProperty,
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

export const MAX_STACK_SIZE = 1_000_000;

interface Frame {
  readonly chunk: Chunk;
  readonly ip: number;
  readonly base: number;
  readonly upvalues: readonly Upvalue[];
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
  private readonly openUpvalues: Upvalue[] = [];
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
      this.closeUpvalues(0);
      this.stack.length = 0;
      this.frames.length = 0;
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
    let upvalues: readonly Upvalue[] = [];
    while (true) {
      const offset = ip++;
      const instruction = chunk.code[offset];
      switch (instruction) {
        case 0 satisfies OpCode.Constant:
          this.stack.push(this.readConstant(chunk, ip++));
          break;
        case 1 satisfies OpCode.Return: {
          const caller = this.frames.pop();
          if (caller === undefined) {
            return;
          }
          const result = this.pop();
          this.closeUpvalues(base);
          while (this.stack.length > base) {
            this.stack.pop();
          }
          this.stack.push(result);
          chunk = caller.chunk;
          ip = caller.ip;
          base = caller.base;
          upvalues = caller.upvalues;
          break;
        }
        case 2 satisfies OpCode.Nil:
          this.stack.push(null);
          break;
        case 3 satisfies OpCode.True:
          this.stack.push(true);
          break;
        case 4 satisfies OpCode.False:
          this.stack.push(false);
          break;
        case 5 satisfies OpCode.Pop:
          this.pop();
          break;
        case 6 satisfies OpCode.Equal:
          this.stack.push(isEqual(this.pop(), this.pop()));
          break;
        case 7 satisfies OpCode.Greater:
          this.binary(greater, chunk.lineAt(offset));
          break;
        case 8 satisfies OpCode.GreaterEqual:
          this.binary(greaterEqual, chunk.lineAt(offset));
          break;
        case 9 satisfies OpCode.Less:
          this.binary(less, chunk.lineAt(offset));
          break;
        case 10 satisfies OpCode.LessEqual:
          this.binary(lessEqual, chunk.lineAt(offset));
          break;
        case 11 satisfies OpCode.Add:
          this.binary(add, chunk.lineAt(offset));
          break;
        case 12 satisfies OpCode.Subtract:
          this.binary(subtract, chunk.lineAt(offset));
          break;
        case 13 satisfies OpCode.Multiply:
          this.binary(multiply, chunk.lineAt(offset));
          break;
        case 14 satisfies OpCode.Divide:
          this.binary(divide, chunk.lineAt(offset));
          break;
        case 15 satisfies OpCode.Not:
          this.stack.push(!isTruthy(this.pop()));
          break;
        case 16 satisfies OpCode.Negate:
          this.stack.push(negate(this.pop(), chunk.lineAt(offset)));
          break;
        case 17 satisfies OpCode.Print:
          this.output(stringify(this.pop()));
          break;
        case 18 satisfies OpCode.DefineGlobal:
          this.globals.set(this.readName(chunk, ip++), this.pop());
          break;
        case 19 satisfies OpCode.GetGlobal:
          this.stack.push(
            this.getGlobal(this.readName(chunk, ip++), chunk.lineAt(offset)),
          );
          break;
        case 20 satisfies OpCode.SetGlobal:
          this.setGlobal(this.readName(chunk, ip++), chunk.lineAt(offset));
          break;
        case 21 satisfies OpCode.GetLocal:
          this.stack.push(this.valueAt(this.readSlot(chunk, ip++, base)));
          break;
        case 22 satisfies OpCode.SetLocal:
          this.stack[this.readSlot(chunk, ip++, base)] = this.peek();
          break;
        case 23 satisfies OpCode.Jump:
          ip = this.readTarget(chunk, ip);
          break;
        case 24 satisfies OpCode.JumpIfFalse:
          ip = isTruthy(this.peek()) ? ip + 1 : this.readTarget(chunk, ip);
          break;
        case 25 satisfies OpCode.JumpIfTrue:
          ip = isTruthy(this.peek()) ? this.readTarget(chunk, ip) : ip + 1;
          break;
        case 26 satisfies OpCode.Call: {
          const argCount = this.readArgCount(chunk, ip++);
          const callee = this.prepareCall(argCount, chunk.lineAt(offset));
          if (callee !== null) {
            this.frames.push({ chunk, ip, base, upvalues });
            chunk = callee.compiled.chunk;
            ip = 0;
            base = this.stack.length - argCount - 1;
            upvalues = callee.upvalues;
          }
          break;
        }
        case 27 satisfies OpCode.Closure: {
          const compiled = this.readFunction(chunk, ip++);
          const captured = compiled.upvalues.map((descriptor) =>
            descriptor.isLocal
              ? this.captureUpvalue(base + descriptor.index)
              : this.upvalueAt(upvalues, descriptor.index),
          );
          this.stack.push(new Closure(compiled, captured));
          break;
        }
        case 28 satisfies OpCode.GetUpvalue:
          this.stack.push(
            this.upvalueAt(upvalues, this.readUpvalueIndex(chunk, ip++)).value,
          );
          break;
        case 29 satisfies OpCode.SetUpvalue:
          this.upvalueAt(upvalues, this.readUpvalueIndex(chunk, ip++)).value =
            this.peek();
          break;
        case 30 satisfies OpCode.CloseUpvalue:
          this.closeUpvalues(this.stack.length - 1);
          this.pop();
          break;
        case 31 satisfies OpCode.Class:
          this.stack.push(new VmClass(this.readName(chunk, ip++)));
          break;
        case 32 satisfies OpCode.GetProperty:
          this.getProperty(this.readName(chunk, ip++), chunk.lineAt(offset));
          break;
        case 33 satisfies OpCode.CheckInstance:
          if (!(this.peek() instanceof VmInstance)) {
            throw onlyInstancesHaveFields(chunk.lineAt(offset));
          }
          break;
        case 34 satisfies OpCode.SetProperty:
          this.setProperty(this.readName(chunk, ip++));
          break;
        case 35 satisfies OpCode.Method:
          this.defineMethod(this.readName(chunk, ip++));
          break;
        case 36 satisfies OpCode.Inherit:
          this.inherit(chunk.lineAt(offset));
          break;
        case 37 satisfies OpCode.GetSuper:
          this.getSuper(this.readName(chunk, ip++), chunk.lineAt(offset));
          break;
        default:
          throw new Error(
            `VM bug: unknown instruction ${instruction} at offset ${offset}.`,
          );
      }
    }
  }

  private prepareCall(argCount: number, line: number): Closure | null {
    const calleeSlot = this.stack.length - 1 - argCount;
    const callee = this.valueAt(calleeSlot);
    if (!(
      callee instanceof Closure ||
      callee instanceof BoundMethod ||
      callee instanceof NativeObject ||
      callee instanceof VmClass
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
    const closure = this.fillCalleeSlot(callee, calleeSlot);
    if (closure !== null && this.isOutOfRoom()) {
      throw stackOverflow(line);
    }
    return closure;
  }

  private isOutOfRoom(): boolean {
    return (
      this.frames.length >= this.maxCallDepth ||
      this.stack.length > MAX_STACK_SIZE
    );
  }

  private fillCalleeSlot(
    callee: Closure | BoundMethod | VmClass,
    slot: number,
  ): Closure | null {
    if (callee instanceof Closure) {
      return callee;
    }
    if (callee instanceof BoundMethod) {
      this.stack[slot] = callee.receiver;
      return callee.method;
    }
    this.stack[slot] = new VmInstance(callee);
    return callee.initializer ?? null;
  }

  private defineMethod(name: string): void {
    const method = this.pop();
    const target = this.peek();
    if (!(method instanceof Closure && target instanceof VmClass)) {
      throw new Error(`VM bug: no class and method for '${name}'.`);
    }
    target.methods.set(name, method);
  }

  private inherit(line: number): void {
    const subclass = this.pop();
    const superclass = this.peek();
    if (!(superclass instanceof VmClass)) {
      throw superclassMustBeClass(line);
    }
    if (!(subclass instanceof VmClass)) {
      throw new Error('VM bug: no class to inherit into.');
    }
    subclass.inheritFrom(superclass);
  }

  private getSuper(name: string, line: number): void {
    const superclass = this.pop();
    const receiver = this.pop();
    if (!(superclass instanceof VmClass && receiver instanceof VmInstance)) {
      throw new Error(`VM bug: no superclass and instance for '${name}'.`);
    }
    this.bindMethod(superclass, receiver, name, line);
  }

  private getProperty(name: string, line: number): void {
    const object = this.pop();
    if (!(object instanceof VmInstance)) {
      throw onlyInstancesHaveProperties(line);
    }
    const field = object.fields.get(name);
    if (field !== undefined) {
      this.stack.push(field);
      return;
    }
    this.bindMethod(object.loxClass, object, name, line);
  }

  private bindMethod(
    loxClass: VmClass,
    receiver: VmInstance,
    name: string,
    line: number,
  ): void {
    const method = loxClass.methods.get(name);
    if (method === undefined) {
      throw undefinedProperty(line, name);
    }
    this.stack.push(new BoundMethod(receiver, method));
  }

  private setProperty(name: string): void {
    const value = this.pop();
    const object = this.pop();
    if (!(object instanceof VmInstance)) {
      throw new Error('VM bug: no instance to set a field on.');
    }
    object.fields.set(name, value);
    this.stack.push(value);
  }

  private captureUpvalue(slot: number): Upvalue {
    let position = this.openUpvalues.length;
    while (position > 0) {
      const open = this.openUpvalues[position - 1];
      if (open === undefined || open.slot < slot) {
        break;
      }
      if (open.slot === slot) {
        return open;
      }
      position--;
    }
    const created = new Upvalue(this.stack, slot);
    this.openUpvalues.splice(position, 0, created);
    return created;
  }

  private closeUpvalues(fromSlot: number): void {
    while (this.openUpvalues.length > 0) {
      const last = this.openUpvalues[this.openUpvalues.length - 1];
      if (last === undefined || last.slot < fromSlot) {
        return;
      }
      last.close();
      this.openUpvalues.pop();
    }
  }

  private upvalueAt(upvalues: readonly Upvalue[], index: number): Upvalue {
    const upvalue = upvalues[index];
    if (upvalue === undefined) {
      throw new Error(`VM bug: no upvalue ${index}.`);
    }
    return upvalue;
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

  private readFunction(chunk: Chunk, offset: number): CompiledFunction {
    const compiled = this.readConstant(chunk, offset);
    if (!(compiled instanceof CompiledFunction)) {
      throw new Error(`VM bug: no function at offset ${offset}.`);
    }
    return compiled;
  }

  private readUpvalueIndex(chunk: Chunk, offset: number): number {
    const index = chunk.code[offset];
    if (index === undefined) {
      throw new Error(`VM bug: no upvalue index at offset ${offset}.`);
    }
    return index;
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
