import type { FunctionStmt } from '../syntax/ast';
import { THIS_NAME } from '../syntax/reserved-names';
import { Environment } from './environment';
import type { Interpreter } from './interpreter';
import type { LoxInstance } from './lox-class';
import type { LoxValue } from '../runtime/values';

export class ReturnSignal {
  readonly value: LoxValue;

  constructor(value: LoxValue) {
    this.value = value;
  }
}

export abstract class LoxCallable {
  abstract get arity(): number;
  abstract call(
    interpreter: Interpreter,
    args: readonly LoxValue[],
    line: number,
  ): LoxValue;
}

export class NativeFunction extends LoxCallable {
  readonly kind = 'native';
  private readonly parameterCount: number;
  private readonly implementation: (args: readonly LoxValue[]) => LoxValue;

  constructor(
    parameterCount: number,
    implementation: (args: readonly LoxValue[]) => LoxValue,
  ) {
    super();
    this.parameterCount = parameterCount;
    this.implementation = implementation;
  }

  get arity(): number {
    return this.parameterCount;
  }

  call(_interpreter: Interpreter, args: readonly LoxValue[]): LoxValue {
    return this.implementation(args);
  }
}

export class LoxFunction extends LoxCallable {
  readonly kind = 'function';
  private readonly declaration: FunctionStmt;
  private readonly closure: Environment;
  private readonly isInitializer: boolean;

  constructor(
    declaration: FunctionStmt,
    closure: Environment,
    isInitializer = false,
  ) {
    super();
    this.declaration = declaration;
    this.closure = closure;
    this.isInitializer = isInitializer;
  }

  get name(): string {
    return this.declaration.name.lexeme;
  }

  get arity(): number {
    return this.declaration.params.length;
  }

  bind(instance: LoxInstance): LoxFunction {
    const environment = new Environment(this.closure);
    environment.define(THIS_NAME, instance);
    return new LoxFunction(this.declaration, environment, this.isInitializer);
  }

  call(
    interpreter: Interpreter,
    args: readonly LoxValue[],
    line: number,
  ): LoxValue {
    return interpreter.withFrame(line, () => {
      const environment = new Environment(this.closure);
      this.declaration.params.forEach((param, index) => {
        const arg = args[index];
        if (arg === undefined) {
          throw new Error(
            `Internal error: no argument for parameter '${param.lexeme}'.`,
          );
        }
        environment.define(param.lexeme, arg);
      });
      let result: LoxValue = null;
      try {
        interpreter.executeBlock(this.declaration.body, environment);
      } catch (error) {
        if (!(error instanceof ReturnSignal)) {
          throw error;
        }
        result = error.value;
      }
      // closure is the environment made by bind(), so 'this' is at distance 0
      return this.isInitializer ? this.closure.getAt(0, THIS_NAME) : result;
    });
  }
}
