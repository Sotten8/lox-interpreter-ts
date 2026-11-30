export interface FunctionValue {
  readonly kind: 'function';
  readonly name: string;
}

export interface NativeValue {
  readonly kind: 'native';
}

export interface ClassValue {
  readonly kind: 'class';
  readonly name: string;
}

export interface InstanceValue {
  readonly kind: 'instance';
  readonly loxClass: ClassValue;
}

export type LoxObject =
  FunctionValue | NativeValue | ClassValue | InstanceValue;

export type LoxValue = number | string | boolean | null | LoxObject;

export function isTruthy(value: LoxValue): boolean {
  return value !== null && value !== false;
}

export function isEqual(left: LoxValue, right: LoxValue): boolean {
  return left === right;
}

function stringifyObject(object: LoxObject): string {
  switch (object.kind) {
    case 'function':
      return `<fn ${object.name}>`;
    case 'native':
      return '<native fn>';
    case 'class':
      return object.name;
    case 'instance':
      return `${object.loxClass.name} instance`;
  }
}

export function stringify(value: LoxValue): string {
  if (value === null) {
    return 'nil';
  }
  if (typeof value === 'object') {
    return stringifyObject(value);
  }
  if (Object.is(value, -0)) {
    return '-0';
  }
  return String(value);
}
