import type { LoxValue } from './values';

export interface NativeDefinition {
  readonly name: string;
  readonly arity: number;
  readonly implementation: (args: readonly LoxValue[]) => LoxValue;
}

export const NATIVE_FUNCTIONS: readonly NativeDefinition[] = [
  {
    name: 'clock',
    arity: 0,
    implementation: () => Date.now() / 1000,
  },
];
