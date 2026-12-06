import { undefinedVariable } from '../common/errors';
import type { ScopeDistance } from '../resolver/resolver';
import type { Token } from '../syntax/token';
import type { LoxValue } from '../runtime/values';

export class Environment {
  private readonly values = new Map<string, LoxValue>();
  private readonly enclosing: Environment | null;

  constructor(enclosing: Environment | null = null) {
    this.enclosing = enclosing;
  }

  define(name: string, value: LoxValue): void {
    this.values.set(name, value);
  }

  get(name: Token): LoxValue {
    const scope = this.find(name.lexeme);
    if (scope === null) {
      throw undefinedVariable(name.line, name.lexeme);
    }
    return scope.values.get(name.lexeme) ?? null;
  }

  assign(name: Token, value: LoxValue): void {
    const scope = this.find(name.lexeme);
    if (scope === null) {
      throw undefinedVariable(name.line, name.lexeme);
    }
    scope.values.set(name.lexeme, value);
  }

  getAt(distance: ScopeDistance, name: string): LoxValue {
    return this.ancestorWith(distance, name).values.get(name) ?? null;
  }

  assignAt(distance: ScopeDistance, name: string, value: LoxValue): void {
    this.ancestorWith(distance, name).values.set(name, value);
  }

  private ancestorWith(distance: ScopeDistance, name: string): Environment {
    const scope = this.ancestor(distance);
    if (!scope.values.has(name)) {
      throw new Error(
        `Resolver bug: '${name}' is not at distance ${distance}.`,
      );
    }
    return scope;
  }

  private ancestor(distance: ScopeDistance): Environment {
    let scope: Environment = this;
    for (let step = 0; step < distance; step++) {
      if (scope.enclosing === null) {
        throw new Error(`Resolver bug: no scope at distance ${distance}.`);
      }
      scope = scope.enclosing;
    }
    return scope;
  }

  private find(name: string): Environment | null {
    let scope: Environment | null = this;
    while (scope !== null && !scope.values.has(name)) {
      scope = scope.enclosing;
    }
    return scope;
  }
}
