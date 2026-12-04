import type {
  ClassValue,
  FunctionValue,
  InstanceValue,
  LoxValue,
} from '../runtime/values';
import { INIT_NAME } from '../syntax/reserved-names';
import type { Closure } from './closure';

export class VmClass implements ClassValue {
  readonly kind = 'class';
  readonly name: string;
  readonly methods = new Map<string, Closure>();

  constructor(name: string) {
    this.name = name;
  }

  inheritFrom(superclass: VmClass): void {
    for (const [name, method] of superclass.methods) {
      this.methods.set(name, method);
    }
  }

  get initializer(): Closure | undefined {
    return this.methods.get(INIT_NAME);
  }

  get arity(): number {
    return this.initializer?.arity ?? 0;
  }
}

export class VmInstance implements InstanceValue {
  readonly kind = 'instance';
  readonly loxClass: VmClass;
  readonly fields = new Map<string, LoxValue>();

  constructor(loxClass: VmClass) {
    this.loxClass = loxClass;
  }
}

export class BoundMethod implements FunctionValue {
  readonly kind = 'function';
  readonly name: string;
  readonly arity: number;
  readonly receiver: VmInstance;
  readonly method: Closure;

  constructor(receiver: VmInstance, method: Closure) {
    this.name = method.name;
    this.arity = method.arity;
    this.receiver = receiver;
    this.method = method;
  }
}
