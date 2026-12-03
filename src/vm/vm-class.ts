import type { ClassValue, InstanceValue, LoxValue } from '../runtime/values';

export class VmClass implements ClassValue {
  readonly kind = 'class';
  readonly name: string;
  readonly arity = 0;

  constructor(name: string) {
    this.name = name;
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
